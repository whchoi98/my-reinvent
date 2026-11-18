from __future__ import annotations

import re

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.session_prompt import SYSTEM, source_block
from reinvent.normalize.model import Session

FACTS_VERSION = "facts-3"
FACTS_MAX_TOKENS = 12000
MAX_CHAPTERS = 20
TAG_LIMITS = {"topics": 3, "interests": 4, "roles": 4, "industries": 2}
_DIMENSIONS = {"topics": "topic", "interests": "interest", "roles": "role", "industries": "industry"}

# label dimension -> slug -> English name, the shape of Normalized.labels
Vocabulary = dict[str, dict[str, str]]


def _rows(required: dict[str, dict]) -> dict:
    return {
        "type": "array",
        "items": {"type": "object", "additionalProperties": False, "required": list(required), "properties": required},
    }


_TEXT = {"type": "string"}
_SECOND = {"type": "integer"}
_TEXTS = {"type": "array", "items": _TEXT}


def facts_schema(vocabulary: Vocabulary) -> dict:
    def tag(dimension: str) -> dict:
        ids = sorted(vocabulary.get(dimension, {}))
        return {"type": "array", "items": {"type": "string", "enum": ids} if ids else {"type": "string"}}

    properties = {
        "chapters": _rows({"startSec": _SECOND, "title": _TEXT, "points": _TEXTS}),
        "claims": _rows({"text": _TEXT, "atSec": _SECOND}),
        "services": _rows({"name": _TEXT, "features": _TEXTS}),
        "customers": _rows({"name": _TEXT, "what": _TEXT, "atSec": _SECOND}),
        "numbers": _rows({"value": _TEXT, "context": _TEXT, "atSec": _SECOND}),
        "demos": _rows({"what": _TEXT, "atSec": _SECOND}),
        "speakers": _rows({"name": _TEXT, "title": _TEXT, "company": _TEXT}),
        "tags": {
            "type": "object", "additionalProperties": False, "required": list(_DIMENSIONS),
            "properties": {name: tag(dimension) for name, dimension in _DIMENSIONS.items()},
        },
    }
    return {"type": "object", "additionalProperties": False, "required": list(properties), "properties": properties}


_TASK = """\
작업 1: 사실 추출. 위 대본에서 아래 항목을 영어로 뽑는다.

- chapters: 발표의 흐름에 따른 장 구분. 장 수는 발표 길이에 맞춘다(10분 이하 2~4개, 30분 이하 3~6개, 그보다 길면 5~12개, 2시간 안팎이면 16개까지). 각 장의 시작 시각(startSec), 짧은 제목, 그 장의 핵심 내용 2개에서 5개(points). 첫 장은 발표가 시작하는 시각이다.
- claims: 발표자가 내세운 핵심 주장과 권고. 최대 12개. 각 주장이 나온 시각(atSec).
- services: 언급된 AWS 서비스의 공식 이름과, 그 서비스에서 다룬 기능. 이름이 아래 서비스 목록에 있으면 그 표기를 그대로 쓴다.
- customers: 사례로 나온 고객이나 회사 이름, 무엇을 했는지, 나온 시각.
- numbers: 대본에 나온 수치와 그 뜻, 나온 시각. 대본에 없는 수치는 넣지 않는다.
- demos: 시연이나 코드 설명이 있으면 무엇을 보였는지와 시각. 없으면 빈 목록.
- speakers: 대본이나 설명문에서 확인되는 발표자의 이름, 직함, 회사. 확인되지 않는 칸은 빈 문자열.
- tags: 이 세션에 맞는 주제(topics, 1~3개), 관심 분야(interests, 0~4개), 이 세션이 도움이 될 역할(roles, 1~4개), 산업(industries, 특정 산업을 다룰 때만 0~2개). 발표의 중심 내용에 분명히 맞는 것만 고른다. 개수를 채우려고 넣지 않는다. 주제는 가장 중심인 것부터 쓴다.
"""


def facts_task(vocabulary: Vocabulary) -> str:
    names = sorted(vocabulary.get("service", {}).values())
    return _TASK + "\n서비스 목록: " + "; ".join(names) + "\n"


