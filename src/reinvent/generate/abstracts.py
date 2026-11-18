from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timezone

from reinvent.generate.batch import GenerateResult, run_batches
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.store import abstract_key, fresh, input_hash, load_abstracts
from reinvent.generate.style import has_hangul, style_problems
from reinvent.normalize.labels import label
from reinvent.normalize.model import Normalized, Session
from reinvent.store import LocalStore

PROMPT_VERSION = "abstract-ko-1"
MIN_ABSTRACT = 40  # shorter abstracts carry nothing to summarize
TOKENS_PER_SESSION = 700  # an answer for one session is about 300 tokens
THINKING_ROOM = 4000  # thinking counts toward max_tokens

SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["key", "oneLine", "text", "points"],
        "properties": {
            "key": {"type": "string"}, "oneLine": {"type": "string"}, "text": {"type": "string"},
            "points": {"type": "array", "items": {"type": "string"}},
        },
    }}},
}

INSTRUCTIONS = """\
re:Invent 세션 안내 사이트에 실을 한국어 소개를 쓴다. 아래 세션마다 세 가지를 만든다.

- oneLine: 한 줄 소개. 25자에서 60자. 무엇을 다루는 세션인지 명사로 끝나는 구로 쓴다. 마침표를 찍지 않는다.
- text: 간단한 요약. 두세 문장. "~합니다"체로 쓴다.
- points: 핵심 내용 세 개. 초록이 짧아 세 개를 채울 수 없으면 두 개. 명사로 끝나는 짧은 구로 쓴다.

지킬 것:
- 초록에 있는 내용만 쓴다. 초록에 없는 수치, 기능, 효과를 더하지 않는다.
- 세션 제목은 옮기지 않고, 제목을 그대로 되풀이하지도 않는다.
- AWS 서비스와 제품 이름, 회사 이름, 사람 이름은 원문 표기 그대로 둔다(예: Amazon Bedrock AgentCore).
- 업계에서 영어로 쓰는 기술 용어(API, LLM, RAG, Kubernetes 등)는 영어로 둔다.
- "혁신적", "강력한", "완벽한" 같은 과장 표현과 광고 문구를 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- "이 세션에서는"으로 문장을 시작하지 않는다. 세션이 다루는 내용을 바로 쓴다.
- 준비물이나 참석 조건 안내는 text의 마지막 문장 하나로만 쓴다.
- 입력과 같은 순서로, 모든 key를 한 번씩 답한다.

세션 목록(JSON):
"""


def build_prompt(batch: list[Session], type_names: dict[str, str]) -> str:
    rows = [{
        "key": session.key,
        "type": label("type", session.type, type_names.get(session.type, session.type), "ko") if session.type else "",
        "title": session.title.get("en") or "",
        "abstract": session.abstract.get("en") or "",
    } for session in batch]
    return INSTRUCTIONS + json.dumps(rows, ensure_ascii=False)


def validate(answer: dict) -> list[str]:
    problems: list[str] = []
    one_line, text, points = answer.get("oneLine", ""), answer.get("text", ""), answer.get("points", [])
    if not has_hangul(one_line):
        problems.append("oneLine has no Korean")
    if one_line.endswith("."):
        problems.append("oneLine ends with a period")
    if not 10 <= len(one_line) <= 80:
        problems.append(f"oneLine length {len(one_line)}")
    if not has_hangul(text) or len(text) < 30:
        problems.append("text is too short")
    if not 2 <= len(points) <= 4:
        problems.append(f"points count {len(points)}")
    for name, value in (("oneLine", one_line), ("text", text), ("points", " ".join(points))):
        problems.extend(f"{name} {problem}" for problem in style_problems(value))
    return problems


def generate_abstracts(
    store: LocalStore,
    normalized: Normalized,
    model: JsonModel,
    *,
    batch_size: int = 20,
    concurrency: int = 4,
    limit: int | None = None,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write a Korean one-liner and short summary for every session whose abstract has none yet."""
    year = normalized.year
    written_at = (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    existing = load_abstracts(store, year)
    type_names = normalized.labels.get("type", {})
    skipped = 0
    todo: list[Session] = []
    for session in normalized.sessions:
        if len(session.abstract.get("en") or "") < MIN_ABSTRACT:
            skipped += 1
        elif not fresh(existing.get(session.key), session, PROMPT_VERSION):
            todo.append(session)
    if limit is not None:
        todo = todo[:limit]

    def call(batch: list[Session]) -> tuple[dict[str, dict], Usage]:
        answer, usage = model.complete(build_prompt(batch, type_names), SCHEMA, TOKENS_PER_SESSION * len(batch) + THINKING_ROOM)
        return {item["key"]: item for item in answer.get("items", []) if "key" in item}, usage

    def save(session: Session, answer: dict) -> None:
        store.write_json(abstract_key(year, session.key), {
            "key": session.key,
            "inputHash": input_hash(session),
            "promptVersion": PROMPT_VERSION,
            "model": model.model,
            "at": written_at,
            "oneLine": {"ko": answer["oneLine"].strip()},
            "summary": {"ko": {"text": answer["text"].strip(), "points": [point.strip() for point in answer["points"]]}},
        })

    result = run_batches(
        todo, key=lambda session: session.key, call=call, validate=lambda session, answer: validate(answer),
        save=save, batch_size=batch_size, concurrency=concurrency, log=log,
    )
    result.skipped = skipped
    return result
