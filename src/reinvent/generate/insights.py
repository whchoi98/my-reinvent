from __future__ import annotations

import hashlib
import re
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

from reinvent.errors import GenerateError
from reinvent.generate.batch import GenerateResult
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.sessions import _attempt
from reinvent.generate.style import has_hangul
from reinvent.normalize.whatsnew import PUBLIC_ID
from reinvent.generate.whatsnew import public_id
from reinvent.store import LocalStore
from reinvent.text import clean_text

INSIGHT_VERSION = "insight-2"  # insight-1 records were written before the prompt gained its line about 리전
SOURCE_LIMIT = 6000
MAX_TOKENS = 6000  # an answer is about 1,500 tokens in two languages; thinking counts toward this
RETRY_REASON_LIMIT = 400
FAILED_REASON_LIMIT = 200

_TEXT = {"type": "string"}
_PARAGRAPHS = {"type": "array", "items": _TEXT}
_INSIGHT = {
    "type": "object", "additionalProperties": False,
    "required": ["headline", "benefit", "lead", "features", "regions", "pricing", "oneLine", "takeaway"],
    "properties": {
        "headline": _TEXT, "benefit": _TEXT, "lead": _PARAGRAPHS,
        "features": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["title", "points"],
            "properties": {"title": _TEXT, "points": {"type": "array", "items": _TEXT}},
        }},
        "regions": _TEXT, "pricing": _TEXT, "oneLine": _TEXT, "takeaway": _PARAGRAPHS,
    },
}
# The array sizes are not in the schema (structured output does not accept minItems/maxItems);
# insight_problems counts them.
SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["ko", "en"],
    "properties": {"ko": _INSIGHT, "en": _INSIGHT},
}

PROMPT = """\
AWS What's New 공지 하나를 읽고, 바쁜 엔지니어가 1분 안에 핵심을 파악할 수 있는 정리를 한국어(ko)와 영어(en)로 만든다. 두 언어는 같은 내용, 같은 구성이다.

항목:
- headline: 무엇이 나왔거나 바뀌었는지. 명사구로 끝낸다. 예: "AWS Transit Gateway, Gateway Load Balancer Native Integration 출시". 70자 이내(영어는 110자 이내).
- benefit: 그래서 무엇이 좋아지는지를 한 구절로. 예: "보안 Inspection Architecture 간소화". 30자 이내(영어는 60자 이내).
- lead: 문단 1~2개. 첫 문단은 무엇이 나왔는지 한 문장, 둘째 문단은 그것으로 달라지는 점을 1~2문장으로 쓴다.
- features: 주요 특징 묶음. 묶음마다 title(짧은 명사구)과 points(2~4개)를 둔다. 묶음 수는 공지의 분량에 맞춘다. 리전 확장이나 버전 추가 같은 짧은 공지는 1개, 일반 공지는 2개, 큰 출시는 3개까지. points는 한 줄 명사구로 쓴다("~ 지원", "~ 자동 생성", "~ 불필요").
- regions: 지원 리전. 본문에 적힌 대로 한 줄로 쓴다. 본문에 없으면 한국어는 "발표에 명시되지 않음", 영어는 "Not stated in the announcement".
- pricing: 가격 정보 한 줄. 본문에 요금 설명이 없으면 그렇게 쓰고("별도 요금은 발표에 명시되지 않음"), 확인할 곳이 본문에 있으면 덧붙인다.
- oneLine: 이 공지를 한 문장으로 줄인 말. 누가 한 말처럼 꾸미지 않는다.
- takeaway: 문단 1~2개. 이번 변경의 핵심이 무엇인지와 어떤 환경이나 팀에 의미가 있는지를 쓴다. lead를 되풀이하지 않는다.

지킬 것:
- 본문과 제목에 있는 내용만 쓴다. 본문에 없는 수치, 기능, 리전, 요금, 효과를 더하지 않는다.
- AWS 서비스와 기능 이름, 인스턴스 유형, 회사 이름은 원문 표기 그대로 둔다. 업계에서 영어로 쓰는 기술 용어는 한국어 정리에서도 영어로 둔다(Endpoint, Route Table, Workload 등).
- 한국어 문장은 "~합니다"체로 쓴다. points와 headline, benefit은 명사구다.
- 과장 표현("혁신적", "강력한", "획기적", "완벽한")과 느낌표, 이모지를 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다.
- 문장을 "오늘"이나 "이제"로 시작하지 않는다.
- 한국어 정리에서 AWS Region을 가리키는 말은 "리전"으로 쓴다. 리전의 이름은 원문 표기 그대로 둔다(예: "Asia Pacific (Thailand) 리전").
- 날짜와 링크는 넣지 않는다(화면이 따로 보여 준다).

공지 제목: {title}

공지 본문:
{body}"""

