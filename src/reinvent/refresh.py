from __future__ import annotations

import os
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone

import httpx

from reinvent import config
from reinvent.captions import import_captions
from reinvent.cli import (
    captions_needed_key,
    catalog_prefix,
    pending_videos,
    tag_vocabulary,
    videos_key,
    whatsnew_key,
    write_captions_needed,
)
from reinvent.collectors.catalog import collect_sessions
from reinvent.collectors.whatsnew import collect_whatsnew
from reinvent.collectors.youtube import collect_videos
from reinvent.errors import NothingYet, NoVideoYet, ReinventError
from reinvent.generate.abstracts import generate_abstracts
from reinvent.generate.batch import GenerateResult
from reinvent.generate.insights import generate_insights
from reinvent.generate.style import has_hangul
from reinvent.generate.whatsnew import generate_whatsnew
from reinvent.mirror import Mirror
from reinvent.normalize.catalog import normalize_catalog
from reinvent.normalize.publish import publish_sessions
from reinvent.normalize.whatsnew import publish_whatsnew
from reinvent.store import LocalStore

ORDER = ("whatsnew", "catalog", "videos")
STATUS_KEY = "public/data/status.json"
DEFAULT_LIMITS = {"titles": 300, "insights": 150, "abstracts": 400}
LIMIT_VARIABLES = {"titles": "REFRESH_MAX_TITLES", "insights": "REFRESH_MAX_INSIGHTS", "abstracts": "REFRESH_MAX_ABSTRACTS"}
COUNT_FIELD = {"whatsnew": "total", "catalog": "sessions", "videos": "videos"}
KOREAN_SHARE = (3, 4)  # the same bar as scripts/publish-data.sh
MIN_SHARE = (9, 10)  # a source with fewer items than this share of the last run counts as broken
ERROR_LENGTH = 200
SECRET_VARIABLES = ("YOUTUBE_API_KEY", "CATALOG_API_PROFILE_ID", "CATALOG_WIDGET_ID")  # what the entrypoint exports


def limits_from_env(env: Mapping[str, str] | None = None) -> dict[str, int]:
    """Caps on what one run generates. A value that is not a positive integer falls back to the default."""
    env = os.environ if env is None else env
    limits = dict(DEFAULT_LIMITS)
    for name, variable in LIMIT_VARIABLES.items():
        text = (env.get(variable) or "").strip()
        if text.isdigit() and int(text) > 0:
            limits[name] = int(text)
    return limits


class LazyModel:
    """Creates the model on the first call, so a run with nothing to generate needs no credentials."""

    def __init__(self, factory: Callable) -> None:
        self._factory = factory
        self._model = None

    def _get(self):
        if self._model is None:
            self._model = self._factory()
        return self._model

    @property
    def model(self) -> str:
        return self._get().model

    def complete(self, *args, **kwargs):
        return self._get().complete(*args, **kwargs)


@dataclass
class Context:
    name: str
    store: LocalStore
    year: int
    model: LazyModel
    limits: dict[str, int]
    now: datetime
    log: Callable[[str], None]
    last_good: dict = field(default_factory=dict)  # counts the guards compare with
    secrets: list[str] = field(default_factory=list)  # values read from the configuration, hidden from status and log
    counted: bool = False  # the source passed its count guard, so what the step generates is worth keeping
    failed: int = 0  # items the generations of this step could not write
    stopped: bool = False  # a generation stopped after failures in a row

    def _at_least(self, count: int, field_name: str, what: str, outcome: str) -> None:
        baseline = self.last_good.get(field_name)
        if isinstance(baseline, int) and count * MIN_SHARE[1] < baseline * MIN_SHARE[0]:
            raise ReinventError(f"{what}, fewer than 90% of the last run's {baseline}; {outcome}")

    def check_count(self, count: int) -> None:
        """Fail the step when the source holds clearly fewer items than at the last good run."""
        name = COUNT_FIELD[self.name]
        self._at_least(count, name, f"the source holds {count} {name}", "nothing was changed")
        self.counted = True

    def check_insights(self, count: int) -> None:
        """Fail the step when clearly fewer announcements have a write-up than at the last good run."""
        self._at_least(count, "insights", f"only {count} announcements have a write-up", "the public files were not uploaded")

    def generated(self, label: str, result: GenerateResult) -> None:
        """Log a generation result and add it to the step's marks. Failed items never fail the step by themselves."""
        self.log(
            f"{label}: written {result.written}, skipped {result.skipped}, failed {len(result.failed)}, "
            f"tokens in {result.usage.input_tokens}, out {result.usage.output_tokens}"
        )
        self.failed += len(result.failed)
        if result.stopped:
            self.stopped = True
            self.log(f"{label}: stopped after too many failures in a row (look for a model outage or a permission "
                     "problem); the rest waits for the next run and the command ends with exit code 1")

    def marks(self) -> dict:
        """What the step's status entry carries besides its counts."""
        return {**({"failed": self.failed} if self.failed else {}), **({"stopped": True} if self.stopped else {})}


