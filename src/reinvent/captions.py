from __future__ import annotations

import json
import re
import tarfile
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

from reinvent.store import LocalStore

_NAME = re.compile(r"^(?P<id>[A-Za-z0-9_-]{11})\.(?P<lang>[A-Za-z0-9-]+)\.json3$")
_LANG_ORDER = ("en", "en-US", "en-GB")
# yt-dlp names a track that YouTube translated into English "en-<source track>", e.g. en-en-US.
_TRANSLATED = re.compile(r"^en-en(-|$)")
# Automatic tracks are written as rolling caption windows. Only some of them carry acAsrConf.
_AUTO_EVENT_KEYS = ("aAppend", "wWinId")
_AUTO_SEGMENT_KEYS = ("acAsrConf", "tOffsetMs")


@dataclass
class Track:
    video_id: str
    lang: str
    data: bytes
    asr: bool  # automatic: speech recognition, or a machine retelling of it
    events: int  # number of segments that carry text


@dataclass
class ImportResult:
    imported: list[str] = field(default_factory=list)  # video ids written by this import
    automatic: list[str] = field(default_factory=list)  # imported video ids whose only usable caption is automatic
    invalid: list[str] = field(default_factory=list)  # file names that are not usable caption files
    unknown: list[str] = field(default_factory=list)  # video ids that are not in the video list
    missing: list[str] = field(default_factory=list)  # video ids still without a caption


def iter_caption_files(source: Path) -> Iterator[tuple[str, bytes]]:
    """Yield (file name, content) for every *.json3 file in a folder, a .zip or a .tar.gz.

    Archives are read in place. Nothing is extracted to disk.
    """
    source = Path(source)
    if source.is_dir():
        for path in sorted(source.rglob("*.json3")):
            yield path.name, path.read_bytes()
    elif zipfile.is_zipfile(source):
        with zipfile.ZipFile(source) as archive:
            for info in archive.infolist():
                if not info.is_dir() and info.filename.endswith(".json3"):
                    yield Path(info.filename).name, archive.read(info)
    elif tarfile.is_tarfile(source):
        with tarfile.open(source) as archive:
            for member in archive:
                if member.isfile() and member.name.endswith(".json3"):
                    handle = archive.extractfile(member)
                    if handle is not None:
                        yield Path(member.name).name, handle.read()
    else:
        raise ValueError(f"not a folder, .zip or .tar.gz: {source}")


def parse_track(name: str, data: bytes) -> Track | None:
    """A caption track, or None when the file is not a usable json3 caption."""
    match = _NAME.match(name)
    if not match:
        return None
    try:
        events = json.loads(data.decode("utf-8")).get("events")
    except (ValueError, AttributeError, RecursionError):
        return None
    if not isinstance(events, list):
        return None
    segments = [
        segment
        for event in events
        if isinstance(event, dict)
        for segment in (event.get("segs") if isinstance(event.get("segs"), list) else [])
        if isinstance(segment, dict)
    ]
    spoken = [segment for segment in segments if str(segment.get("utf8") or "").strip()]
    if not spoken:
        return None
    automatic = any(key in event for event in events if isinstance(event, dict) for key in _AUTO_EVENT_KEYS) or any(
        key in segment for segment in segments for key in _AUTO_SEGMENT_KEYS
    )
    return Track(match["id"], match["lang"], data, automatic, len(spoken))


def _rank(track: Track) -> tuple[int, int, int, int, str]:
    language = _LANG_ORDER.index(track.lang) if track.lang in _LANG_ORDER else len(_LANG_ORDER)
    translated = 1 if _TRANSLATED.match(track.lang) else 0
    # Among automatic tracks the plain "en" one can be a machine retelling, so the recognition itself goes first.
    retold = 1 if track.asr and not track.lang.endswith("-orig") else 0
    return (1 if track.asr else 0, translated, retold, language, track.lang)


def choose_track(tracks: list[Track]) -> Track:
    """Hand-made captions before automatic ones, a source track before its translated copy,
    the original recognition before other automatic tracks, then plain English before other variants."""
    return min(tracks, key=_rank)


def captions_prefix(year: int) -> str:
    return f"raw/youtube/{year}/captions"


def import_captions(source: Path, store: LocalStore, year: int, valid_ids: set[str]) -> ImportResult:
    """Store one caption per known video and record which track was chosen."""
    result = ImportResult()
    tracks: dict[str, list[Track]] = {}
    for name, data in iter_caption_files(source):
        track = parse_track(name, data)
        if track is None:
            result.invalid.append(name)
        elif track.video_id not in valid_ids:
            if track.video_id not in result.unknown:
                result.unknown.append(track.video_id)
        else:
            tracks.setdefault(track.video_id, []).append(track)

    prefix = captions_prefix(year)
    index_key = f"{prefix}/_index.json"
    index = store.read_json(index_key) if store.exists(index_key) else {}
    for video_id in sorted(tracks):
        best = choose_track(tracks[video_id])
        store.write_bytes(f"{prefix}/{video_id}.json3", best.data)
        index[video_id] = {"lang": best.lang, "asr": best.asr, "events": best.events}
        result.imported.append(video_id)
        if best.asr:
            result.automatic.append(video_id)
    store.write_json(index_key, index)
    result.missing = sorted(valid_ids - set(index))
    return result
