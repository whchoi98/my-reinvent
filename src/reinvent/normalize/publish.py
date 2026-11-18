from __future__ import annotations

from dataclasses import asdict, replace
from datetime import datetime, timezone

from reinvent.errors import ReinventError
from reinvent.generate.store import fresh, load_abstracts, load_records, written_from
from reinvent.generate.writeup import link_problems
from reinvent.normalize.labels import LEVEL_LABELS, day_label, label
from reinvent.normalize.model import Normalized, Session, SessionTime, Speaker
from reinvent.store import LocalStore
from reinvent.text import lead
from reinvent.transcript import caption_key, source_hash

LANGS = ("ko", "en")

# facet name in the index -> (Session attribute, label dimension)
_LIST_FACETS = (
    ("topic", "topics", "topic"),
    ("service", "services", "service"),
    ("role", "roles", "role"),
    ("industry", "industries", "industry"),
    ("interest", "interests", "interest"),
)


def pick(texts: dict[str, str | None], lang: str) -> str:
    """The text in the language, or the English text when that language is not written yet."""
    return texts.get(lang) or texts.get("en") or ""


def original_title(session: Session) -> str:
    """Session titles are never translated: every language shows the original."""
    return session.title.get("en") or ""


def _time(slot: SessionTime) -> dict:
    return {"date": slot.date, "start": slot.start, "end": slot.end, "venue": slot.venue, "room": slot.room}


def one_line(session: Session, lang: str, generated: dict | None = None) -> str:
    written = (generated or {}).get("oneLine", {}).get(lang)
    return written or lead(pick(session.abstract, lang))


def index_entry(session: Session, lang: str, generated: dict | None = None) -> dict:
    return {
        "key": session.key,
        "code": session.code,
        "title": original_title(session),
        "titleOriginal": original_title(session),
        "oneLine": one_line(session, lang, generated),
        "type": session.type,
        "level": session.level,
        "topics": session.topics,
        "services": session.services,
        "roles": session.roles,
        "industries": session.industries,
        "interests": session.interests,
        "times": [_time(slot) for slot in session.times],
        "speakers": [speaker.name for speaker in session.speakers],
        "video": {"id": session.video.id, "durationSec": session.video.duration_sec} if session.video else None,
        "hasDetail": bool((generated or {}).get("detail")),
        "newLaunch": session.new_launch,
    }


def build_facets(normalized: Normalized, lang: str) -> dict:
    """The values each filter offers, with display names in one language."""
    sessions = normalized.sessions

    def options(dimension: str, used: set[str]) -> list[dict]:
        english = normalized.labels.get(dimension, {})
        rows = [{"id": slug, "label": label(dimension, slug, english.get(slug, slug), lang)} for slug in used]
        return sorted(rows, key=lambda row: (row["label"].casefold(), row["id"]))

    facets: dict[str, list[dict]] = {
        name: options(dimension, {value for session in sessions for value in getattr(session, attribute)})
        for name, attribute, dimension in _LIST_FACETS
    }
    facets["type"] = options("type", {session.type for session in sessions if session.type})
    facets["venue"] = options("venue", {slot.venue for session in sessions for slot in session.times if slot.venue})
    facets["level"] = [
        {"id": level, "label": LEVEL_LABELS[level][lang]}
        for level in sorted({session.level for session in sessions if session.level in LEVEL_LABELS})
    ]
    facets["day"] = [
        {"id": day, "label": day_label(day, lang)}
        for day in sorted({slot.date for session in sessions for slot in session.times})
    ]
    return facets


def _summary(generated: dict | None) -> dict | None:
    """Both languages when the text came from a transcript, Korean only when it came from an abstract."""
    if not generated:
        return None
    summary = generated["summary"]
    return {"ko": summary.get("ko"), "en": summary.get("en")}


def with_written_tags(session: Session, facts: dict) -> Session:
    """The session with the tags and speakers its transcript gave it. What it already had comes first."""
    tags = facts.get("tags") or {}

    def merged(current: list[str], extra: list[str] | None) -> list[str]:
        return list(dict.fromkeys([*current, *(extra or [])]))

    speakers = session.speakers or [
        Speaker(row["name"], row.get("company") or None, row.get("title") or None)
        for row in facts.get("speakers") or []
        if row.get("name")
    ]
    return replace(
        session,
        topics=merged(session.topics, tags.get("topics")),
        services=merged(session.services, facts.get("serviceIds")),
        roles=merged(session.roles, tags.get("roles")),
        industries=merged(session.industries, tags.get("industries")),
        interests=merged(session.interests, tags.get("interests")),
        speakers=speakers,
    )