def require_korean(label: str, korean: int, total: int) -> None:
    """The generated Korean text must be in what is about to be published, as scripts/publish-data.sh demands."""
    if total == 0 or korean * KOREAN_SHARE[1] < total * KOREAN_SHARE[0]:
        raise ReinventError(f"only {korean} of {total} {label} have Korean text; the public files were not uploaded")


def whatsnew_step(ctx: Context) -> dict:
    store, year = ctx.store, ctx.year
    event = config.event(year)
    with httpx.Client(timeout=40) as client:
        raw = collect_whatsnew(client, year, event.whatsnew_from, event.whatsnew_to)
    total = len(raw["items"])
    ctx.check_count(total)
    key = whatsnew_key(year)
    known = {item["id"] for item in store.read_json(key)["items"]} if store.exists(key) else set()
    added = sum(1 for item in raw["items"] if item["id"] not in known)
    store.write_json(key, raw)
    ctx.generated("titles", generate_whatsnew(store, raw, ctx.model, limit=ctx.limits["titles"], log=ctx.log))
    ctx.generated("insights", generate_insights(store, raw, ctx.model, limit=ctx.limits["insights"], log=ctx.log))
    counts = publish_whatsnew(store, raw)
    if counts["skipped"]:
        ctx.log(f"whatsnew: left {counts['skipped']} announcement(s) with an unusable id out of the published files")
    items = store.read_json(f"public/data/whatsnew/{year}.json")["items"]
    require_korean("announcements", sum(1 for item in items if has_hangul(item["title"].get("ko") or "")), len(items))
    ctx.check_insights(counts["insights"])
    return {"total": total, "added": added, "insights": counts["insights"]}


def _index_entries(store: LocalStore, year: int) -> dict[str, tuple]:
    key = f"public/data/{year}/index.en.json"
    if not store.exists(key):
        return {}
    return {entry["key"]: (entry["title"], entry["times"]) for entry in store.read_json(key)["sessions"]}


def catalog_step(ctx: Context) -> dict:
    store, year = ctx.store, ctx.year
    profile, widget = config.catalog_ids(year)
    ctx.secrets += [profile, widget]
    with httpx.Client(timeout=40) as client:
        raw = collect_sessions(client, profile, widget)
    sessions = len(raw["items"])
    ctx.check_count(sessions)
    store.write_json(f"{catalog_prefix(year)}/sessions-{ctx.now.date().isoformat()}.json", raw)
    normalized = normalize_catalog(raw["items"], year)
    before = _index_entries(store, year)
    ctx.generated("abstracts", generate_abstracts(store, normalized, ctx.model, limit=ctx.limits["abstracts"], log=ctx.log))
    publish_sessions(store, normalized, vocabulary=tag_vocabulary(store))
    shown = store.read_json(f"public/data/{year}/index.ko.json")["sessions"]
    require_korean("sessions", sum(1 for entry in shown if has_hangul(entry.get("oneLine") or "")), len(shown))
    after = _index_entries(store, year)
    return {
        "sessions": sessions,
        "added": len(after.keys() - before.keys()),
        "removed": len(before.keys() - after.keys()),
        "changed": sum(1 for key in after.keys() & before.keys() if after[key] != before[key]),
    }


def videos_step(ctx: Context) -> dict:
    store, year = ctx.store, ctx.year
    key = config.youtube_api_key()
    ctx.secrets.append(key)
    try:
        with httpx.Client(timeout=30) as client:
            raw = collect_videos(client, key, config.YOUTUBE_CHANNEL_ID, year)
    except NothingYet as nothing:
        ctx.check_count(0)  # playlists that had videos at the last good run and are gone now are a broken source
        write_captions_needed(store, year, [])
        note = "no video yet" if isinstance(nothing, NoVideoYet) else "no playlist yet"
        return {"videos": 0, "captions": 0, "pending": 0, "note": note}
    ctx.check_count(len(raw["videos"]))
    store.write_json(videos_key(year), raw)
    inbox = store.path(f"inbox/captions/{year}")
    if inbox.is_dir() and any(inbox.rglob("*.json3")):
        result = import_captions(inbox, store, year, {video["id"] for video in raw["videos"]})
        ctx.log(f"captions: imported {len(result.imported)}, invalid {len(result.invalid)}, unknown {len(result.unknown)}")
    pending, total = pending_videos(store, year)
    write_captions_needed(store, year, pending)
    return {"videos": total, "captions": total - len(pending), "pending": len(pending)}


