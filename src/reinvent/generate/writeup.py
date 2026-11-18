from __future__ import annotations

import copy
import json
import re

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.session_prompt import SYSTEM, source_block
from reinvent.generate.style import has_hangul, style_problems
from reinvent.normalize.model import Session

WRITE_VERSION = "detail-3"
WRITE_MAX_TOKENS = 32000
VERIFY_MAX_TOKENS = 8000
FIX_MAX_TOKENS = 16000
LANGS = ("ko", "en")
MAX_REMOVED_SHARE = 0.3  # a write-up that loses more than this to verification is not trusted

_TARGET = re.compile(r"\]\(([^)]*)\)")
_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_IMAGE_START = re.compile(r"!\[[^\]]*\]\(")
_REFERENCE = re.compile(r"(?m)^[ \t]{0,3}\[[^\]]+\]:")
_ADDRESS = re.compile(r"<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s>]+>|\w@[\w-]+\.\w")
_FENCE = re.compile(r"(?ms)^(`{3,})[^\n]*\n.*?^\1[ \t]*$")  # a closed block whose fences start a line
_SPAN = re.compile(r"(?<!`)(`+)(?!`)[^\n]+?(?<!`)\1(?!`)")  # an inline span whose backtick runs have equal length
_OPENERS = "(\"'“‘*_"
_CLOSERS = ")\"'”’*_"
_WRAPPERS = (("**", "**"), ("__", "__"), ("*", "*"), ("_", "_"), ("(", ")"), ('"', '"'), ("'", "'"), ("“", "”"), ("‘", "’"))
_SETEXT = re.compile(r"(?m)^.*\S.*\n=+[ \t]*$")
_TIME_TARGET = re.compile(r"^#t=(\d+)$")
_TIME_LINK_LINE = re.compile(r"^\[[0-9:]+\]\(#t=\d+\)$")
_WEB_ADDRESS = re.compile(r"https?://|www\.", re.IGNORECASE)
_EMPTY_BULLET = re.compile(r"(?m)^[ \t]*(?:[-*+]|\d+[.)])[ \t]*$\n?")
_HEADING_LINE = re.compile(r"(?m)^#")
_TIME_TARGETS = re.compile(r"\(#t=(\d+)\)")
_WRITING_FACTS = ("chapters", "claims", "services", "customers", "numbers", "demos", "speakers")

_TEXT = {"type": "string"}
_TEXTS = {"type": "array", "items": _TEXT}
_BOTH = {"type": "object", "additionalProperties": False, "required": ["ko", "en"],
         "properties": {"ko": _TEXT, "en": _TEXT}}
_SUMMARY = {"type": "object", "additionalProperties": False, "required": ["text", "points"],
            "properties": {"text": _TEXT, "points": _TEXTS}}

WRITE_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["oneLine", "summary", "chapters", "detail"],
    "properties": {
        "oneLine": _BOTH,
        "summary": {"type": "object", "additionalProperties": False, "required": ["ko", "en"],
                    "properties": {"ko": _SUMMARY, "en": _SUMMARY}},
        "chapters": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["startSec", "ko", "en"],
            "properties": {"startSec": {"type": "integer"}, "ko": _TEXT, "en": _TEXT}}},
        "detail": _BOTH,
    },
}

