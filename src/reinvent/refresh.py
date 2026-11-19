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
from reinvent.errors import NothingYet, ReinventError
from reinvent.generate.abstracts import generate_abstracts
from reinvent.generate.insights import generate_insights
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
MIN_SHARE = (9, 10)  # a source with fewer items than this share of the last run counts as broken
ERROR_LENGTH = 200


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
    last_good: dict = field(default_factory=dict)

    def check_count(self, count: int) -> None:
        """Fail the step when the source holds clearly fewer items than at the last good run."""
        baseline = self.last_good.get(COUNT_FIELD[self.name])
        if isinstance(baseline, int) and count * MIN_SHARE[1] < baseline * MIN_SHARE[0]:
            raise ReinventError(
                f"the source holds {count} {COUNT_FIELD[self.name]}, fewer than 90% of the last run's {baseline}; "
                "nothing was changed"
            )


def finish(result, label: str, log: Callable[[str], None]) -> int:
    """Log a generation result. Failures next to successes are counted; failures alone fail the step."""
    log(
        f"{label}: written {result.written}, skipped {result.skipped}, failed {len(result.failed)}, "
        f"tokens in {result.usage.input_tokens}, out {result.usage.output_tokens}"
    )
    if result.failed and not result.written:
        raise ReinventError(f"nothing was written; first failures: {', '.join(result.failed[:5])}")
    return len(result.failed)


def with_failed(fields: dict, failed: int) -> dict:
    return {**fields, "failed": failed} if failed else fields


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
    failed = finish(generate_whatsnew(store, raw, ctx.model, limit=ctx.limits["titles"], log=ctx.log), "titles", ctx.log)
    failed += finish(generate_insights(store, raw, ctx.model, limit=ctx.limits["insights"], log=ctx.log), "insights", ctx.log)
    counts = publish_whatsnew(store, raw)
    return with_failed({"total": total, "added": added, "insights": counts["insights"]}, failed)


def _index_entries(store: LocalStore, year: int) -> dict[str, tuple]:
    key = f"public/data/{year}/index.en.json"
    if not store.exists(key):
        return {}
    return {entry["key"]: (entry["title"], entry["times"]) for entry in store.read_json(key)["sessions"]}


def catalog_step(ctx: Context) -> dict:
    store, year = ctx.store, ctx.year
    profile, widget = config.catalog_ids(year)
    with httpx.Client(timeout=40) as client:
        raw = collect_sessions(client, profile, widget)
    sessions = len(raw["items"])
    ctx.check_count(sessions)
    store.write_json(f"{catalog_prefix(year)}/sessions-{ctx.now.date().isoformat()}.json", raw)
    normalized = normalize_catalog(raw["items"], year)
    before = _index_entries(store, year)
    failed = finish(generate_abstracts(store, normalized, ctx.model, limit=ctx.limits["abstracts"], log=ctx.log), "abstracts", ctx.log)
    publish_sessions(store, normalized, vocabulary=tag_vocabulary(store))
    after = _index_entries(store, year)
    return with_failed({
        "sessions": sessions,
        "added": len(after.keys() - before.keys()),
        "removed": len(before.keys() - after.keys()),
        "changed": sum(1 for key in after.keys() & before.keys() if after[key] != before[key]),
    }, failed)


def videos_step(ctx: Context) -> dict:
    store, year = ctx.store, ctx.year
    try:
        with httpx.Client(timeout=30) as client:
            raw = collect_videos(client, config.youtube_api_key(), config.YOUTUBE_CHANNEL_ID, year)
    except NothingYet:
        write_captions_needed(store, year, [])
        return {"videos": 0, "captions": 0, "pending": 0, "note": "no playlist yet"}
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
    """What a successful step uploads, in order: details before the index that points at them."""
    if name == "whatsnew":
        return [
            (f"raw/whatsnew/{year}.json", {}),
            (f"work/whatsnew/{year}.json", {}),
            (f"work/insights/{year}/", {}),
            (f"public/data/whatsnew/{year}/", {"delete": True}),
            (f"public/data/whatsnew/{year}.json", {}),
        ]
    if name == "catalog":
        return [
            (f"raw/catalog/{year}/", {}),
            (f"work/abstract/{year}/", {}),
            (f"public/data/{year}/", {"delete": True, "exclude": ["captions-needed.txt"]}),
        ]
    return [(f"raw/youtube/{year}/", {}), (captions_needed_key(year), {})]


