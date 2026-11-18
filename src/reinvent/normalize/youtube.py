from __future__ import annotations

import re
from collections import defaultdict

from reinvent.normalize.model import Normalized, Session, Video
from reinvent.slug import slugify

_PREFIX = re.compile(r"^\s*AWS re:Invent\s+\S*\s*[-–—:|]\s*", re.IGNORECASE)
_CODE = re.compile(r"\s*[(\-–|]?\s*\b([A-Z]{3,4}\d{3,4}(?:-[A-Z0-9]+)?)\)?\s*$")
_BOILERPLATE = re.compile(r"^\s*(Learn more|More AWS events|Subscribe|ABOUT AWS)", re.IGNORECASE)

_TYPE_BY_PLAYLIST = (
    ("Innovation Talks", "Innovation talk"),
    ("Lightning Talks", "Lightning talk"),
    ("Code Talks", "Code talk"),
    ("Partner Sessions", "Partner session"),
)

# Topic playlists of the AWS Events channel -> topic names the session catalog uses.
_TOPIC_PLAYLISTS: dict[str, tuple[str, ...]] = {
    "Analytics": ("Analytics",),
    "Application Integration": ("Application Integration",),
    "Architecture": ("Architecture",),
    "Artificial Intelligence": ("Artificial Intelligence",),
    "Business Applications": ("Business Applications",),
    "Cloud Operations": ("Cloud Operations",),
    "Compute": ("Compute",),
    "Databases": ("Databases",),
    "Developer Tools": ("Developer Tools",),
    "Hybrid Cloud & Multicloud": ("Hybrid Cloud & Multicloud",),
    "Industry Solutions": ("Industry Solutions",),
    "Migration & Modernization": ("Migration & Modernization",),
    "Networking & Content Delivery": ("Networking & Content Delivery",),
    "Open Source": ("Open Source",),
    "Security & Identity": ("Security & Identity",),
    "Serverless & Containers": ("Serverless", "Containers"),
    "Storage": ("Storage",),
}

# Session code prefixes of the technical tracks -> topic names.
_TOPIC_BY_PREFIX: dict[str, tuple[str, ...]] = {
    "AIM": ("Artificial Intelligence",),
    "ANT": ("Analytics",),
    "API": ("Application Integration",),
    "ARC": ("Architecture",),
    "BIZ": ("Business Applications",),
    "CMP": ("Compute",),
    "CNS": ("Serverless", "Containers"),
    "COP": ("Cloud Operations",),
    "DAT": ("Databases",),
    "DVT": ("Developer Tools",),
    "HMC": ("Hybrid Cloud & Multicloud",),
    "IND": ("Industry Solutions",),
    "MAM": ("Migration & Modernization",),
    "NET": ("Networking & Content Delivery",),
    "OPN": ("Open Source",),
    "SEC": ("Security & Identity",),
    "STG": ("Storage",),
}


def split_title(raw_title: str) -> tuple[str, str | None]:
    """Return (title without the event prefix and code, session code or None)."""
    body = _PREFIX.sub("", raw_title.strip(), count=1)
    match = _CODE.search(body)
    if not match:
        return body.strip(), None
    return body[: match.start()].strip(), match.group(1)


def abstract_from_description(description: str) -> str:
    """The abstract that opens a video description, without the channel's closing links."""
    kept: list[str] = []
    for line in description.splitlines():
        if _BOILERPLATE.match(line):
            break
        kept.append(line)
    return re.sub(r"\s+", " ", " ".join(kept)).strip()


def session_type(raw_title: str, playlists: list[str]) -> str:
    joined = " | ".join(playlists)
    if "Keynote Customers" in joined:
        return "Keynote customer segment"
    if re.search(r"\bkeynote\b", raw_title, re.IGNORECASE):
        return "Keynote"
    for marker, name in _TYPE_BY_PLAYLIST:
        if marker in joined:
            return name
    return "Breakout session"


def level_from_code(code: str | None) -> int | None:
    match = re.match(r"[A-Z]+(\d)", code or "")
    if not match:
        return None
    level = int(match.group(1)) * 100
    return level if 100 <= level <= 500 else None


def topics_for(playlists: list[str], code: str | None) -> list[str]:
    names: list[str] = []
    for playlist in playlists:
        for name in _TOPIC_PLAYLISTS.get(playlist.rsplit(" - ", 1)[-1].strip(), ()):
            if name not in names:
                names.append(name)
    if not names and code:
        prefix = re.match(r"[A-Z]+", code)
        if prefix:
            names.extend(_TOPIC_BY_PREFIX.get(prefix.group(0), ()))
    return names


def normalize_videos(raw: dict, year: int) -> Normalized:
    """One session per video. A code that appears twice stays with the earliest video."""
    labels: dict[str, dict[str, str]] = defaultdict(dict)

    def slug(dimension: str, value: str) -> str:
        key = slugify(value)
        labels[dimension].setdefault(key, value)
        return key

    sessions: list[Session] = []
    used: set[str] = set()
    for video in sorted(raw["videos"], key=lambda entry: (entry["publishedAt"], entry["id"])):
        title, code = split_title(video["title"])
        key = f"{year}-{code}" if code else f"{year}-yt-{video['id']}"
        if key in used:
            key = f"{year}-yt-{video['id']}"
        used.add(key)
        sessions.append(Session(
            key=key,
            year=year,
            code=code,
            title={"en": title, "ko": None},
            abstract={"en": abstract_from_description(video["description"]), "ko": None},
            source_abstract="youtube-description",
            type=slug("type", session_type(video["title"], video["playlists"])),
            level=level_from_code(code),
            topics=[slug("topic", name) for name in topics_for(video["playlists"], code)],
            video=Video(
                id=video["id"],
                url=video["url"],
                duration_sec=video["durationSec"],
                published_at=video["publishedAt"][:10],
            ),
        ))
    sessions.sort(key=lambda session: session.key)
    return Normalized(year=year, sessions=sessions, labels={name: dict(values) for name, values in labels.items()})
