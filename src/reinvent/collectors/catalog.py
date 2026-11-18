from __future__ import annotations

import time
from collections.abc import Callable

import httpx

from reinvent.errors import CollectError

URL = "https://catalog.awsevents.com/api/sessions"
PAGE_ORIGIN = "https://registration.awsevents.com"


def _items(payload: dict) -> tuple[list[dict], int | None]:
    """Return (items, total). The first page nests them in sectionList[0]; later pages are flat."""
    if payload.get("sectionList"):
        section = payload["sectionList"][0]
        return section.get("items") or [], section.get("total")
    if "items" in payload:
        return payload.get("items") or [], payload.get("total")
    raise CollectError(f"catalog answer has no items: keys={sorted(payload)[:8]}")


def collect_sessions(
    client: httpx.Client,
    api_profile_id: str,
    widget_id: str,
    *,
    pause: float = 0.4,
    sleep: Callable[[float], None] = time.sleep,
) -> dict:
    """Every session the public catalog lists, as the catalog returns them."""
    headers = {
        "rfapiprofileid": api_profile_id,
        "rfwidgetid": widget_id,
        "origin": PAGE_ORIGIN,
        "referer": PAGE_ORIGIN + "/",
        "user-agent": "Mozilla/5.0",
    }
    collected: list[dict] = []
    total: int | None = None
    while total is None or len(collected) < total:
        offset = len(collected)
        response = client.post(URL, headers=headers, data={
            "type": "session",
            "browserTimezone": "America/Los_Angeles",
            "catalogDisplay": "list",
            "from": str(offset),
        })
        if response.status_code != 200:
            raise CollectError(f"catalog answered {response.status_code} at offset {offset}")
        items, page_total = _items(response.json())
        if total is None:
            if not isinstance(page_total, int):
                raise CollectError("catalog answer has no total")
            total = page_total
            if total == 0:
                raise CollectError("catalog reports no sessions")
        if not items:
            break
        collected.extend(items)
        if len(collected) < total:
            sleep(pause)
    if len(collected) != total:
        raise CollectError(f"catalog returned {len(collected)} of {total} sessions")
    if len({item.get("code") for item in collected}) != len(collected):
        raise CollectError("catalog returned duplicate session codes")
    return {"total": total, "items": collected}
