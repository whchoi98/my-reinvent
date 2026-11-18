from __future__ import annotations

import re
from collections import defaultdict

from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker
from reinvent.slug import slugify
from reinvent.text import clean_text

_REPEAT = re.compile(r"-(R\d*|D\d+)$")
_ATTRIBUTES = {  # catalog attribute_id -> (Session field, label dimension)
    "Topic": ("topics", "topic"),
    "Services": ("services", "service"),
    "Role": ("roles", "role"),
    "Industry": ("industries", "industry"),
    "AreaofInterest": ("interests", "interest"),
    "Features": ("features", "feature"),
}


def base_code(code: str) -> str:
    """The code without a repeat ("-R", "-R1") or day ("-D3") suffix."""
    return _REPEAT.sub("", code)


def _values(item: dict, attribute_id: str) -> list[str]:
    return [
        attribute["value"].strip()
        for attribute in item.get("attributevalues") or []
        if attribute.get("attribute_id") == attribute_id and (attribute.get("value") or "").strip()
    ]


def _level(item: dict) -> int | None:
    for value in _values(item, "Level"):
        match = re.match(r"(\d{3})", value)
        if match:
            return int(match.group(1))
    return None


def normalize_catalog(items: list[dict], year: int) -> Normalized:
    """Group repeats under their base code and map catalog attributes to the session model."""
    labels: dict[str, dict[str, str]] = defaultdict(dict)

    def slug(dimension: str, value: str) -> str:
        key = slugify(value)
        labels[dimension].setdefault(key, value)
        return key

    groups: dict[str, list[dict]] = defaultdict(list)
    for item in items:
        groups[base_code(item["code"])].append(item)

    sessions: list[Session] = []
    for code in sorted(groups):
        members = sorted(groups[code], key=lambda member: member["code"])
        first = members[0]
        session = Session(
            key=f"{year}-{code}",
            year=year,
            code=code,
            title={"en": clean_text(first.get("title")), "ko": None},
            abstract={"en": clean_text(first.get("abstract")), "ko": None},
            source_abstract="catalog",
            type=slug("type", first["type"]) if first.get("type") else None,
            level=_level(first),
        )
        for member in members:
            for attribute_id, (field_name, dimension) in _ATTRIBUTES.items():
                target: list[str] = getattr(session, field_name)
                for value in _values(member, attribute_id):
                    if value.upper().startswith("DNU"):
                        continue
                    key = slug(dimension, value)
                    if key not in target:
                        target.append(key)
            if _values(member, "Newlaunchsessions") or "New launch" in _values(member, "SessionAppendices"):
                session.new_launch = True
            venues = _values(member, "Venue")
            for slot in member.get("times") or []:
                room = (slot.get("room") or "").strip() or None
                venue_name = venues[0] if venues else (room.split(" | ")[0] if room else None)
                session.times.append(SessionTime(
                    date=slot["date"],
                    start=slot["startTime"],
                    end=slot["endTime"],
                    venue=slug("venue", venue_name) if venue_name else None,
                    room=room,
                ))
            if "Yes" not in _values(member, "HideSpeakers"):
                for person in member.get("participants") or []:
                    name = (person.get("fullName") or person.get("globalFullName") or "").strip()
                    if name and all(speaker.name != name for speaker in session.speakers):
                        session.speakers.append(Speaker(
                            name=name,
                            company=(person.get("companyName") or "").strip() or None,
                            title=(person.get("jobTitle") or "").strip() or None,
                        ))
        session.times.sort(key=lambda slot: (slot.date, slot.start))
        sessions.append(session)

    return Normalized(year=year, sessions=sessions, labels={name: dict(values) for name, values in labels.items()})
