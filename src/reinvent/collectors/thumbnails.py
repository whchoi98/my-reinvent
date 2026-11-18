from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field

import httpx

from reinvent.errors import CollectError
from reinvent.normalize.model import Session
from reinvent.store import LocalStore

HOST = "https://i.ytimg.com/vi"
SIZES = ("maxresdefault", "hqdefault")  # 1280x720 first, then the size every video has
MIN_BYTES = 2000  # the "no image" placeholder is smaller


def thumb_key(year: int, key: str) -> str:
    return f"public/img/{year}/{key}.jpg"


@dataclass
class ThumbResult:
    saved: int = 0
    kept: int = 0
    missing: list[str] = field(default_factory=list)


def _fetch(client: httpx.Client, video_id: str) -> bytes | None:
    for size in SIZES:
        response = client.get(f"{HOST}/{video_id}/{size}.jpg")
        if response.status_code == 404:
            continue
        if response.status_code != 200:
            raise CollectError(f"thumbnail host answered {response.status_code} for {video_id}")
        if response.headers.get("content-type", "").startswith("image/jpeg") and len(response.content) >= MIN_BYTES:
            return response.content
    return None


def collect_thumbnails(
    client: httpx.Client,
    store: LocalStore,
    sessions: list[Session],
    year: int,
    *,
    pause: float = 0.2,
    sleep: Callable[[float], None] = time.sleep,
    limit: int | None = None,
) -> ThumbResult:
    """Store one still image per video. Files that exist are kept, so a rerun only fetches new videos."""
    result = ThumbResult()
    for session in sessions:
        if session.video is None:
            continue
        target = thumb_key(year, session.key)
        if store.exists(target):
            result.kept += 1
            continue
        if limit is not None and result.saved >= limit:
            break
        data = _fetch(client, session.video.id)
        if data is None:
            result.missing.append(session.key)
            continue
        store.write_bytes(target, data)
        result.saved += 1
        sleep(pause)
    return result
