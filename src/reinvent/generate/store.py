from __future__ import annotations

import hashlib

from reinvent.normalize.model import Session
from reinvent.store import LocalStore


def abstract_key(year: int, key: str) -> str:
    return f"work/abstract/{year}/{key}.json"


def input_hash(session: Session) -> str:
    """Identifies the title and abstract a generated text was written from."""
    source = f"{session.title.get('en') or ''}\n{session.abstract.get('en') or ''}"
    return hashlib.sha256(source.encode("utf-8")).hexdigest()[:16]


def load_abstracts(store: LocalStore, year: int) -> dict[str, dict]:
    """Generated abstract summaries of one year, by session key."""
    found: dict[str, dict] = {}
    for key in store.list(f"work/abstract/{year}"):
        record = store.read_json(key)
        found[record["key"]] = record
    return found


def fresh(record: dict | None, session: Session, prompt_version: str | None = None) -> bool:
    """True when the record was written from the session's current title and abstract."""
    if not record or record.get("inputHash") != input_hash(session):
        return False
    return prompt_version is None or record.get("promptVersion") == prompt_version


def facts_key(year: int, key: str) -> str:
    return f"work/facts/{year}/{key}.json"


def detail_key(year: int, key: str) -> str:
    return f"work/detail/{year}/{key}.json"


def load_records(store: LocalStore, folder: str) -> dict[str, dict]:
    """The records of one work folder, by session key."""
    found: dict[str, dict] = {}
    for key in store.list(folder):
        record = store.read_json(key)
        found[record["key"]] = record
    return found


def written_from(record: dict | None, source: str, prompt_version: str | None = None) -> bool:
    """True when the record was written from this source (see transcript.source_hash)."""
    if not record or record.get("inputHash") != source:
        return False
    return prompt_version is None or record.get("promptVersion") == prompt_version
