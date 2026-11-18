from __future__ import annotations

import hashlib

from reinvent.normalize.model import Session

GAP_MS = 30_000  # a paragraph closes at the first sentence end after this much speech
HARD_MS = 75_000  # or here when no sentence end comes (automatic captions without punctuation)
_SENTENCE_END = (".", "?", "!", '."', '?"', '!"', ".”", "?”", "!”")


def stamp(seconds: int) -> str:
    """A video time as mm:ss, or h:mm:ss from one hour on."""
    hours, rest = divmod(max(0, int(seconds)), 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes:02d}:{secs:02d}"


def paragraphs(json3: dict) -> list[tuple[int, str]]:
    """(start second, text) for each stretch of speech in a json3 caption."""
    rows: list[tuple[int, str]] = []
    start: int | None = None
    parts: list[str] = []
    for event in json3.get("events") or []:
        if not isinstance(event, dict) or not isinstance(event.get("segs"), list):
            continue
        spoken = "".join(str(seg.get("utf8") or "") for seg in event["segs"] if isinstance(seg, dict))
        text = " ".join(spoken.split())
        if not text:
            continue
        at = event.get("tStartMs") or 0
        if isinstance(at, bool) or not isinstance(at, (int, float)):
            continue
        at = int(at)
        if start is None:
            start = at
        parts.append(text)
        elapsed = at - start
        if elapsed >= HARD_MS or (elapsed >= GAP_MS and text.endswith(_SENTENCE_END)):
            rows.append((start // 1000, " ".join(parts)))
            start, parts = None, []
    if parts:
        rows.append(((start or 0) // 1000, " ".join(parts)))
    return rows


def render(rows: list[tuple[int, str]]) -> str:
    """The transcript as the model reads it: one paragraph per line, its start time in front."""
    return "\n".join(f"[{stamp(at)}] {text}" for at, text in rows)


def caption_key(year: int, video_id: str) -> str:
    return f"raw/youtube/{year}/captions/{video_id}.json3"


def source_hash(session: Session, caption: bytes) -> str:
    """Identifies the title, description and caption a generated text was written from."""
    digest = hashlib.sha256()
    digest.update(f"{session.title.get('en') or ''}\n{session.abstract.get('en') or ''}\n".encode("utf-8"))
    digest.update(caption)
    return digest.hexdigest()[:16]
