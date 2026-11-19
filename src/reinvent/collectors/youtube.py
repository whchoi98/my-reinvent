from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import datetime, timezone
from typing import Any

import httpx

from reinvent.errors import CollectError, NothingYet, NoVideoYet

API = "https://www.googleapis.com/youtube/v3/"
_DURATION = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")
_EVENT_NAME = re.compile(r"re:?\s?invent", re.IGNORECASE)


def parse_duration(iso: str) -> int:
    """Seconds in an ISO 8601 duration such as "PT44M9S"."""
    match = _DURATION.match(iso or "")
    if not match:
        raise CollectError(f"unexpected duration: {iso!r}")
    days, hours, minutes, seconds = (int(group or 0) for group in match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def is_event_playlist(title: str, year: int) -> bool:
    return str(year) in title and _EVENT_NAME.search(title) is not None


def _get(client: httpx.Client, api_key: str, resource: str, **params: Any) -> dict:
    response = client.get(API + resource, params=params, headers={"x-goog-api-key": api_key})
    if response.status_code != 200:
        try:
            message = response.json()["error"]["message"]
        except Exception:
            message = response.text[:200]
        raise CollectError(f"YouTube API {resource} answered {response.status_code}: {message}")
    return response.json()


def _pages(client: httpx.Client, api_key: str, resource: str, **params: Any) -> Iterator[dict]:
    token: str | None = None
    while True:
        extra = {"pageToken": token} if token else {}
        page = _get(client, api_key, resource, **params, **extra)
        yield from page.get("items", [])
        token = page.get("nextPageToken")
        if not token:
            return


def collect_videos(
    client: httpx.Client,
    api_key: str,
    channel_id: str,
    year: int,
    *,
    now: datetime | None = None,
) -> dict:
    """Every video in the channel's re:Invent playlists for one year, with its metadata."""
    playlists = [
        {"id": playlist["id"], "title": playlist["snippet"]["title"]}
        for playlist in _pages(client, api_key, "playlists", part="snippet", channelId=channel_id, maxResults=50)
        if is_event_playlist(playlist["snippet"]["title"], year)
    ]
    if not playlists:
        raise NothingYet(f"no re:Invent {year} playlist found on channel {channel_id}")

    membership: dict[str, list[str]] = {}
    for playlist in playlists:
        for item in _pages(
            client, api_key, "playlistItems", part="contentDetails", playlistId=playlist["id"], maxResults=50
        ):
            titles = membership.setdefault(item["contentDetails"]["videoId"], [])
            if playlist["title"] not in titles:
                titles.append(playlist["title"])

    video_ids = list(membership)
    videos: list[dict] = []
    for start in range(0, len(video_ids), 50):
        chunk = video_ids[start : start + 50]
        page = _get(
            client, api_key, "videos", part="snippet,contentDetails,statistics", id=",".join(chunk), maxResults=50
        )
        if "items" not in page:
            raise CollectError("YouTube API videos answer has no items")
        for item in page["items"]:
            snippet = item["snippet"]
            videos.append({
                "id": item["id"],
                "url": f"https://www.youtube.com/watch?v={item['id']}",
                "title": snippet["title"],
                "description": snippet.get("description", ""),
                "publishedAt": snippet["publishedAt"],
                "durationSec": parse_duration(item["contentDetails"]["duration"]),
                "hasCaption": item["contentDetails"].get("caption") == "true",
                "viewCount": int(item.get("statistics", {}).get("viewCount", 0)),
                "playlists": membership[item["id"]],
            })

    if not videos:
        raise NoVideoYet(f"the re:Invent {year} playlists have no videos yet")

    return {
        "year": year,
        "channelId": channel_id,
        "fetchedAt": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "playlists": playlists,
        "videos": videos,
    }
