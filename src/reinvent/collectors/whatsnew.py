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
# Posts from the newer publishing path carry none of the whats-new-v2 tags (no year, no category): their
# product is in this namespace, with a display name ("Amazon DynamoDB") and the slug at the end of the id.
_GLOBAL_PRODUCTS = "GLOBAL#aws-aws-products-and-services"
# The source's order among posts of the same minute changes between requests, so a post can fall between
# two pages of one walk. Two walks whose pages end at different places lose a post only if both miss it.
PAGE_SIZES = (100, 73)
RESULT_LIMIT = 10_000  # the source answers nothing past this many results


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


def _products(tags: list[dict]) -> list[str]:
    names = _tag_names(tags, _PRODUCTS)
    for tag in tags:
        slug = (tag.get("id") or "").split("#")[-1].strip()
        if tag.get("tagNamespaceId") == _GLOBAL_PRODUCTS and slug and slug not in names:
            names.append(slug)
    return names


def _walk(client: httpx.Client, year: int, start: date, end: date, page_size: int, max_pages: int, found: dict[str, dict]) -> None:
    """One pass over the list, newest first, down to the first page that lies wholly before `start`."""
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
            # The list goes back many years, so it cannot end inside the window: the answer was cut short.
            raise CollectError(f"What's New ended on page {page} before {start.isoformat()}")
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
                "products": _products(tags),
                "categories": _tag_names(tags, _CATEGORIES),
            }
        if newest is not None and newest < start:
            return
    raise CollectError(f"What's New window not exhausted after {max_pages} pages")


def collect_whatsnew(
    client: httpx.Client,
    year: int,
    start: date,
    end: date,
    *,
    page_sizes: tuple[int, ...] = PAGE_SIZES,
    max_pages: int | None = None,
    now: datetime | None = None,
) -> dict:
    """What's New posts whose Pacific date falls in [start, end], whatever their tags.

    The list is not filtered by the year tag: posts from the newer publishing path have none (388 of the
    2,694 posts of 2025). It is walked once per page size and the walks are merged.
    """
    found: dict[str, dict] = {}
    for page_size in page_sizes:
        _walk(client, year, start, end, page_size, max_pages or RESULT_LIMIT // page_size, found)

    items = sorted(found.values(), key=lambda item: (item["postedAt"], item["id"]), reverse=True)
    return {
        "year": year,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "fetchedAt": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),
        "items": items,
    }
