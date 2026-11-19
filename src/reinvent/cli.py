from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

from reinvent import config
from reinvent.captions import captions_prefix, import_captions
from reinvent.collectors.catalog import collect_sessions
from reinvent.collectors.thumbnails import collect_thumbnails
from reinvent.collectors.whatsnew import collect_whatsnew
from reinvent.collectors.youtube import collect_videos
from reinvent.errors import ReinventError
from reinvent.generate.abstracts import generate_abstracts
from reinvent.generate.bedrock import BedrockJson
from reinvent.generate.insights import generate_insights
from reinvent.generate.sessions import generate_sessions
from reinvent.generate.whatsnew import generate_whatsnew
from reinvent.mirror import AwsCliMirror
from reinvent.normalize.catalog import normalize_catalog
from reinvent.normalize.model import Normalized
from reinvent.normalize.publish import publish_sessions
from reinvent.normalize.whatsnew import publish_whatsnew, unusable_ids
from reinvent.normalize.youtube import normalize_videos
from reinvent.store import LocalStore


def videos_key(year: int) -> str:
    return f"raw/youtube/{year}/videos.json"


def whatsnew_key(year: int) -> str:
    return f"raw/whatsnew/{year}.json"


def catalog_prefix(year: int) -> str:
    return f"raw/catalog/{year}"


def collect_youtube(store: LocalStore, args: argparse.Namespace) -> None:
    with httpx.Client(timeout=30) as client:
        raw = collect_videos(client, config.youtube_api_key(), config.YOUTUBE_CHANNEL_ID, args.year)
    store.write_json(videos_key(args.year), raw)
    print(f"videos: {len(raw['videos'])} in {len(raw['playlists'])} playlists")