RETRY = """
앞선 답은 다음 이유로 쓸 수 없었다: {problems}
같은 문제가 없도록 처음부터 다시 쓴다."""


def insight_key(year: int, public: str) -> str:
    return f"work/insights/{year}/{public}.json"


def rejected_key(year: int, public: str) -> str:
    """The last rejected answer of an announcement, or the reason it failed when there was no answer."""
    return f"work/rejected/insights/{year}/{public}.json"


def source_text(entry: dict) -> str:
    return clean_text(entry.get("bodyHtml"))[:SOURCE_LIMIT]


def insight_hash(entry: dict) -> str:
    source = f"{entry['title']}\n{source_text(entry)}"
    return hashlib.sha256(source.encode("utf-8")).hexdigest()[:16]


def current(record: dict | None, entry: dict) -> dict | None:
    """The two-language insight of a record when it was written from this announcement and prompt, else None."""
    if (
        isinstance(record, dict)
        and record.get("inputHash") == insight_hash(entry)
        and record.get("promptVersion") == INSIGHT_VERSION
        and isinstance(record.get("ko"), dict) and isinstance(record.get("en"), dict)
    ):
        return {"ko": record["ko"], "en": record["en"]}
    return None


def read_record(store: LocalStore, key: str) -> dict | None:
    """A work record, or None when it is missing or cannot be read (it is then written again)."""
    try:
        record = store.read_json(key) if store.exists(key) else None
    except (ValueError, OSError):
        return None
    return record if isinstance(record, dict) else None


def load_insights(store: LocalStore, year: int) -> dict[str, dict]:
    """Public id -> work record, for every readable record of a year."""
    found: dict[str, dict] = {}
    prefix = f"work/insights/{year}/"
    for key in store.list(prefix):
        name = key[len(prefix):]
        if "/" in name or not name.endswith(".json"):
            continue
        record = read_record(store, key)
        if record is not None:
            found[name[: -len(".json")]] = record
    return found


# --- checks -------------------------------------------------------------------------------------

_NUMBER = re.compile(r"\d[\d,.]*\d")
_MARKS = ("!", "—", "→", "->", "·", "ㆍ", "•", "∙")
# A link, not the word: "HTTP routing", "HTTPS listeners" and "HTTPRoute" are what announcements are about.
_ADDRESS = re.compile(r"https?://|www\.", re.IGNORECASE)
LENGTHS = {  # field: (shortest, longest) per language
    # Product names stay in English in the Korean text, so its headline can be as long as the English one.
    "headline": {"ko": (4, 140), "en": (4, 140)},
    "benefit": {"ko": (2, 50), "en": (2, 90)},
}
POINT_LENGTH = (2, 140)
PRICING_LENGTH = (2, 400)
# An announcement may name thirty Regions (about 700 characters). A tighter limit makes the model
# count them instead, and a count is a number the announcement does not state.
REGIONS_LENGTH = (2, 900)
ONE_LINE_LENGTH = (10, 300)
PARAGRAPH_LENGTH = (10, 600)  # lead, takeaway
TITLE_LENGTH = (2, 100)


def _emoji(char: str) -> bool:
    code = ord(char)
    return 0x1F000 <= code <= 0x1FAFF or 0x2600 <= code <= 0x27BF or code in (0xFE0F, 0x20E3)