def _clean_rows(rows, fields: tuple[str, ...]) -> list[dict]:
    """Rows as plain dicts with trimmed text; a row without its first field is dropped."""
    cleaned = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        item = {name: row[name].strip() if isinstance(row.get(name), str) else row.get(name) for name in fields}
        if item[fields[0]]:
            cleaned.append(item)
    return cleaned


def clean_facts(answer: dict, vocabulary: Vocabulary, duration_sec: int) -> tuple[dict, list[str]]:
    """The facts with tags limited to the vocabulary, and the reasons the answer cannot be used."""
    problems: list[str] = []
    chapters: list[dict] = []
    seen: set[int] = set()
    rows = [row for row in answer.get("chapters") or [] if isinstance(row, dict)]
    for chapter in sorted(rows, key=lambda row: row.get("startSec") if isinstance(row.get("startSec"), int) else 0):
        start, title = chapter.get("startSec"), str(chapter.get("title") or "").strip()
        outside = not isinstance(start, int) or start < 0 or (duration_sec and start >= duration_sec)
        if outside or not title or start in seen:
            continue
        seen.add(start)
        points = [str(point).strip() for point in chapter.get("points") or [] if str(point).strip()]
        chapters.append({"startSec": start, "title": title, "points": points})
    if not chapters:
        problems.append("no usable chapter")
    if len(chapters) > MAX_CHAPTERS:
        problems.append(f"{len(chapters)} chapters")

    given = answer.get("tags") or {}
    tags = {}
    for name, dimension in _DIMENSIONS.items():
        allowed = vocabulary.get(dimension, {})
        kept = list(dict.fromkeys(value for value in given.get(name) or [] if value in allowed))
        tags[name] = kept[: TAG_LIMITS[name]]

    services = [
        {"name": row["name"], "features": [str(feature).strip() for feature in row["features"] or [] if str(feature).strip()]}
        for row in _clean_rows(answer.get("services"), ("name", "features"))
    ]
    by_name = {english.casefold(): slug for slug, english in vocabulary.get("service", {}).items()}
    service_ids = list(dict.fromkeys(
        by_name[row["name"].casefold()] for row in services if row["name"].casefold() in by_name
    ))

    facts = {
        "chapters": chapters,
        "claims": _clean_rows(answer.get("claims"), ("text", "atSec"))[:12],
        "services": services,
        "serviceIds": service_ids,
        "customers": _clean_rows(answer.get("customers"), ("name", "what", "atSec")),
        "numbers": _clean_rows(answer.get("numbers"), ("value", "context", "atSec")),
        "demos": _clean_rows(answer.get("demos"), ("what", "atSec")),
        "speakers": _clean_rows(answer.get("speakers"), ("name", "title", "company")),
        "tags": tags,
    }
    return facts, problems


def named_in(source: str, speakers: list[dict]) -> list[dict]:
    """Speakers whose name the source spells out; a title or company it does not spell out is blanked.

    A text counts only as whole words: the title "SA" is not found inside "usage".
    """
    haystack = " ".join(source.casefold().split())

    def said(text: str) -> bool:
        needle = " ".join(str(text or "").casefold().split())
        return bool(needle) and re.search(r"(?<!\w)" + re.escape(needle) + r"(?!\w)", haystack) is not None

    return [
        {"name": row["name"], "title": row["title"] if said(row["title"]) else "",
         "company": row["company"] if said(row["company"]) else ""}
        for row in speakers
        if said(row["name"])
    ]


def extract_facts(
    model: JsonModel, session: Session, transcript: str, vocabulary: Vocabulary
) -> tuple[dict, Usage]:
    """Call 1: what the talk says, with times, and the tags that fit it."""
    prompt = source_block(session, transcript) + "\n\n" + facts_task(vocabulary)
    answer, usage = model.complete(prompt, facts_schema(vocabulary), FACTS_MAX_TOKENS, system=SYSTEM)
    duration = session.video.duration_sec if session.video else 0
    facts, problems = clean_facts(answer, vocabulary, duration)
    facts["speakers"] = named_in((session.abstract.get("en") or "") + " " + transcript, facts["speakers"])
    if problems:
        raise GenerateError("facts: " + "; ".join(problems), usage)
    return facts, usage
