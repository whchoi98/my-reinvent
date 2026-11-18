from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

from reinvent import config
from reinvent.captions import import_captions
from reinvent.collectors.catalog import collect_sessions
from reinvent.collectors.whatsnew import collect_whatsnew
from reinvent.collectors.youtube import collect_videos
from reinvent.errors import ReinventError
from reinvent.normalize.catalog import normalize_catalog
from reinvent.normalize.publish import publish_sessions
from reinvent.normalize.whatsnew import publish_whatsnew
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
    if store.exists(key):
        print(f"catalog sessions: already collected today ({key}); the catalog is fetched once a day")
        return
    profile, widget = config.catalog_ids(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_sessions(client, profile, widget)
    store.write_json(key, raw)
    print(f"catalog sessions: {raw['total']}")


def collect_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    event = config.event(args.year)
    with httpx.Client(timeout=40) as client:
        raw = collect_whatsnew(client, args.year, event.whatsnew_from, event.end)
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
        f"imported: {len(result.imported)}  invalid files: {len(result.invalid)}  "
        f"unknown videos: {len(result.unknown)}  still missing: {len(result.missing)}"
    )


def build(store: LocalStore, args: argparse.Namespace) -> None:
    year = args.year
    snapshots = [key for key in store.list(catalog_prefix(year)) if key.rsplit("/", 1)[-1].startswith("sessions-")]
    if snapshots:
        normalized = normalize_catalog(store.read_json(snapshots[-1])["items"], year)
    elif store.exists(videos_key(year)):
        normalized = normalize_videos(store.read_json(videos_key(year)), year)
    else:
        raise ReinventError(f"no raw data for {year}: run a collect command first")
    publish_sessions(store, normalized)
    print(f"sessions: {len(normalized.sessions)}")


def build_whats_new(store: LocalStore, args: argparse.Namespace) -> None:
    key = whatsnew_key(args.year)
    if not store.exists(key):
        raise ReinventError(f"{key} is missing: run collect-whatsnew --year {args.year} first")
    public = publish_whatsnew(store, store.read_json(key))
    print(f"what's new items: {len(public['items'])} in {len(public['categories'])} categories")


COMMANDS = {
    "collect-youtube": collect_youtube,
    "collect-catalog": collect_catalog,
    "collect-whatsnew": collect_whats_new,
    "import-captions": import_caption_bundle,
    "build": build,
    "build-whatsnew": build_whats_new,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="reinvent", description="Collect and normalize re:Invent data.")
    parser.add_argument("--data-dir", default="data", help="local mirror of the bucket (default: data)")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, handler in COMMANDS.items():
        command = commands.add_parser(name)
        command.add_argument("--year", type=int, required=True)
        if name == "import-captions":
            command.add_argument("source", help="a folder, .zip or .tar.gz of caption files")
        command.set_defaults(handler=handler)
    args = parser.parse_args(argv)
    try:
        args.handler(LocalStore(args.data_dir), args)
    except ReinventError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except httpx.HTTPError as error:
        print(f"error: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