# Korean counts in units of ten thousand: "two billion" is written "20억", so such a number has no match in the source.
# 억 and 조 after a number are always such a unit. 만 is also the particle "only" ("17만 지원합니다" is "only 17"), so it
# counts as a unit only before the end of the text, a punctuation mark or a counter.
_MAN_FOLLOWERS = ("개", "명", "건", "원", "달러", "회", "번", "배", "대", "행", "곳", "장", "초", "분", "시간", "일",
                  "토큰", "요청", "이상", "이하", "이내")
_KOREAN_UNIT = re.compile(r"\d[\d,.]*\s?(?:[억조]|만(?=\s*(?:$|[^\w\s]|" + "|".join(_MAN_FOLLOWERS) + ")))")


def _numbers(text: str, lang: str = "en") -> set[str]:
    if lang == "ko":
        text = _KOREAN_UNIT.sub(" ", text)
    return {found.replace(",", "") for found in _NUMBER.findall(text)}


# What an announcement writes in words and Korean writes in digits: "eleven Regions" is "리전 11곳",
# "until October" is "10월까지", "the next decade" is "향후 10년". Only values of two digits matter here.
_TEENS = ("ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen")
_TENS = ("twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_ONES = ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine")
_NAMED = {"october": 10, "november": 11, "december": 12, "decade": 10}
_SPELLED = re.compile(
    r"\b(?:(" + "|".join(_TENS) + r")(?:[- ](" + "|".join(_ONES) + r"))?|(" + "|".join(_TEENS + tuple(_NAMED)) + r"))\b",
    re.IGNORECASE,
)


def _spelled(text: str) -> set[str]:
    found: set[str] = set()
    for tens, ones, single in _SPELLED.findall(text):
        if tens:
            found.add(str((_TENS.index(tens.lower()) + 2) * 10 + (_ONES.index(ones.lower()) + 1 if ones else 0)))
        elif single.lower() in _NAMED:
            found.add(str(_NAMED[single.lower()]))
        else:
            found.add(str(_TEENS.index(single.lower()) + 10))
    return found


def _source_numbers(source: str) -> set[str]:
    """The numbers an answer may use: the source's own, the whole part of its decimals ("17.4" allows
    "17", the major version), and the ones it spells out."""
    numbers = _numbers(source)
    return numbers | {number.split(".")[0] for number in numbers if "." in number} | _spelled(source)


def _text_problems(path: str, lang: str, value: object, bounds: tuple[int, int], known: set[str], hangul: bool) -> list[str]:
    if not isinstance(value, str):
        return [f"{path}: not a string"]
    problems: list[str] = []
    low, high = bounds
    if not low <= len(value) <= high:
        problems.append(f"{path}: length {len(value)} outside {low}-{high}")
    if lang == "ko" and hangul and not has_hangul(value):
        problems.append(f"{path}: no Korean")
    if lang == "en" and has_hangul(value):
        problems.append(f"{path}: has Korean")
    for mark in _MARKS:
        if mark in value:
            problems.append(f"{path}: uses {mark}")
    if _ADDRESS.search(value):
        problems.append(f"{path}: has a web address")
    if any(_emoji(char) for char in value):
        problems.append(f"{path}: has an emoji")
    for number in sorted(_numbers(value, lang) - known):
        problems.append(f"{path}: number {number} is not in the source")
    return problems


def _list_problems(path: str, value: object, low: int, high: int) -> list[str]:
    if not isinstance(value, list):
        return [f"{path}: not a list"]
    if not low <= len(value) <= high:
        return [f"{path}: {len(value)} items"]
    return []