STEPS: dict[str, Callable[[Context], dict]] = {
    "whatsnew": whatsnew_step,
    "catalog": catalog_step,
    "videos": videos_step,
}


def pushes(name: str, year: int) -> list[tuple[str, dict]]:
    """What a step uploads, in order: its work records, then its raw files, then its public files.

    The work records (see `is_work`) were paid for, so they go up whenever the step got past its count
    guard, also when it failed later. The rest goes up only when the step worked: the files a list
    points to before the list, a folder that deletes what it no longer has after its details.
    """
    if name == "whatsnew":
        base = f"public/data/whatsnew/{year}"
        return [
            (f"work/whatsnew/{year}.json", {}),
            (f"work/insights/{year}/", {}),
            (f"work/rejected/insights/{year}/", {}),
            (f"raw/whatsnew/{year}.json", {}),
            (f"{base}/items/", {}),
            (f"{base}/months/", {}),
            (f"{base}/", {"delete": True}),
            (f"{base}.json", {}),
        ]
    if name == "catalog":
        return [
            (f"work/abstract/{year}/", {}),
            (f"raw/catalog/{year}/", {}),
            (f"public/data/{year}/sessions/", {}),
            (f"public/data/{year}/", {"delete": True, "exclude": ["captions-needed.txt"]}),
        ]
    return [(f"raw/youtube/{year}/", {}), (captions_needed_key(year), {})]


def is_work(prefix: str) -> bool:
    return prefix.startswith("work/")


def pull_plan(name: str, year: int, mirror: Mirror) -> list[tuple[str, list[str] | None]]:
    """What a step needs from the bucket. Only the newest catalog snapshot is taken."""
    if name == "whatsnew":
        return [
            (f"raw/whatsnew/{year}.json", None), (f"work/whatsnew/{year}.json", None), (f"work/insights/{year}/", None),
            (f"work/rejected/insights/{year}/", None),
            (f"public/data/whatsnew/{year}.json", None),  # the write-up guard of a run without a status entry
        ]
    if name == "videos":
        return [(f"raw/youtube/{year}/", None), (f"inbox/captions/{year}/", None)]
    plan: list[tuple[str, list[str] | None]] = [(f"public/data/{year}/index.en.json", None)]
    for snapshot_year in dict.fromkeys((year, config.TAG_VOCABULARY_YEAR)):  # the tag names come from the vocabulary year
        snapshots = [key for key in mirror.list(f"{catalog_prefix(snapshot_year)}/") if key.rsplit("/", 1)[-1].startswith("sessions-")]
        if snapshots:
            plan.append((f"{catalog_prefix(snapshot_year)}/", [max(snapshots).rsplit("/", 1)[-1]]))
    # A rebuild of public/data/<year>/ must keep what earlier stages merged into it.
    plan += [
        (f"work/abstract/{year}/", None), (f"work/detail/{year}/", None), (f"work/facts/{year}/", None),
        (f"raw/youtube/{year}/", None),
    ]
    return plan


def scrub(text: str, secrets: list[str] | None = None) -> str:
    """Hide what must not reach the public status file or a log line: keys, access values, ARNs, account numbers, the bucket."""
    for secret in [*(os.environ.get(name, "").strip() for name in SECRET_VARIABLES), *(secrets or [])]:
        if secret:
            text = text.replace(secret, "***")
    bucket = os.environ.get("CONTENT_BUCKET", "").strip()
    if bucket:
        text = text.replace(bucket, "the content bucket")
    text = re.sub(r"(key=)[^&\s'\"]+", r"\1***", text)
    text = re.sub(r"arn:[^\s'\"]+", "arn:***", text)
    return re.sub(r"(?<!\d)\d{12}(?!\d)", "***", text)


def error_text(error: BaseException, secrets: list[str] | None = None) -> str:
    return f"{type(error).__name__}: {scrub(str(error), secrets)[:ERROR_LENGTH]}"


def last_good_counts(entry: dict | None) -> dict:
    """The counts of the last run that worked, carried through any number of failures."""
    if not entry:
        return {}
    if entry.get("ok"):
        return {k: v for k, v in entry.items() if isinstance(v, int) and not isinstance(v, bool) and k != "failed"}
    return dict(entry.get("previous") or {})


def failure(at: str, error: BaseException, previous: dict, secrets: list[str], marks: dict) -> dict:
    return {"ok": False, "at": at, "error": error_text(error, secrets), "previous": previous, **marks}