def pull_plan(name: str, year: int, mirror: Mirror) -> list[tuple[str, list[str] | None]]:
    """What a step needs from the bucket. Only the newest catalog snapshot is taken."""
    if name == "whatsnew":
        return [(f"raw/whatsnew/{year}.json", None), (f"work/whatsnew/{year}.json", None), (f"work/insights/{year}/", None)]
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
        (f"raw/youtube/{year}/", None), (f"public/img/{year}/", None),
    ]
    return plan


def scrub(text: str) -> str:
    """Hide the YouTube key, which an HTTP error message carries in the request URL."""
    secret = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if secret:
        text = text.replace(secret, "***")
    return re.sub(r"(key=)[^&\s'\"]+", r"\1***", text)


def error_text(error: BaseException) -> str:
    return f"{type(error).__name__}: {scrub(str(error))[:ERROR_LENGTH]}"


def last_good_counts(entry: dict | None) -> dict:
    """The counts of the last run that worked, carried through any number of failures."""
    if not entry:
        return {}
    if entry.get("ok"):
        return {k: v for k, v in entry.items() if isinstance(v, int) and not isinstance(v, bool) and k != "failed"}
    return dict(entry.get("previous") or {})


def failure(at: str, error: BaseException, previous: dict) -> dict:
    return {"ok": False, "at": at, "error": error_text(error), "previous": previous}


def exit_code(status: dict, steps: list[str]) -> int:
    return 0 if all(status["steps"].get(name, {}).get("ok") for name in steps) else 1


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
    """Pull what the steps need, run them independently, push what worked and the status file last."""
    unknown = [name for name in steps if name not in STEPS]
    if unknown:
        raise ReinventError(f"unknown step: {', '.join(unknown)} (choose from {', '.join(ORDER)})")
    chosen = [name for name in ORDER if name in steps]

    def clock() -> datetime:
        return now or datetime.now(timezone.utc)

    def stamp() -> str:
        return clock().isoformat(timespec="seconds")

    mirror.pull(STATUS_KEY)
    previous = store.read_json(STATUS_KEY).get("steps", {}) if store.exists(STATUS_KEY) else {}
    pulled: set[str] = set()
    for name in chosen:
        for prefix, only in pull_plan(name, year, mirror):
            if prefix not in pulled:
                pulled.add(prefix)
                mirror.pull(prefix, only=only)

    entries = dict(previous)
    model = LazyModel(model_factory)
    for name in chosen:
        good = last_good_counts(previous.get(name))
        ctx = Context(name, store, year, model, limits, clock(), log, good)
        try:
            fields = STEPS[name](ctx)
            count = fields.get(COUNT_FIELD[name])
            if count is not None:
                ctx.check_count(count)
            entries[name] = {"ok": True, "at": stamp(), **fields}
            log(f"{name}: ok")
        except Exception as error:  # a step must not stop the others
            entries[name] = failure(stamp(), error, good)
            log(f"{name}: failed: {error_text(error)}")

    def write_status() -> dict:
        status = {"updatedAt": stamp(), "steps": {name: entries[name] for name in ORDER if name in entries}}
        store.write_json(STATUS_KEY, status)
        return status

    status = write_status()
    if not push:
        return status
    for name in chosen:
        if not entries[name]["ok"]:
            continue
        try:
            for prefix, options in pushes(name, year):
                is_folder = prefix.endswith("/")
                if (is_folder and not store.path(prefix).is_dir()) or (not is_folder and not store.exists(prefix)):
                    continue  # a step that had nothing to make leaves nothing to upload
                mirror.push(prefix, **options)
        except ReinventError as error:
            entries[name] = failure(stamp(), error, last_good_counts(previous.get(name)))
            log(f"{name}: upload failed: {error_text(error)}")
    status = write_status()
    mirror.push(STATUS_KEY)
    return status