def _language_problems(lang: str, insight: object, known: set[str]) -> list[str]:
    if not isinstance(insight, dict):
        return [f"{lang}: not an object"]
    problems: list[str] = []

    def text(field: str, value: object, bounds: tuple[int, int], hangul: bool = False) -> None:
        problems.extend(_text_problems(f"{lang}.{field}", lang, value, bounds, known, hangul))

    for field in ("headline", "benefit"):
        text(field, insight.get(field), LENGTHS[field][lang])
    text("regions", insight.get("regions"), REGIONS_LENGTH)
    text("pricing", insight.get("pricing"), PRICING_LENGTH)
    text("oneLine", insight.get("oneLine"), ONE_LINE_LENGTH, hangul=True)
    for field in ("lead", "takeaway"):
        value = insight.get(field)
        counted = _list_problems(f"{lang}.{field}", value, 1, 2)
        problems.extend(counted)
        if isinstance(value, list):
            for index, paragraph in enumerate(value):
                text(f"{field}[{index}]", paragraph, PARAGRAPH_LENGTH, hangul=True)
    features = insight.get("features")
    problems.extend(_list_problems(f"{lang}.features", features, 1, 3))
    if isinstance(features, list):
        for index, group in enumerate(features):
            if not isinstance(group, dict):
                problems.append(f"{lang}.features[{index}]: not an object")
                continue
            text(f"features[{index}].title", group.get("title"), TITLE_LENGTH)
            points = group.get("points")
            problems.extend(_list_problems(f"{lang}.features[{index}].points", points, 2, 5))  # the prompt asks for 2 to 4
            if isinstance(points, list):
                for number, point in enumerate(points):
                    text(f"features[{index}].points[{number}]", point, POINT_LENGTH)
    return problems


def insight_problems(answer: object, source: str) -> list[str]:
    """Why an answer cannot be used, as "<lang>.<field>: <reason>" lines. Empty when it can.

    `source` is the announcement text the answer must stay within: its numbers of two or more digits
    have to appear there (commas and a trailing period do not matter; see `_source_numbers`).
    """
    if not isinstance(answer, dict):
        return ["answer: not an object"]
    known = _source_numbers(source)
    problems: list[str] = []
    for lang in ("ko", "en"):
        problems.extend(_language_problems(lang, answer.get(lang), known))
    ko, en = answer.get("ko"), answer.get("en")
    if isinstance(ko, dict) and isinstance(en, dict):
        ko_groups, en_groups = ko.get("features"), en.get("features")
        if isinstance(ko_groups, list) and isinstance(en_groups, list) and len(ko_groups) != len(en_groups):
            problems.append(f"features: ko has {len(ko_groups)} groups and en has {len(en_groups)}, they must be the same")
    return problems


# --- generation ---------------------------------------------------------------------------------


def build_prompt(entry: dict, why: str | None) -> str:
    prompt = PROMPT.format(title=entry["title"], body=source_text(entry))
    if why:
        prompt += RETRY.format(problems=why[:RETRY_REASON_LIMIT])
    return prompt


def write_insight(
    store: LocalStore, year: int, entry: dict, model: JsonModel, clock: Callable[[], str],
    usage: Usage, retried: list[str],
) -> None:
    public = public_id(entry)
    source = f"{entry['title']}\n{source_text(entry)}"
    kept: list[bool] = []

    def step(why: str | None) -> tuple[dict, Usage]:
        answer, spent = model.complete(build_prompt(entry, why), SCHEMA, MAX_TOKENS)
        problems = insight_problems(answer, source)
        if problems:
            raise GenerateError("; ".join(problems), usage=spent, answer=answer)
        return answer, spent

    def keep(rejected: dict) -> None:
        store.write_json(rejected_key(year, public), rejected)
        kept.append(True)

    try:
        answer = _attempt(step, usage, retried, keep=keep)
    except GenerateError as error:
        if not kept:  # the file also puts the announcement at the back of the next queue
            store.write_json(rejected_key(year, public), {"failed": str(error)[:FAILED_REASON_LIMIT]})
        raise
    store.write_json(insight_key(year, public), {
        "inputHash": insight_hash(entry), "promptVersion": INSIGHT_VERSION,
        "model": model.model, "at": clock(), "ko": answer["ko"], "en": answer["en"],
    })
    # A first try that was rejected is of no use once the second one is stored.
    store.delete(rejected_key(year, public))