def pulled_counts(name: str, store: LocalStore, year: int) -> dict[str, int]:
    """What the bucket already held, for the guards of a run whose status entry lacks a count."""
    counts: dict[str, int] = {}
    if name == "catalog":
        key = f"public/data/{year}/index.en.json"
        if store.exists(key):
            counts["sessions"] = len(store.read_json(key)["sessions"])
    if name == "whatsnew":
        key = whatsnew_key(year)
        if store.exists(key):
            counts["total"] = len(store.read_json(key)["items"])
        key = f"public/data/whatsnew/{year}.json"
        if store.exists(key):
            counts["insights"] = sum(1 for item in store.read_json(key)["items"] if item.get("insight") is True)
    return counts


def exit_code(status: dict, steps: list[str]) -> int:
    """0 when every step that ran worked and no generation in them stopped, else 1."""
    entries = [status["steps"].get(name, {}) for name in steps]
    return 0 if all(entry.get("ok") and not entry.get("stopped") for entry in entries) else 1


def run_refresh(
    store: LocalStore,
    mirror: Mirror,
    year: int,
    *,
    steps: list[str],
    model_factory: Callable,
    limits: dict[str, int],
    now: datetime | None = None,
    log: Callable[[str], None] = print,
    push: bool = True,
) -> dict:
    """Pull what the steps need, run them independently, push what worked and the status file last.

    A step that failed after its count guard still pushes its work records, so what it paid for is
    not bought again by the next run.
    """
    if year not in config.REFRESH_YEARS:
        raise ReinventError(f"only {', '.join(map(str, config.REFRESH_YEARS))} can be refreshed (asked for {year})")
    unknown = [name for name in steps if name not in STEPS]
    if unknown:
        raise ReinventError(f"unknown step: {', '.join(unknown)} (choose from {', '.join(ORDER)})")
    chosen = [name for name in ORDER if name in steps]

    def clock() -> datetime:
        return now or datetime.now(timezone.utc)

    def stamp() -> str:
        return clock().isoformat(timespec="seconds")

    secrets: list[str] = []

    def say(text: str) -> None:
        log(scrub(text, secrets))

    mirror.pull(STATUS_KEY)  # without it the guards are blind, so a failure here stops the whole run
    previous = store.read_json(STATUS_KEY).get("steps", {}) if store.exists(STATUS_KEY) else {}
    pulled: set[str] = set()
    entries = dict(previous)
    contexts: dict[str, Context] = {}
    model = LazyModel(model_factory)
    for name in chosen:
        good = last_good_counts(previous.get(name))
        ctx = contexts[name] = Context(name, store, year, model, limits, clock(), say, dict(good), secrets)
        try:
            for prefix, only in pull_plan(name, year, mirror):
                if prefix not in pulled:
                    mirror.pull(prefix, only=only)
                    pulled.add(prefix)
            for field_name, value in pulled_counts(name, store, year).items():
                ctx.last_good.setdefault(field_name, value)
            fields = STEPS[name](ctx)  # every step checks its own count before it writes anything
            entries[name] = {"ok": True, "at": stamp(), **fields, **ctx.marks()}
            say(f"{name}: ok")
        except Exception as error:  # a step must not stop the others
            entries[name] = failure(stamp(), error, good, secrets, ctx.marks())
            say(f"{name}: failed: {error_text(error, secrets)}")

    def write_status() -> dict:
        status = {"updatedAt": stamp(), "steps": {name: entries[name] for name in ORDER if name in entries}}
        store.write_json(STATUS_KEY, status)
        return status

    def upload(prefix: str, options: dict) -> None:
        is_folder = prefix.endswith("/")
        if (is_folder and not store.path(prefix).is_dir()) or (not is_folder and not store.exists(prefix)):
            return  # a step that had nothing to make leaves nothing to upload
        mirror.push(prefix, **options)

    def upload_failed(name: str, error: ReinventError) -> None:
        say(f"{name}: upload failed: {error_text(error, secrets)}")
        if entries[name]["ok"]:
            entries[name] = failure(stamp(), error, last_good_counts(previous.get(name)), secrets, contexts[name].marks())

    status = write_status()
    if not push:
        return status
    for name in chosen:
        plan = pushes(name, year)
        if contexts[name].counted or entries[name]["ok"]:
            if not entries[name]["ok"]:
                say(f"{name}: the step failed after its generation, so only its work records go up")
            for prefix, options in plan:
                if is_work(prefix):
                    try:
                        upload(prefix, options)
                    except ReinventError as error:  # the other work records are still worth keeping
                        upload_failed(name, error)
        if not entries[name]["ok"]:
            continue
        try:
            for prefix, options in plan:
                if not is_work(prefix):
                    upload(prefix, options)
        except ReinventError as error:
            upload_failed(name, error)
    status = write_status()
    mirror.push(STATUS_KEY)
    return status
