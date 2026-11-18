import copy
import json

import pytest

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import Usage
from reinvent.generate.session_prompt import SYSTEM
from reinvent.generate.writeup import (
    assemble, find_unsupported, fix_style, korean_problems, length_targets, link_problems,
    remove_unsupported, write_up, writeup_problems,
)
from reinvent.normalize.model import Session, Video

KO_DETAIL = (
    "Graviton으로 옮길 때 무엇을 먼저 봐야 하는지 다룹니다. 비용을 줄이려는 팀에 쓸모가 있습니다.\n\n"
    "## 소개\n[00:00](#t=0)\n\n"
    "Arm 기반 프로세서를 고른 까닭을 설명합니다. 가격 대비 성능이 40% 좋아졌다고 합니다. 근거 없는 문장입니다.\n\n"
    "## 성능\n[10:00](#t=600)\n\n"
    "- 벤치마크 결과를 보여 줍니다.\n- 지어낸 항목입니다.\n\n"
    "## 정리\n\n- 작은 워크로드부터 옮깁니다.\n- 측정한 뒤 넓힙니다.\n- 컴파일 옵션을 확인합니다.\n" + "덧붙이는 설명입니다. " * 12
)
EN_DETAIL = (
    "This talk covers what to check first when moving to Graviton.\n\n## Intro\n[00:00](#t=0)\n\n"
    "The speakers explain why they chose Arm. " + "More detail follows here. " * 20
    + "\n\n## Performance\n[10:00](#t=600)\n\nBenchmarks are shown. An invented sentence.\n\n## Takeaways\n\n- Start small.\n"
)
FACTS = {
    "chapters": [{"startSec": 0, "title": "Intro", "points": ["Why Arm"]},
                 {"startSec": 600, "title": "Performance", "points": ["Benchmarks"]}],
    "claims": [], "services": [], "serviceIds": ["amazon-ec2"], "customers": [], "numbers": [], "demos": [],
    "speakers": [], "tags": {"topics": ["compute"], "interests": [], "roles": [], "industries": []},
}


def session():
    return Session(
        key="2025-CMP307", year=2025, code="CMP307", title={"en": "Graviton deep dive", "ko": None},
        abstract={"en": "How Graviton works.", "ko": None}, source_abstract="youtube-description",
        video=Video("vidCMP30700", "https://www.youtube.com/watch?v=vidCMP30700", 2649, "2025-12-07"),
    )


def answer(**changes):
    base = {
        "oneLine": {"ko": "Graviton으로 옮길 때 먼저 확인할 것", "en": "What to check first when moving to Graviton."},
        "summary": {
            "ko": {"text": "Graviton으로 옮기는 순서를 설명합니다. 작은 워크로드부터 옮기고 측정한 뒤 넓히라고 권합니다. 지어낸 요약 문장입니다.",
                   "points": ["작은 워크로드부터 이전", "측정 뒤 확대", "컴파일 옵션 확인"]},
            "en": {"text": "The talk explains the order of a Graviton migration and recommends starting small before widening.",
                   "points": ["Start with small workloads", "Measure, then widen", "Check compiler flags"]},
        },
        "chapters": [{"startSec": 600, "ko": "성능", "en": "Performance"}, {"startSec": 0, "ko": "소개", "en": "Intro"}],
        "detail": {"ko": KO_DETAIL, "en": EN_DETAIL},
    }
    base.update(changes)
    return base


class FakeModel:
    model = "fake-sonnet"

    def __init__(self, reply):
        self.reply = reply
        self.calls = []

    def complete(self, prompt, schema, max_tokens, system=None):
        self.calls.append({"prompt": prompt, "schema": schema, "system": system})
        return copy.deepcopy(self.reply), Usage(2000, 900)


def test_length_targets_follow_the_duration():
    assert length_targets(48 * 60) == (4320, 1200)
    assert length_targets(6 * 60) == (540, 150)
    assert length_targets(128 * 60) == (9000, 2500)


def test_a_good_answer_has_no_problems():
    assert writeup_problems(answer(), FACTS, 2649) == []