_WRITE_TASK = """\
작업 2: 본문 작성. 위 대본과 아래 추출 결과만으로 한국어와 영어 글을 쓴다. 두 언어의 내용은 같아야 한다.

- oneLine: 한 줄 소개. 한국어는 25자에서 60자, 명사로 끝나는 구, 마침표 없음. 영어는 한 문장.
- summary.text: 간단한 요약. 3문장에서 5문장. 한국어는 "~합니다"체.
- summary.points: 핵심 5개 안팎. 짧은 구.
- chapters: 추출 결과의 장을 하나도 빼거나 더하지 않고 그대로 쓰되 제목을 두 언어로 쓴다. startSec는 바꾸지 않는다.
- detail: 상세 정리. 마크다운. AWS 기술 블로그 문체로, 영상을 보지 않은 사람이 발표 내용을 따라갈 수 있게 쓴다.
  - 첫 문단은 이 발표가 무엇을 다루고 누구에게 쓸모 있는지를 두세 문장으로 쓴다. 제목(#)은 쓰지 않는다.
  - 장마다 "## 장 제목" 소제목을 두고, 소제목 바로 아래 줄에 그 장의 시작 시각 링크를 [mm:ss](#t=초) 모양으로 쓴다. 예: [09:45](#t=585). 한 시간이 넘는 시각은 [1:02:05](#t=3725)처럼 쓴다.
  - 장 안에서는 발표자가 설명한 배경, 구조, 동작 방식, 권고, 사례, 수치를 문단으로 풀어 쓴다. 나열이 자연스러운 곳만 목록을 쓴다.
  - 비교가 있으면 표를 쓴다. 코드나 명령은 대본에 나온 것만 쓴다.
  - 시각 링크 말고는 링크를 쓰지 않는다. 웹 주소(URL)와 그림도 쓰지 않는다.
  - 마지막에 "## 정리"(영어는 "## Takeaways")를 두고 발표의 핵심을 3개에서 5개로 간추린다(10분 이하의 발표는 2개에서 3개). 발표자가 실제로 말한 사실과 권고만 쓴다. 발표자가 하지 않은 권고나 행동 지침을 만들지 않는다. 이 소제목에는 시각 링크를 달지 않는다.
  - 발표자의 이름, 직함, 소속은 추출 결과에 있는 것만 쓴다.
  - 분량은 한국어 {ko}자 안팎, 영어 {en}단어 안팎.

한국어 문체:
- "~합니다"체. 결론을 먼저 쓴다. "이 세션에서는", "발표자는 ~라고 말했습니다"를 되풀이하지 않고 내용을 바로 쓴다.
- AWS 서비스와 제품, 회사, 사람 이름은 원문 표기. 업계에서 영어로 쓰는 기술 용어(API, LLM, RAG 등)는 영어.
- "혁신적", "강력한", "완벽한", "획기적" 같은 과장과 광고 문구를 쓰지 않는다.
- 엠대시(—), 화살표(→), 가운데점(·)을 쓰지 않는다. "~에 대해", "~를 통해"를 되풀이하지 않는다.

추출 결과(JSON):
"""

VERIFY_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["unsupported"],
    "properties": {"unsupported": {"type": "array", "items": {
        # The verdict comes after the reason: the model writes down what it found, then decides.
        "type": "object", "additionalProperties": False, "required": ["lang", "field", "sentence", "reason", "verdict"],
        "properties": {"lang": {"type": "string", "enum": ["ko", "en"]},
                       "field": {"type": "string", "enum": ["oneLine", "summary", "detail"]},
                       "sentence": _TEXT, "reason": _TEXT,
                       "verdict": {"type": "string", "enum": ["unsupported", "supported"]}}}}},
}

VERIFY_TASK = """\
작업 3: 검증. 아래 글의 문장을 위 대본, 설명문과 대조한다. 대본과 설명문에서 근거를 찾을 수 없는 문장만 고른다.

- 근거가 없는 수치, 고객 이름, 기능, 효과, 발표자가 하지 않은 권고가 든 문장을 고른다.
- 표현을 바꿔 쓴 것, 여러 문장을 합쳐 요약한 것, 받아쓰기 오류를 바로잡은 표기는 문제 삼지 않는다.
- 목록에 넣은 문장은 글에서 지워진다. 근거가 있는 문장, 조금 다르게 표현했을 뿐인 문장, 판단이 서지 않는 문장은 목록에 넣지 않는다.
- 소제목(## 으로 시작하는 줄)과 시각 링크([mm:ss](#t=초))는 검증하지 않는다.
- sentence에는 글에 있는 문장 하나를 한 글자도 바꾸지 않고 그대로 옮긴다. 여러 줄을 한 항목에 담지 않는다.
- 항목마다 reason에 대본에서 확인한 내용을 먼저 쓰고, 그에 따라 verdict를 정한다. 대본과 설명문에 근거가 없다고 확신하면 "unsupported", 근거가 있거나 판단이 서지 않으면 "supported"다. "unsupported"인 문장만 지워진다.
- 문제가 없으면 빈 목록을 답한다.

검증할 글(JSON):
"""

FIX_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["oneLine", "summaryText", "points", "chapterTitles", "detail"],
    "properties": {"oneLine": _TEXT, "summaryText": _TEXT, "points": _TEXTS, "chapterTitles": _TEXTS, "detail": _TEXT},
}

