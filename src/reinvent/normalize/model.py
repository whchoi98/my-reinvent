from __future__ import annotations

from dataclasses import dataclass, field

from reinvent.slug import slugify


@dataclass
class SessionTime:
    date: str  # "2026-11-30"
    start: str  # "16:00", local time at the venue
    end: str
    venue: str | None  # slug
    room: str | None


@dataclass
class Speaker:
    name: str
    company: str | None = None
    title: str | None = None


@dataclass
class Video:
    id: str
    url: str
    duration_sec: int
    published_at: str  # "2025-12-07"


@dataclass
class Session:
    key: str  # "<year>-<code>" or "<year>-yt-<videoId>"
    year: int
    code: str | None
    title: dict[str, str | None]  # {"en": ..., "ko": ...}; the original title in every language, "ko" stays None (titles are never translated)
    abstract: dict[str, str | None]
    source_abstract: str  # "catalog" or "youtube-description"
    type: str | None = None  # slug
    level: int | None = None  # 100..500
    topics: list[str] = field(default_factory=list)
    services: list[str] = field(default_factory=list)
    roles: list[str] = field(default_factory=list)
    industries: list[str] = field(default_factory=list)
    interests: list[str] = field(default_factory=list)
    features: list[str] = field(default_factory=list)
    times: list[SessionTime] = field(default_factory=list)
    speakers: list[Speaker] = field(default_factory=list)
    video: Video | None = None
    new_launch: bool = False


@dataclass
class Normalized:
    year: int
    sessions: list[Session]
    labels: dict[str, dict[str, str]]  # dimension -> slug -> English display name


class LabelBook:
    """Turns display names into slugs and remembers the English name of each slug, per dimension."""

    def __init__(self) -> None:
        self._names: dict[str, dict[str, str]] = {}

    def slug(self, dimension: str, value: str) -> str:
        key = slugify(value)
        self._names.setdefault(dimension, {}).setdefault(key, value)
        return key

    def as_dict(self) -> dict[str, dict[str, str]]:
        return {dimension: dict(names) for dimension, names in self._names.items()}