@pytest.mark.parametrize("markdown, problem", [
    ("See [the docs](https://example.com/x).", "link to https://example.com/x"),
    ("![chart](/img/x.png)", "has an image"),
    ("![x](#t=5)", "has an image"),
    ("[a [b]](/evil)", "link to /evil"),
    ("Visit HTTPS://x.y or WWW.x.y", "mentions a web address"),
    ("[ref]: /somewhere", "has a reference-style link"),
    ("See <mailto:a@b.c> now.", "has an address"),
    ("write to ana@example.com", "has an address"),
    ("Title\n=====\n\nText.", "has a top-level heading"),
    ("[50:00](#t=3000)", "time link past the end (3000s)"),
    ("# Title\n\nText.", "has a top-level heading"),
    ("Visit www.example.com for more.", "mentions a web address"),
])
def test_link_problems(markdown, problem):
    assert link_problems(markdown, 2649) == [problem]


def test_time_links_inside_the_video_are_fine():
    assert link_problems("## Intro\n[00:00](#t=0)\n\n[44:00](#t=2640)", 2649) == []


def test_writeup_problems_name_what_is_wrong():
    bad = answer(
        oneLine={"ko": "Only English here.", "en": ""},
        chapters=[{"startSec": 0, "ko": "소개", "en": "Intro"}],
        detail={"ko": "짧습니다.", "en": "Too short."},
    )
    problems = writeup_problems(bad, FACTS, 2649)
    assert "oneLine.ko is unusable" in problems and "oneLine.en is empty" in problems
    assert "detail.ko is too short" in problems and "detail.en is too short" in problems
    assert "chapters do not match the extracted ones" in problems


def test_assemble_orders_chapters_and_trims_text():
    texts = assemble(answer())
    assert texts["chapters"] == [
        {"startSec": 0, "title": {"ko": "소개", "en": "Intro"}},
        {"startSec": 600, "title": {"ko": "성능", "en": "Performance"}},
    ]
    assert texts["detail"]["ko"] == KO_DETAIL.strip()
    assert texts["summary"]["en"]["points"][0] == "Start with small workloads"


def test_write_up_sends_the_facts_without_tags_and_returns_the_texts():
    model = FakeModel(answer())
    texts, usage = write_up(model, session(), "[00:00] Hello.", FACTS)
    prompt = model.calls[0]["prompt"]
    assert prompt.startswith("<session>") and model.calls[0]["system"] == SYSTEM
    assert "한국어 3960자 안팎" in prompt and "영어 1100단어 안팎" in prompt
    sent = json.loads(prompt[prompt.rindex('{"chapters"'):])
    assert "tags" not in sent and "serviceIds" not in sent
    assert texts["oneLine"]["ko"].startswith("Graviton") and usage.output_tokens == 900


def test_write_up_fails_with_the_tokens_it_spent():
    with pytest.raises(GenerateError, match="detail.ko is too short") as raised:
        write_up(FakeModel(answer(detail={"ko": "짧습니다.", "en": EN_DETAIL})), session(), "[00:00] Hello.", FACTS)
    assert raised.value.usage.input_tokens == 2000


def test_find_unsupported_sends_the_texts_and_returns_the_rows():
    row = {"lang": "ko", "field": "detail", "sentence": "근거 없는 문장입니다.", "reason": "not in the transcript", "verdict": "unsupported"}
    undecided = {"lang": "ko", "field": "detail", "sentence": "Arm 기반 프로세서를 고른 까닭을 설명합니다.", "reason": "no verdict given"}
    spared = {"lang": "ko", "field": "detail", "sentence": "벤치마크 결과를 보여 줍니다.", "reason": "it is in the transcript", "verdict": "supported"}
    model = FakeModel({"unsupported": [row, "broken", spared, undecided]})
    rows, _ = find_unsupported(model, session(), "[00:00] Hello.", assemble(answer()))
    assert rows == [row]
    assert '"oneLine"' in model.calls[0]["prompt"] and '"chapters"' not in model.calls[0]["prompt"].split("검증할 글(JSON):")[1]