FIX_TASK = """\
작업 4: 문체 고치기. 아래 한국어 글에서 엠대시(—), 화살표(→), 가운데점(·)을 쓴 곳만 말로 풀어 고친다.

- 그 기호가 없는 문장은 한 글자도 바꾸지 않는다. 내용을 더하거나 빼지 않는다.
- 소제목, 시각 링크, 표, 목록의 구조는 그대로 둔다.
- points와 chapterTitles는 받은 개수와 순서를 그대로 지킨다.

고칠 글(JSON):
"""


def length_targets(duration_sec: int) -> tuple[int, int]:
    """About how long the write-up should be: Korean characters and English words."""
    minutes = max(1, duration_sec // 60)
    return min(9000, max(500, minutes * 90)), min(2500, max(150, minutes * 25))


def write_task(duration_sec: int) -> str:
    korean, english = length_targets(duration_sec)
    return _WRITE_TASK.replace("{ko}", str(korean)).replace("{en}", str(english))


def _prose(markdown: str) -> str:
    """The text without code. Anything that only looks like code stays and is checked."""
    return _SPAN.sub("", _FENCE.sub("", markdown))


def link_problems(markdown: str, duration_sec: int) -> list[str]:
    """What a write-up may not contain: anything that renders as a link but a time link, a top-level heading."""
    problems: list[str] = []
    markdown = _prose(markdown)  # code is shown as it is: nothing in it becomes a link or a heading
    if _IMAGE_START.search(markdown):
        problems.append("has an image")
    plain = _IMAGE.sub("", markdown)
    for target in _TARGET.findall(plain):
        match = _TIME_TARGET.match(target.strip())
        if not match:
            problems.append(f"link to {target.strip()[:40]}")
        elif duration_sec and int(match[1]) > duration_sec:
            problems.append(f"time link past the end ({match[1]}s)")
    if _WEB_ADDRESS.search(_TARGET.sub("", plain)):
        problems.append("mentions a web address")
    if _REFERENCE.search(markdown):
        problems.append("has a reference-style link")
    if _ADDRESS.search(markdown):
        problems.append("has an address")
    if re.search(r"(?m)^# ", markdown) or _SETEXT.search(markdown):
        problems.append("has a top-level heading")
    return problems


def _one_line_unusable(korean_line: str) -> bool:
    return not has_hangul(korean_line) or not 10 <= len(korean_line) <= 80 or korean_line.endswith(".")


def writeup_problems(answer: dict, facts: dict, duration_sec: int) -> list[str]:
    """The reasons a written answer cannot be used."""
    problems: list[str] = []
    one_line, summary, detail = answer.get("oneLine") or {}, answer.get("summary") or {}, answer.get("detail") or {}
    korean_line = (one_line.get("ko") or "").strip()
    if _one_line_unusable(korean_line):
        problems.append("oneLine.ko is unusable")
    if not (one_line.get("en") or "").strip():
        problems.append("oneLine.en is empty")
    for lang in LANGS:
        part = summary.get(lang) or {}
        text = (part.get("text") or "").strip()
        points = [point for point in part.get("points") or [] if str(point).strip()]
        if len(text) < 40 or (lang == "ko" and not has_hangul(text)):
            problems.append(f"summary.{lang}.text is too short")
        if not 3 <= len(points) <= 7:
            problems.append(f"summary.{lang}.points count {len(points)}")
        problems += [f"detail.{lang}: {problem}" for problem in link_problems(detail.get(lang) or "", duration_sec)]
    if not has_hangul(detail.get("ko") or "") or len(detail.get("ko") or "") < 300:
        problems.append("detail.ko is too short")
    if len((detail.get("en") or "").split()) < 80:
        problems.append("detail.en is too short")
    chapters = [chapter for chapter in answer.get("chapters") or [] if isinstance(chapter, dict)]
    given = sorted(chapter.get("startSec") for chapter in chapters if isinstance(chapter.get("startSec"), int))
    titled = all((chapter.get("ko") or "").strip() and (chapter.get("en") or "").strip() for chapter in chapters)
    if given != [chapter["startSec"] for chapter in facts["chapters"]] or not titled:
        problems.append("chapters do not match the extracted ones")
    return problems


def assemble(answer: dict) -> dict:
    """The texts of a session in the shape the work record and the site use."""
    chapters = sorted(answer["chapters"], key=lambda chapter: chapter["startSec"])
    return {
        "oneLine": {lang: answer["oneLine"][lang].strip() for lang in LANGS},
        "summary": {
            lang: {
                "text": answer["summary"][lang]["text"].strip(),
                "points": [point.strip() for point in answer["summary"][lang]["points"] if point.strip()],
            }
            for lang in LANGS
        },
        "chapters": [
            {"startSec": chapter["startSec"], "title": {lang: chapter[lang].strip() for lang in LANGS}}
            for chapter in chapters
        ],
        "detail": {lang: answer["detail"][lang].strip() for lang in LANGS},
    }


def write_up(model: JsonModel, session: Session, transcript: str, facts: dict) -> tuple[dict, Usage]:
    """Call 2: the one-line intro, the short summary and the full write-up in both languages."""
    duration = session.video.duration_sec if session.video else 0
    given = {name: facts[name] for name in _WRITING_FACTS}
    prompt = source_block(session, transcript) + "\n\n" + write_task(duration) + json.dumps(given, ensure_ascii=False)
    answer, usage = model.complete(prompt, WRITE_SCHEMA, WRITE_MAX_TOKENS, system=SYSTEM)
    problems = writeup_problems(answer, facts, duration)
    if problems:
        raise GenerateError("write-up: " + "; ".join(problems[:4]), usage)
    return assemble(answer), usage


def find_unsupported(model: JsonModel, session: Session, transcript: str, texts: dict) -> tuple[list[dict], Usage]:
    """Call 3: the sentences of the texts that the transcript does not support.

    The model sometimes lists a sentence and then finds support for it, so each row carries a verdict
    and only the rows it still calls unsupported are returned.
    """
    check = {name: texts[name] for name in ("oneLine", "summary", "detail")}
    prompt = source_block(session, transcript) + "\n\n" + VERIFY_TASK + json.dumps(check, ensure_ascii=False)
    answer, usage = model.complete(prompt, VERIFY_SCHEMA, VERIFY_MAX_TOKENS, system=SYSTEM)
    rows = [row for row in answer.get("unsupported") or [] if isinstance(row, dict)]
    return [row for row in rows if row.get("verdict") == "unsupported"], usage


def _tidy(text: str) -> str:
    """Close the gaps a removed sentence leaves: an empty list item, a run of blank lines."""
    return re.sub(r"\n{3,}", "\n\n", _EMPTY_BULLET.sub("", text)).strip()


def _cut_all(text: str, sentence: str) -> str | None:
    """The text without every whole occurrence of the sentence, or None when it does not occur."""
    before = r"(?:(?<=^)|(?<=\s)|(?<=[" + re.escape(_OPENERS) + r"]))"
    after = r"(?=$|\s|[" + re.escape(_CLOSERS) + r"])"
    spans = [m.span() for m in re.finditer(before + re.escape(sentence) + after, text)]
    if not spans:
        return None
    for start, end in reversed(spans):
        text = _cut_span(text, start, end)
    return text


def _cut_span(text: str, start: int, end: int) -> str:
    before, after = text[:start], text[end:]
    for opener, closer in _WRAPPERS:  # the marks the sentence sat in go with it
        if before.endswith(opener) and after.startswith(closer):
            before, after = before[: -len(opener)], after[len(closer):]
            break
    if before.endswith(" ") and (not after or after[0] in " \n"):
        before = before[:-1]
    elif after.startswith(" ") and (not before or before.endswith("\n")):
        after = after[1:]
    return before + after


def remove_unsupported(texts: dict, unsupported: list[dict]) -> tuple[dict, list[dict], list[dict]]:
    """Take the reported sentences out of the summaries and the write-ups.

    Returns the cleaned texts, the rows applied and the rows that name a claim but could not be applied.
    Headings, time links and table rows are skipped: they are structure, not claims.
    """
    result = copy.deepcopy(texts)
    removed: list[dict] = []
    unresolved: list[dict] = []
    for row in unsupported:
        lang, field, sentence = row.get("lang"), row.get("field"), str(row.get("sentence") or "").strip()
        if (lang not in LANGS or not sentence or "\n" in sentence or sentence.startswith("#")
                or _TIME_LINK_LINE.match(sentence) or "|" in sentence):
            continue

        def fail(reason: str) -> None:
            unresolved.append({"lang": lang, "field": field, "sentence": sentence, "reason": reason})

        if field == "oneLine":
            fail("the one-line intro cannot be cut")
            continue
        if field not in ("detail", "summary"):
            continue
        points = result["summary"][lang]["points"] if field == "summary" else []
        if field == "summary" and any(point.strip() == sentence for point in points):
            if len(points) <= 2:
                fail("the summary needs its points")
                continue
            result["summary"][lang]["points"] = [point for point in points if point.strip() != sentence]
            removed.append({"lang": lang, "field": field, "sentence": sentence, "reason": str(row.get("reason") or "")})
            continue
        if len(sentence) < 8:
            fail("too short to match safely")
            continue
        if field == "detail":
            cut = _cut_all(result["detail"][lang], sentence)
            if cut is None:
                fail("not found in the text")
                continue
            result["detail"][lang] = _tidy(cut)
        else:
            summary = result["summary"][lang]
            cut = _cut_all(summary["text"], sentence)
            if cut is not None:
                if not _tidy(cut):
                    fail("the summary needs its last sentence")
                    continue
                summary["text"] = _tidy(cut)
            else:
                fail("not found in the text")
                continue
        removed.append({"lang": lang, "field": field, "sentence": sentence, "reason": str(row.get("reason") or "")})
    for lang in LANGS:
        before, after = len(texts["detail"][lang]), len(result["detail"][lang])
        if before and (before - after) / before > MAX_REMOVED_SHARE:
            raise GenerateError(f"verification removed {before - after} of {before} characters of detail.{lang}")
    return result, removed, unresolved


def korean_problems(texts: dict) -> list[str]:
    """Style problems anywhere in the Korean texts of a session."""
    parts = [
        texts["oneLine"]["ko"], texts["summary"]["ko"]["text"], *texts["summary"]["ko"]["points"],
        *(chapter["title"]["ko"] for chapter in texts["chapters"]), texts["detail"]["ko"],
    ]
    return style_problems("\n".join(parts))


def fix_style(model: JsonModel, texts: dict, duration_sec: int) -> tuple[dict, Usage]:
    """Call 4, only when the style check complains: rewrite the marked places of the Korean texts once."""
    korean = {
        "oneLine": texts["oneLine"]["ko"],
        "summaryText": texts["summary"]["ko"]["text"],
        "points": texts["summary"]["ko"]["points"],
        "chapterTitles": [chapter["title"]["ko"] for chapter in texts["chapters"]],
        "detail": texts["detail"]["ko"],
    }
    answer, usage = model.complete(FIX_TASK + json.dumps(korean, ensure_ascii=False), FIX_SCHEMA, FIX_MAX_TOKENS, system=SYSTEM)
    points = [str(point).strip() for point in answer.get("points") or []]
    titles = [str(title).strip() for title in answer.get("chapterTitles") or []]
    detail = str(answer.get("detail") or "").strip()
    if len(points) != len(korean["points"]) or len(titles) != len(korean["chapterTitles"]) or not all(points + titles):
        raise GenerateError("style fix: the fix changed the number of points or chapter titles", usage)
    fixed = copy.deepcopy(texts)
    fixed["oneLine"]["ko"] = str(answer.get("oneLine") or "").strip() or korean["oneLine"]
    fixed["summary"]["ko"] = {"text": str(answer.get("summaryText") or "").strip() or korean["summaryText"], "points": points}
    for chapter, title in zip(fixed["chapters"], titles):
        chapter["title"]["ko"] = title
    fixed["detail"]["ko"] = detail
    problems = korean_problems(fixed) + link_problems(detail, duration_sec)
    if len(detail) < 0.8 * len(korean["detail"]):
        problems.append("the fix shortened the write-up")
    if len(_HEADING_LINE.findall(detail)) != len(_HEADING_LINE.findall(korean["detail"])):
        problems.append("the fix changed the headings")
    if sorted(_TIME_TARGETS.findall(detail)) != sorted(_TIME_TARGETS.findall(korean["detail"])):
        problems.append("the fix changed the time links")
    if _one_line_unusable(fixed["oneLine"]["ko"]):
        problems.append("oneLine.ko is unusable")
    if problems:
        raise GenerateError("style fix: " + "; ".join(problems[:4]), usage)
    return fixed, usage