def generate_insights(
    store: LocalStore,
    raw: dict,
    model: JsonModel,
    *,
    keys: list[str] | None = None,
    limit: int | None = None,
    concurrency: int = 6,
    stop_after_failures: int = 10,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write a Korean and an English insight for every announcement that has no current one.

    One model call per announcement, a second one when the answer breaks a rule. A run stops starting
    announcements after `stop_after_failures` failures in a row; the ones already running finish, and
    the result is marked `stopped` when announcements were left unstarted. A failure leaves a file under
    work/rejected/insights/<year>/ (the rejected answer, or the reason when there was none), and the
    announcements that have one are queued after the others.
    """
    year = raw["year"]
    # An id that cannot be a file name is never published (see normalize.whatsnew), so it is not paid for either.
    by_id: dict[str, dict] = {}
    for entry in raw["items"]:
        if PUBLIC_ID.fullmatch(public_id(entry)):
            by_id.setdefault(public_id(entry), entry)  # the first one, as in the published files
    unusable = len(raw["items"]) - len(by_id)
    if unusable:
        log(f"left out {unusable} announcement(s) with an unusable id")
    result = GenerateResult()
    if keys is None:
        chosen = list(by_id.values())
    else:
        chosen = []
        for key in dict.fromkeys(keys):
            if key in by_id:
                chosen.append(by_id[key])
            else:
                result.failed.append(key)
                log(f"{key}: failed: no such announcement")
    todo: list[dict] = []
    failed_before: list[dict] = []
    for entry in chosen:
        fresh = current(read_record(store, insight_key(year, public_id(entry))), entry)
        if fresh is not None:
            result.skipped += 1
        elif store.exists(rejected_key(year, public_id(entry))):
            failed_before.append(entry)
        else:
            todo.append(entry)
    # The ones that failed before go last, so a few that always fail cannot hold back the new ones.
    todo += failed_before
    if limit is not None:
        todo = todo[:limit]

    def clock() -> str:
        return (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")

    lock = threading.Lock()
    state = {"in_a_row": 0, "stopped": False}

    def work(entry: dict) -> tuple[str, str | None, Usage, list[str], bool]:
        public = public_id(entry)
        usage = Usage()
        retried: list[str] = []
        with lock:
            if state["stopped"]:
                return public, None, usage, retried, False
        try:
            write_insight(store, year, entry, model, clock, usage, retried)
            failure = None
        except GenerateError as error:
            failure = str(error)
        with lock:
            state["in_a_row"] = 0 if failure is None else state["in_a_row"] + 1
            if state["in_a_row"] >= stop_after_failures:
                state["stopped"] = True
        return public, failure, usage, retried, True

    with ThreadPoolExecutor(max_workers=max(1, concurrency)) as pool:
        futures = [pool.submit(work, entry) for entry in todo]
        done, announced = 0, False
        try:
            for future in as_completed(futures):
                public, failure, usage, retried, started = future.result()
                if not started:
                    result.stopped = True  # announcements were left unstarted, so the run is not complete
                    continue
                done += 1
                result.usage.add(usage)
                if failure is None:
                    result.written += 1
                    again = f"; retried after: {'; '.join(retried)}" if retried else ""
                    log(f"{done}/{len(todo)} {public}: written ({usage.input_tokens} in, {usage.output_tokens} out{again})")
                    continue
                result.failed.append(public)
                log(f"{done}/{len(todo)} {public}: failed: {failure}")
                if state["stopped"] and not announced:
                    announced = True
                    log(f"stopping: {stop_after_failures} announcements in a row failed; "
                        "the ones not started yet are left untouched")
        except BaseException:
            log("stopping: waiting for the announcements already running; the queued ones are cancelled")
            with lock:
                state["stopped"] = True
            pool.shutdown(wait=True, cancel_futures=True)  # queued announcements must not start and make paid calls
            log(
                f"so far: written {result.written}, failed {len(result.failed)}, "
                f"tokens in {result.usage.input_tokens}, out {result.usage.output_tokens}"
            )
            raise
    return result