def test_remove_unsupported_takes_sentences_out_and_leaves_the_structure():
    texts = assemble(answer())
    reported = [
        {"lang": "ko", "field": "detail", "sentence": "근거 없는 문장입니다.", "reason": "r1"},
        {"lang": "ko", "field": "detail", "sentence": "지어낸 항목입니다.", "reason": "r2"},
        {"lang": "en", "field": "detail", "sentence": "An invented sentence.", "reason": "r3"},
        {"lang": "ko", "field": "summary", "sentence": "지어낸 요약 문장입니다.", "reason": "r4"},
        {"lang": "ko", "field": "detail", "sentence": "## 성능", "reason": "a heading"},
        {"lang": "ko", "field": "detail", "sentence": "[10:00](#t=600)", "reason": "a time link"},
        {"lang": "ko", "field": "detail", "sentence": "## 성능\n[10:00](#t=600)", "reason": "two lines"},
        {"lang": "ko", "field": "oneLine", "sentence": "Graviton으로 옮길 때 먼저 확인할 것", "reason": "intro"},
        {"lang": "ko", "field": "detail", "sentence": "글에 없는 문장입니다.", "reason": "not found"},
    ]
    cleaned, removed, unresolved = remove_unsupported(texts, reported)
    assert [row["reason"] for row in removed] == ["r1", "r2", "r3", "r4"]
    assert [(row["field"], row["reason"]) for row in unresolved] == [
        ("oneLine", "the one-line intro cannot be cut"), ("detail", "not found in the text")]
    ko = cleaned["detail"]["ko"]
    assert "40% 좋아졌다고 합니다.\n\n## 성능\n[10:00](#t=600)\n\n- 벤치마크 결과를 보여 줍니다.\n\n## 정리" in ko
    assert "Benchmarks are shown.\n\n## Takeaways" in cleaned["detail"]["en"]
    assert cleaned["summary"]["ko"]["text"].endswith("넓히라고 권합니다.")
    assert cleaned["oneLine"] == texts["oneLine"]
    assert texts["detail"]["ko"] == KO_DETAIL.strip()  # the input is not changed


def test_a_summary_keeps_its_last_sentence():
    texts = assemble(answer())
    texts["summary"]["en"]["text"] = "Only sentence."
    cleaned, removed, unresolved = remove_unsupported(
        texts, [{"lang": "en", "field": "summary", "sentence": "Only sentence.", "reason": "r"}])
    assert cleaned["summary"]["en"]["text"] == "Only sentence." and removed == []
    assert [row["reason"] for row in unresolved] == ["the summary needs its last sentence"]


def test_removing_too_much_fails_the_session():
    texts = assemble(answer())
    texts["detail"]["en"] = "First claim that is long enough. Second claim."
    with pytest.raises(GenerateError, match="verification removed"):
        remove_unsupported(texts, [{"lang": "en", "field": "detail", "sentence": "First claim that is long enough.", "reason": "r"}])


def test_code_is_not_checked_for_links_or_headings():
    fenced = "```bash\n# install deps\ncurl https://example.com/x\nssh user@host\nlet v = vec![1];\n```"
    assert link_problems(fenced, 2649) == []
    assert link_problems("# install deps\ncurl https://example.com/x", 2649) != []
    assert link_problems("Open `https://example.com` now.", 2649) == []
    assert link_problems("```\n# never closed\n", 2649) == ["has a top-level heading"]


def test_code_that_only_looks_like_code_is_still_checked():
    assert link_problems("`[l](http://e)``", 2649) == ["link to http://e"]
    assert link_problems("x ```a\n\n[l](http://e)\n\nb``` y", 2649) == ["link to http://e"]
    assert link_problems("```bash\n# install deps\ncurl https://example.com/x\n```", 2649) == []
    assert link_problems("A ``a ` b https://example.com`` span.", 2649) == []


