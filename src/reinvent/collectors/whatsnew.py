from __future__ import annotations

from datetime import date, datetime, timezone
from urllib.parse import urljoin
from zoneinfo import ZoneInfo

import httpx

from reinvent.errors import CollectError

API = "https://aws.amazon.com/api/dirs/items/search"
SITE = "https://aws.amazon.com"
PACIFIC = ZoneInfo("America/Los_Angeles")
_PRODUCTS = "whats-new-v2#general-products"
_CATEGORIES = "whats-new-v2#marketing-marchitecture"


def pacific_date(post_datetime: str) -> date:
    """The calendar day of a post in the event's time zone."""
    moment = datetime.fromisoformat(post_datetime.replace("Z", "+00:00"))
    return moment.astimezone(PACIFIC).date()


def _tag_names(tags: list[dict], namespace: str) -> list[str]:
    names: list[str] = []
    for tag in tags:
        name = (tag.get("name") or "").strip()
        if tag.get("tagNamespaceId") == namespace and name and name not in names:
            names.append(name)
    return names


def collect_whatsnew(
    client: httpx.Client,
    year: int,
    start: date,
    end: date,
    *,
    page_size: int = 100,
    max_pages: int = 60,
    now: datetime | None = None,
) -> dict:
    """What's New posts tagged with the year whose Pacific date falls in [start, end]."""
    found: dict[str, dict] = {}
    for page in range(max_pages):
        response = client.get(
            API,
            params={
                "item.directoryId": "whats-new-v2",
                "sort_by": "item.additionalFields.postDateTime",
                "sort_order": "desc",
                "size": page_size,
                "item.locale": "en_US",
                "page": page,
                "tags.id": f"whats-new-v2#year#{year}",
            },
            headers={"user-agent": "Mozilla/5.0"},
        )
        if response.status_code != 200:
            raise CollectError(f"What's New answered {response.status_code} on page {page}")
        entries = response.json().get("items")
        if entries is None:
            raise CollectError("What's New answer has no items")
        if not entries:
            if page == 0:
                raise CollectError(f"What's New returned no items for {year}")
            break
        newest: date | None = None
        for entry in entries:
            item = entry["item"]
            fields = item["additionalFields"]
            posted = pacific_date(fields["postDateTime"])
            if newest is None or posted > newest:
                newest = posted
            if not (start <= posted <= end):
                continue
            link = (fields.get("headlineUrl") or "").strip()
            if not link:
                raise CollectError(f"What's New item {item['id']} has no link")
            tags = entry.get("tags") or []
            found[item["id"]] = {
                "id": item["id"],
                "date": posted.isoformat(),
                "postedAt": fields["postDateTime"],
                "title": fields["headline"].strip(),
                "url": urljoin(SITE + "/", link),
                "bodyHtml": fields.get("postBody", ""),
                "products": _tag_names(tags, _PRODUCTS),
                "categories": _tag_names(tags, _CATEGORIES),
            }
        if newest is not None and newest < start:
            break
    else:
        raise CollectError(f"What's New window not exhausted after {max_pages} pages")

    items = sorted(found.values(), key=lambda item: (item["postedAt"], item["id"]), reverse=True)
    return {
        "year": year,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "fetchedAt": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "items": items,
    }
