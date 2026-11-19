from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Callable
from datetime import datetime, timezone

from reinvent.generate.batch import GenerateResult, run_batches
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.style import has_hangul, style_problems
from reinvent.normalize.whatsnew import CATEGORY_LABELS
from reinvent.store import LocalStore
from reinvent.text import clean_text

PROMPT_VERSION = "whatsnew-ko-1"
BODY_LIMIT = 1500
MAX_TITLE = 140  # some originals list several version numbers and run past 120 characters
TOKENS_PER_ITEM = 500  # an answer for one announcement is about 200 tokens
THINKING_ROOM = 4000  # thinking counts toward max_tokens
WRITE_EVERY = 15  # the work file of a year runs to megabytes: write it every so many saved items and at the end

SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["id", "title", "summary", "category"],
        "properties": {
            "id": {"type": "string"}, "title": {"type": "string"}, "summary": {"type": "string"},
            "category": {"type": "string", "enum": sorted(CATEGORY_LABELS)},
        },
    }}},
}

INSTRUCTIONS = """\
AWS What's New 공지를 한국어로 소개한다. 아래 공지마다 세 가지를 만든다.

- title: 한국어 제목. 원문 제목의 뜻을 그대로 옮긴다. 60자 이내.
- summary: 두 문장 요약. "~합니다"체로 쓴다. 무엇이 새로 나왔거나 바뀌었는지와 그것으로 할 수 있는 일을 쓴다.
- category: 아래 분류 가운데 공지에 가장 맞는 것 하나의 id.

지킬 것:
- 본문에 있는 내용만 쓴다. 본문에 없는 수치, 기능, 효과를 더하지 않는다.
- AWS 서비스와 제품 이름, 인스턴스 유형, 회사 이름은 원문 표기 그대로 둔다.
- 업계에서 영어로 쓰는 기술 용어는 영어로 둔다.
- "혁신적", "강력한", "완벽한" 같은 과장 표현을 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- "오늘"이나 "이제"로 문장을 시작하지 않는다.
- 입력과 같은 순서로, 모든 id를 한 번씩 답한다.

분류:
{categories}

공지 목록(JSON):
"""


def work_key(year: int) -> str:
    return f"work/whatsnew/{year}.json"


def public_id(entry: dict) -> str:
    """The id an announcement has on the site: a file name and part of an address, so lower case.

    The feed's ids are lower case with a few exceptions ("launch-e4he9rY1WJhUQPJNQ2KCHj", 15 in 2025).
    """
    return entry["id"].split("#")[-1].lower()


def body_text(entry: dict) -> str:
    return clean_text(entry.get("bodyHtml"))[:BODY_LIMIT]


def item_hash(entry: dict) -> str:
    source = f"{entry['title']}\n{body_text(entry)}"
    return hashlib.sha256(source.encode("utf-8")).hexdigest()[:16]


def build_prompt(batch: list[dict]) -> str:
    categories = "\n".join(f"- {slug}: {names['ko']}" for slug, names in sorted(CATEGORY_LABELS.items()))
    rows = [{"id": public_id(entry), "title": entry["title"], "body": body_text(entry)} for entry in batch]
    return INSTRUCTIONS.format(categories=categories) + json.dumps(rows, ensure_ascii=False)


def validate(answer: dict) -> list[str]:
    problems: list[str] = []
    title, summary, category = answer.get("title", ""), answer.get("summary", ""), answer.get("category", "")
    if not has_hangul(title):
        problems.append("title has no Korean")
    if not 4 <= len(title) <= MAX_TITLE:
        problems.append(f"title length {len(title)}")
    if not has_hangul(summary) or len(summary) < 30:
        problems.append("summary is too short")
    if category not in CATEGORY_LABELS:
        problems.append(f"unknown category {category}")
    for name, value in (("title", title), ("summary", summary)):
        problems.extend(f"{name} {problem}" for problem in style_problems(value))
    return problems


def load_generated(store: LocalStore, year: int) -> dict[str, dict]:
    key = work_key(year)
    return store.read_json(key)["items"] if store.exists(key) else {}


def generate_whatsnew(
    store: LocalStore,
    raw: dict,
    model: JsonModel,
    *,
    batch_size: int = 15,
    concurrency: int = 4,
    limit: int | None = None,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write a Korean title, a two-sentence summary and a category for every announcement that has none yet."""
    year = raw["year"]
    written_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    items = load_generated(store, year)
    todo = [
        entry for entry in raw["items"]
        if items.get(public_id(entry), {}).get("inputHash") != item_hash(entry)
        or items[public_id(entry)].get("promptVersion") != PROMPT_VERSION
    ]
    if limit is not None:
        todo = todo[:limit]
    lock = threading.Lock()
    unsaved = 0  # items saved in memory since the work file was last written

    def call(batch: list[dict]) -> tuple[dict[str, dict], Usage]:
        answer, usage = model.complete(build_prompt(batch), SCHEMA, TOKENS_PER_ITEM * len(batch) + THINKING_ROOM)
        return {item["id"]: item for item in answer.get("items", []) if "id" in item}, usage

    def flush() -> None:  # call with the lock held
        nonlocal unsaved
        store.write_json(work_key(year), {"items": items})
        unsaved = 0

    def save(entry: dict, answer: dict) -> None:
        nonlocal unsaved
        with lock:
            items[public_id(entry)] = {
                "inputHash": item_hash(entry),
                "promptVersion": PROMPT_VERSION,
                "model": model.model,
                "at": written_at,
                "title": answer["title"].strip(),
                "summary": answer["summary"].strip(),
                "category": answer["category"],
            }
            unsaved += 1
            if unsaved >= WRITE_EVERY:
                flush()

    try:
        return run_batches(
            todo, key=public_id, call=call, validate=lambda entry, answer: validate(answer),
            save=save, batch_size=batch_size, concurrency=concurrency, log=log,
        )
    finally:
        # Also after an error: the items already answered must not be paid for again.
        with lock:
            if unsaved:
                flush()