def test_removing_a_sentence_leaves_code_and_call_syntax_alone():
    texts = assemble(answer())
    code = "호출은 main() 입니다. 값은 s = \"\" 이고 x = '' 입니다.\n\n```python\nprint()\n```"
    texts["detail"]["ko"] = KO_DETAIL.strip() + "\n\n" + code
    cleaned, removed, _ = remove_unsupported(texts, [row("근거 없는 문장입니다.")])
    assert len(removed) == 1
    for kept in ("main()", 's = ""', "x = ''", "print()"):
        assert kept in cleaned["detail"]["ko"]


def test_prose_with_brackets_and_at_signs_is_fine():
    assert link_problems("Use vec![1] in Rust. Lambda@Edge runs at the edge. Run ssh user@host.", 2649) == []
    assert link_problems("write to ana@example.com", 2649) == ["has an address"]


@pytest.mark.parametrize("text", [
    '앞 문장입니다. (지울 문장입니다.) 뒤 문장입니다.',
    '앞 문장입니다. "지울 문장입니다." 뒤 문장입니다.',
    '앞 문장입니다. **지울 문장입니다.** 뒤 문장입니다.',
])
def test_a_flagged_sentence_inside_marks_is_cut_with_its_marks(text):
    texts = assemble(answer())
    texts["detail"]["ko"] = KO_DETAIL.strip() + "\n\n" + text
    cleaned, removed, unresolved = remove_unsupported(texts, [row("지울 문장입니다.")])
    assert cleaned["detail"]["ko"].endswith("앞 문장입니다. 뒤 문장입니다.") and len(removed) == 1 and unresolved == []


def test_a_five_character_point_is_dropped_when_three_exist():
    texts = assemble(answer())
    texts["summary"]["ko"]["points"] = ["첫째 점입니다", "짧은 점이다", "셋째 점입니다"]
    cleaned, removed, unresolved = remove_unsupported(texts, [row("짧은 점이다", field="summary")])
    assert cleaned["summary"]["ko"]["points"] == ["첫째 점입니다", "셋째 점입니다"] and unresolved == []
    texts["summary"]["ko"]["points"] = ["짧은 점", "셋째 점입니다"]
    _, _, unresolved = remove_unsupported(texts, [row("짧은 점", field="summary")])
    assert [item["reason"] for item in unresolved] == ["the summary needs its points"]


def row(sentence, field="detail", lang="ko", reason="r"):
    return {"lang": lang, "field": field, "sentence": sentence, "reason": reason}


def test_the_tail_of_a_longer_sentence_is_not_cut():
    texts = assemble(answer())
    texts["detail"]["ko"] = texts["detail"]["ko"].replace("근거 없는 문장입니다.", "전체비용이 줄어듭니다. 다른 말입니다.")
    cleaned, removed, unresolved = remove_unsupported(texts, [row("비용이 줄어듭니다.")])
    assert cleaned == texts and removed == []
    assert [item["reason"] for item in unresolved] == ["not found in the text"]


def test_a_sentence_that_appears_twice_is_cut_twice():
    texts = assemble(answer())
    texts["detail"]["en"] = EN_DETAIL.strip().replace("Benchmarks are shown.", "Costs fall by half. Benchmarks are shown. Costs fall by half.")
    cleaned, removed, unresolved = remove_unsupported(texts, [row("Costs fall by half.", lang="en")])
    assert "Costs fall" not in cleaned["detail"]["en"] and len(removed) == 1 and unresolved == []


def test_a_short_sentence_is_unresolved():
    texts = assemble(answer())
    cleaned, removed, unresolved = remove_unsupported(texts, [row("Start.", lang="en")])
    assert cleaned == texts and removed == []
    assert [item["reason"] for item in unresolved] == ["too short to match safely"]


def test_a_table_row_is_skipped_and_the_table_stays():
    texts = assemble(answer())
    table = "| 항목 | 값 |\n| --- | --- |\n| 비용 | 40% 절감 |"
    texts["detail"]["ko"] += "\n\n" + table
    cleaned, removed, unresolved = remove_unsupported(texts, [row("| 비용 | 40% 절감 |")])
    assert cleaned == texts and removed == [] and unresolved == []


