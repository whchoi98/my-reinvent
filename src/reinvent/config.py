from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from reinvent.errors import ConfigError

YOUTUBE_CHANNEL_ID = "UCdoadna9HFHsxXWhafhNvKw"  # AWS Events


@dataclass(frozen=True)
class Event:
    year: int
    start: date  # first day of the event
    end: date  # last day of the event
    whatsnew_from: date  # first day of the What's New window
    whatsnew_to: date  # last day of the What's New window (may lie in the future)


REFRESH_YEARS = (2026,)  # the unattended refresh touches the event year only

EVENTS: dict[int, Event] = {
    2025: Event(2025, date(2025, 12, 1), date(2025, 12, 5), date(2025, 1, 1), date(2025, 12, 31)),
    2026: Event(2026, date(2026, 11, 30), date(2026, 12, 4), date(2026, 10, 1), date(2026, 12, 31)),
}


def event(year: int) -> Event:
    try:
        return EVENTS[year]
    except KeyError:
        raise ConfigError(f"no event is defined for {year}") from None


def config_dir() -> Path:
    return Path(os.environ.get("REINVENT_CONFIG_DIR", "~/.config/my-reinvent")).expanduser()


def youtube_api_key() -> str:
    value = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if value:
        return value
    path = config_dir() / "youtube_api_key"
    if path.is_file():
        value = path.read_text(encoding="utf-8").strip()
        if value:
            return value
    raise ConfigError(f"YouTube API key not found: set YOUTUBE_API_KEY or write the key to {path}")


def catalog_ids(year: int) -> tuple[str, str]:
    """Return (api profile id, widget id) the public catalog page sends with its query."""
    profile = os.environ.get("CATALOG_API_PROFILE_ID", "").strip()
    widget = os.environ.get("CATALOG_WIDGET_ID", "").strip()
    if profile and widget:
        return profile, widget
    path = config_dir() / "catalog.json"
    if path.is_file():
        entry = json.loads(path.read_text(encoding="utf-8")).get(str(year)) or {}
        profile, widget = entry.get("api_profile_id", ""), entry.get("widget_id", "")
        if profile and widget:
            return profile, widget
    raise ConfigError(
        f"catalog access values for {year} not found: set CATALOG_API_PROFILE_ID and "
        f"CATALOG_WIDGET_ID or add them to {path}"
    )


SONNET_MODEL = "global.anthropic.claude-sonnet-5-5"  # every generation job uses Sonnet 5.5
TAG_VOCABULARY_YEAR = 2026  # sessions of every year are tagged with this catalog's identifiers


def bedrock_region() -> str:
    return os.environ.get("AWS_REGION", "").strip() or "ap-northeast-2"