def collect_catalog(store: LocalStore, args: argparse.Namespace) -> None:
    today = datetime.now(timezone.utc).date().isoformat()
    key = f"{catalog_prefix(args.year)}/sessions-{today}.json"
    if store.exists(key) and not args.refresh:
        print(f"catalog sessions: already collected today ({key}); the catalog is fetched once a day unless --refresh is given")
        return
    profile, widget = config.catalog_ids(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_sessions(client, profile, widget)
    store.write_json(key, raw)
    print(f"catalog sessions: {raw['total']}")


def captions_needed_key(year: int) -> str:
    return f"public/data/{year}/captions-needed.txt"


def pending_videos(store: LocalStore, year: int) -> tuple[list[str], int]:
    """Ids of the videos without a stored caption (in list order) and the number of videos."""
    key = videos_key(year)
    if not store.exists(key):
        return [], 0
    ids = [video["id"] for video in store.read_json(key)["videos"]]
    prefix = captions_prefix(year)
    return [video_id for video_id in ids if not store.exists(f"{prefix}/{video_id}.json3")], len(ids)


def write_captions_needed(store: LocalStore, year: int, pending: list[str]) -> None:
    text = "".join(f"https://www.youtube.com/watch?v={video_id}\n" for video_id in pending)
    store.write_bytes(captions_needed_key(year), text.encode("utf-8"))


def pending_captions(store: LocalStore, args: argparse.Namespace) -> None:
    pending, total = pending_videos(store, args.year)
    write_captions_needed(store, args.year, pending)
    print(f"pending captions: {len(pending)} of {total} videos")


def collect_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    event = config.event(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_whatsnew(client, args.year, event.whatsnew_from, event.whatsnew_to)
    store.write_json(whatsnew_key(args.year), raw)
    print(f"what's new items: {len(raw['items'])}")


def import_caption_bundle(store: LocalStore, args: argparse.Namespace) -> None:
    key = videos_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-youtube --year {args.year} first")
    source = Path(args.source)
    if not source.exists():
        raise ReinventError(f"{source} does not exist: put the caption bundle there first")
    valid_ids = {video["id"] for video in store.read_json(key)["videos"]}
    try:
        result = import_captions(source, store, args.year, valid_ids)
    except ValueError as error:
        raise ReinventError(str(error)) from None
    print(
        f"imported: {len(result.imported)}  automatic captions: {len(result.automatic)}  "
        f"invalid files: {len(result.invalid)}  "
        f"unknown videos: {len(result.unknown)}  still missing: {len(result.missing)}"
    )


def latest_snapshot(store: LocalStore, year: int) -> str | None:
    """Key of the newest collected catalog snapshot of a year, or None."""
    snapshots = [key for key in store.list(catalog_prefix(year)) if key.rsplit("/", 1)[-1].startswith("sessions-")]
    return snapshots[-1] if snapshots else None


def load_normalized(store: LocalStore, year: int) -> Normalized:
    snapshot = latest_snapshot(store, year)
    if snapshot is not None:
        return normalize_catalog(store.read_json(snapshot)["items"], year)
    if store.exists(videos_key(year)):
        return normalize_videos(store.read_json(videos_key(year)), year)
    raise ReinventError(f"no raw data for {year}: run a collect command first")


def tag_vocabulary(store: LocalStore) -> dict[str, dict[str, str]] | None:
    """Tag names of the catalog year, or None when that catalog was never collected."""
    year = config.TAG_VOCABULARY_YEAR
    snapshot = latest_snapshot(store, year)
    if snapshot is None:
        return None
    return normalize_catalog(store.read_json(snapshot)["items"], year).labels


def build(store: LocalStore, args: argparse.Namespace) -> None:
    normalized = load_normalized(store, args.year)
    counts = publish_sessions(store, normalized, vocabulary=tag_vocabulary(store))
    print(f"sessions: {counts['sessions']}")
    if counts["merged"] + counts["notCurrent"] + counts["rejected"]:
        print(f"write-ups: merged {counts['merged']}, not current {counts['notCurrent']}, rejected {counts['rejected']}")


def sonnet() -> BedrockJson:
    return BedrockJson(config.SONNET_MODEL, config.bedrock_region())


def report(result, stop_after_failures: int | None = None) -> None:
    print(
        f"written: {result.written}  skipped: {result.skipped}  failed: {len(result.failed)}  "
        f"tokens in: {result.usage.input_tokens}  out: {result.usage.output_tokens}"
    )
    if result.failed:
        shown = ", ".join(result.failed[:20]) + (" ..." if len(result.failed) > 20 else "")
        print(f"failed keys: {shown}")
    if result.stopped:
        raise ReinventError(f"stopped after {stop_after_failures} failures in a row; fix the cause and run again")
    if result.failed and not result.written:
        raise ReinventError(f"nothing was written; first failures: {', '.join(result.failed[:5])}")


MAX_ABSTRACT_BATCH = 25  # a larger batch risks a cut-off answer, which wastes the whole batch
MAX_WHATSNEW_BATCH = 30


def batch_size_of(args: argparse.Namespace, default: int, largest: int) -> int:
    size = default if args.batch_size is None else args.batch_size
    if not 1 <= size <= largest:
        raise ReinventError(f"--batch-size must be between 1 and {largest} for {args.command} (got {size})")
    return size


def generate_abstract_summaries(store: LocalStore, args: argparse.Namespace) -> None:
    batch_size = batch_size_of(args, 20, MAX_ABSTRACT_BATCH)
    normalized = load_normalized(store, args.year)
    if any(session.source_abstract != "catalog" for session in normalized.sessions):
        raise ReinventError(
            f"generate-abstracts works from catalog abstracts; {args.year} comes from video descriptions "
            "and gets its summaries from transcripts in a later stage"
        )
    result = generate_abstracts(
        store, normalized, sonnet(),
        batch_size=batch_size, concurrency=args.concurrency, limit=args.limit,
    )
    report(result)


def generate_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    batch_size = batch_size_of(args, 15, MAX_WHATSNEW_BATCH)
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    result = generate_whatsnew(
        store, store.read_json(key), sonnet(),
        batch_size=batch_size, concurrency=args.concurrency, limit=args.limit,
    )
    report(result)


def generate_session_writeups(store: LocalStore, args: argparse.Namespace) -> None:
    if args.limit is not None and args.limit < 1:
        raise ReinventError("--limit must be at least 1")
    if args.stop_after_failures < 1:
        raise ReinventError("--stop-after-failures must be at least 1")
    keys = None
    if args.keys is not None:
        keys = [key.strip() for key in args.keys.split(",") if key.strip()]
        if not keys:
            raise ReinventError("--keys was given but names no session")
    normalized = load_normalized(store, args.year)
    vocabulary = tag_vocabulary(store)
    if vocabulary is None:
        raise ReinventError(
            f"the {config.TAG_VOCABULARY_YEAR} catalog is missing: its tag names are needed; "
            f"run collect-catalog --year {config.TAG_VOCABULARY_YEAR} or scripts/pull-data.sh"
        )
    result = generate_sessions(
        store, normalized, sonnet(), vocabulary,
        keys=keys, limit=args.limit, concurrency=args.concurrency, stop_after_failures=args.stop_after_failures,
    )
    report(result)


def generate_whats_new_insights(store: LocalStore, args: argparse.Namespace) -> None:
    if args.limit is not None and args.limit < 1:
        raise ReinventError("--limit must be at least 1")
    if args.concurrency < 1:
        raise ReinventError("--concurrency must be at least 1")
    if args.stop_after_failures < 1:
        raise ReinventError("--stop-after-failures must be at least 1")
    keys = None
    if args.keys is not None:
        keys = [key.strip() for key in args.keys.split(",") if key.strip()]
        if not keys:
            raise ReinventError("--keys was given but names no announcement")
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    result = generate_insights(
        store, store.read_json(key), sonnet(),
        keys=keys, limit=args.limit, concurrency=args.concurrency, stop_after_failures=args.stop_after_failures,
    )
    report(result, stop_after_failures=args.stop_after_failures)


def build_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    raw = store.read_json(key)
    counts = publish_whatsnew(store, raw)
    print(
        f"what's new items: {counts['items']} in {counts['categories']} categories, "
        f"{counts['months']} months, {counts['insights']} insights"
    )
    if counts["skipped"]:
        shown = ", ".join(repr(public[:40]) for public in unusable_ids(raw)[:3])
        print(f"skipped {counts['skipped']} announcements with an unusable id: {shown}")


def collect_thumbs(store: LocalStore, args: argparse.Namespace) -> None:
    normalized = load_normalized(store, args.year)
    with httpx.Client(timeout=30, headers={"user-agent": "Mozilla/5.0"}) as client:
        result = collect_thumbnails(client, store, normalized.sessions, args.year, limit=args.limit)
    print(f"thumbnails saved: {result.saved}  kept: {result.kept}  missing: {len(result.missing)}")


def refresh_data(store: LocalStore, args: argparse.Namespace) -> int:
    from reinvent import refresh  # imported here: refresh uses the helpers above

    bucket = os.environ.get("CONTENT_BUCKET", "").strip()
    if not bucket:
        raise ReinventError("CONTENT_BUCKET is not set: name the content bucket in that environment variable")
    steps = [name.strip() for name in args.steps.split(",") if name.strip()] if args.steps else list(refresh.ORDER)
    if not steps:
        raise ReinventError("--steps was given but names no step")
    status = refresh.run_refresh(
        store, AwsCliMirror(bucket, store.root), args.year,
        steps=steps, model_factory=sonnet, limits=refresh.limits_from_env(), push=not args.no_push,
    )
    return refresh.exit_code(status, steps)


COMMANDS = {
    "collect-youtube": collect_youtube,
    "collect-catalog": collect_catalog,
    "collect-whatsnew": collect_whats_new,
    "import-captions": import_caption_bundle,
    "pending-captions": pending_captions,
    "build": build,
    "build-whatsnew": build_whats_new,
    "generate-abstracts": generate_abstract_summaries,
    "generate-whatsnew": generate_whats_new,
    "generate-sessions": generate_session_writeups,
    "generate-insights": generate_whats_new_insights,
    "collect-thumbnails": collect_thumbs,
    "refresh": refresh_data,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="reinvent", description="Collect and normalize re:Invent data.")
    parser.add_argument("--data-dir", default="data", help="local mirror of the bucket (default: data)")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, handler in COMMANDS.items():
        command = commands.add_parser(name)
        command.add_argument("--year", type=int, required=True)
        if name.startswith("generate-") or name == "collect-thumbnails":
            command.add_argument("--limit", type=int, default=None)
        if name in ("generate-abstracts", "generate-whatsnew"):
            command.add_argument("--batch-size", type=int, default=None)
        if name.startswith("generate-"):
            command.add_argument("--concurrency", type=int, default=6 if name == "generate-insights" else 4)
        if name in ("generate-sessions", "generate-insights"):
            command.add_argument("--stop-after-failures", type=int, default=10,
                                 help="stop starting items after this many failures in a row (default: 10)")
            command.add_argument("--keys", default=None, help="comma-separated keys (default: every session with a caption, every announcement)")
        if name == "collect-catalog":
            command.add_argument("--refresh", action="store_true", help="collect again even if today's file exists")
        if name == "refresh":
            command.add_argument("--steps", default=None, help="comma-separated: whatsnew, catalog, videos (default: all)")
            command.add_argument("--no-push", action="store_true", help="download and build, upload nothing")
        if name == "import-captions":
            command.add_argument("source", help="a folder, .zip or .tar.gz of caption files")
        command.set_defaults(handler=handler)
    args = parser.parse_args(argv)

    def shown(text: str) -> str:
        if args.command != "refresh":
            return text
        from reinvent.refresh import scrub  # the job's log must not hold what its status file hides

        return scrub(text)

    try:
        code = args.handler(LocalStore(args.data_dir), args)
    except ReinventError as error:
        print(f"error: {shown(str(error))}", file=sys.stderr)
        return 1
    except httpx.HTTPError as error:
        print(f"error: {type(error).__name__}: {shown(str(error))}", file=sys.stderr)
        return 1
    return code if isinstance(code, int) else 0


if __name__ == "__main__":
    raise SystemExit(main())