def test_a_point_is_dropped_when_three_exist_and_kept_when_two_exist():
    texts = assemble(answer())
    cleaned, removed, unresolved = remove_unsupported(texts, [row("컴파일 옵션 확인", field="summary")])
    assert cleaned["summary"]["ko"]["points"] == ["작은 워크로드부터 이전", "측정 뒤 확대"]
    assert len(removed) == 1 and unresolved == []
    texts["summary"]["ko"]["points"] = ["작은 워크로드부터 이전", "컴파일 옵션 확인"]
    cleaned, removed, unresolved = remove_unsupported(texts, [row("컴파일 옵션 확인", field="summary")])
    assert cleaned == texts and removed == []
    assert [item["reason"] for item in unresolved] == ["the summary needs its points"]


def test_an_emptied_ordered_list_item_disappears():
    texts = assemble(answer())
    texts["detail"]["en"] = EN_DETAIL.strip() + "\n1. First step is clear.\n2. An invented step.\n3. Third step is clear.\n"
    cleaned, removed, _ = remove_unsupported(texts, [row("An invented step.", lang="en")])
    assert "1. First step is clear.\n3. Third step is clear." in cleaned["detail"]["en"] and len(removed) == 1


def test_korean_problems_look_at_every_korean_text():
    texts = assemble(answer())
    assert korean_problems(texts) == []
    texts["chapters"][0]["title"]["ko"] = "소개 → 배경"
    texts["summary"]["ko"]["points"][0] = "이전 · 측정"
    assert korean_problems(texts) == ["uses →", "uses ·"]


def fixed_reply(texts, **changes):
    reply = {
        "oneLine": texts["oneLine"]["ko"], "summaryText": texts["summary"]["ko"]["text"],
        "points": list(texts["summary"]["ko"]["points"]),
        "chapterTitles": [chapter["title"]["ko"] for chapter in texts["chapters"]],
        "detail": texts["detail"]["ko"],
    }
    reply.update(changes)
    return reply


def test_fix_style_replaces_the_korean_texts_only():
    texts = assemble(answer())
    texts["chapters"][0]["title"]["ko"] = "소개 → 배경"
    model = FakeModel(fixed_reply(texts, chapterTitles=["소개와 배경", "성능"]))
    fixed, usage = fix_style(model, texts, 2649)
    assert fixed["chapters"][0]["title"] == {"ko": "소개와 배경", "en": "Intro"}
    assert fixed["detail"]["en"] == texts["detail"]["en"] and usage.input_tokens == 2000
    assert "<transcript>" not in model.calls[0]["prompt"]


@pytest.mark.parametrize("changes, message", [
    ({"points": ["하나"]}, "changed the number"),
    ({"chapterTitles": ["소개 → 배경", "성능"]}, "uses →"),
    ({"detail": "짧게 줄였습니다."}, "shortened"),
    ({"detail": KO_DETAIL + "\n\n[문서](https://example.com)"}, "link to"),
])
def test_fix_style_rejects_a_fix_that_breaks_the_text(changes, message):
    texts = assemble(answer())
    with pytest.raises(GenerateError, match=message) as raised:
        fix_style(FakeModel(fixed_reply(texts, **changes)), texts, 2649)
    assert raised.value.usage.output_tokens == 900


@pytest.mark.parametrize("make, message", [
    (lambda ko: ko.replace("## 성능", "성능"), "changed the headings"),
    (lambda ko: ko.replace("(#t=600)", "(#t=601)"), "changed the time links"),
])
def test_fix_style_keeps_headings_and_time_links(make, message):
    texts = assemble(answer())
    with pytest.raises(GenerateError, match=message):
        fix_style(FakeModel(fixed_reply(texts, detail=make(texts["detail"]["ko"]))), texts, 2649)


def test_fix_style_keeps_a_usable_one_line_intro():
    texts = assemble(answer())
    with pytest.raises(GenerateError, match="oneLine.ko is unusable"):
        fix_style(FakeModel(fixed_reply(texts, oneLine="Now only English.")), texts, 2649)