def session_detail(session: Session, has_transcript: bool, generated: dict | None = None, thumb: str | None = None) -> dict:
    video = session.video
    return {
        "key": session.key,
        "year": session.year,
        "code": session.code,
        "title": {lang: original_title(session) for lang in LANGS},
        "oneLine": {lang: one_line(session, lang, generated) for lang in LANGS},
        "abstract": {lang: pick(session.abstract, lang) for lang in LANGS},
        "type": session.type,
        "level": session.level,
        "tags": {
            "topics": session.topics,
            "services": session.services,
            "roles": session.roles,
            "industries": session.industries,
            "interests": session.interests,
        },
        "speakers": [asdict(speaker) for speaker in session.speakers],
        "times": [_time(slot) for slot in session.times],
        "video": {
            "id": video.id,
            "url": video.url,
            "durationSec": video.duration_sec,
            "publishedAt": video.published_at,
            "thumb": thumb,
        } if video else None,
        "summary": _summary(generated),
        "detail": (generated or {}).get("detail"),
        "chapters": (generated or {}).get("chapters") or [],
        "whatsNew": [],
        "related": [],
        "download": None,
        "source": {"abstract": session.source_abstract, "transcript": has_transcript},
        "generated": {
            "model": generated["model"], "at": generated["at"], "promptVersion": generated["promptVersion"],
        } if generated else None,
    }


def publish_sessions(
    store: LocalStore,
    normalized: Normalized,
    *,
    vocabulary: dict[str, dict[str, str]] | None = None,
    now: datetime | None = None,
) -> dict[str, int]:
    """Write the two index files, two label files and one detail file per session under public/data/<year>/.

    A label file holds the facets of the index alone, so a session page can name its tags without
    the whole index. Detail files of sessions that are no longer in the list are removed, so the
    folder can be synced to the bucket as it is. An empty list is refused: it would wipe the published year.

    A write-up made from the session's caption (work/detail, work/facts) is merged when both records were
    written from the current caption and its links pass the check; `vocabulary` names the tags it adds.

    Returns the number of sessions and, for the write-ups, how many were merged, how many are not current
    (a record is missing or was written from another caption) and how many were rejected for their links.
    """
    year = normalized.year
    if not normalized.sessions:
        raise ReinventError(f"no sessions to publish for {year}")
    generated_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    caption_index = f"raw/youtube/{year}/captions/_index.json"
    captioned = set(store.read_json(caption_index)) if store.exists(caption_index) else set()

    records = load_abstracts(store, year)
    details = load_records(store, f"work/detail/{year}")
    facts_records = load_records(store, f"work/facts/{year}")

    written: dict[str, dict] = {}
    not_current = rejected = 0
    sessions: list[Session] = []
    for session in normalized.sessions:
        detail, facts = details.get(session.key), facts_records.get(session.key)
        video = session.video
        if detail and facts and video is not None and video.id in captioned and store.exists(caption_key(year, video.id)):
            source = source_hash(session, store.read_bytes(caption_key(year, video.id)))
            if written_from(detail, source) and written_from(facts, source):
                duration = video.duration_sec
                if any(link_problems((detail.get("detail") or {}).get(lang) or "", duration) for lang in LANGS):
                    rejected += 1
                else:
                    written[session.key] = detail
                    session = with_written_tags(session, facts["facts"])
            else:
                not_current += 1
        elif detail:
            not_current += 1
        sessions.append(session)
    names = vocabulary or {}
    labels = {
        dimension: {**names.get(dimension, {}), **normalized.labels.get(dimension, {})}
        for dimension in {*names, *normalized.labels}
    }
    shown = Normalized(year=year, sessions=sessions, labels=labels)

    def generated_for(session: Session) -> dict | None:
        if session.key in written:
            return written[session.key]
        record = records.get(session.key)
        return record if fresh(record, session) else None

    for lang in LANGS:
        facets = build_facets(shown, lang)
        store.write_json(f"public/data/{year}/index.{lang}.json", {
            "year": year,
            "lang": lang,
            "generatedAt": generated_at,
            "facets": facets,
            "sessions": [index_entry(session, lang, generated_for(session)) for session in shown.sessions],
        })
        store.write_json(f"public/data/{year}/labels.{lang}.json", {
            "year": year,
            "lang": lang,
            "generatedAt": generated_at,
            "facets": facets,
        })

    prefix = f"public/data/{year}/sessions"
    current: set[str] = set()
    for session in shown.sessions:
        has_transcript = session.video is not None and session.video.id in captioned
        image = f"public/img/{year}/{session.key}.jpg"
        thumb = f"/img/{year}/{session.key}.jpg" if store.exists(image) else None
        key = f"{prefix}/{session.key}.json"
        store.write_json(key, session_detail(session, has_transcript, generated_for(session), thumb))
        current.add(key)
    for key in store.list(prefix):
        if key not in current:
            store.delete(key)
    return {"sessions": len(shown.sessions), "merged": len(written), "notCurrent": not_current, "rejected": rejected}
