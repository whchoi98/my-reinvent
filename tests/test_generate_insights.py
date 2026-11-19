import copy
from datetime import datetime, timezone

import pytest

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import Usage
from reinvent.generate.insights import (
    INSIGHT_VERSION, current, generate_insights, insight_hash, insight_key, insight_problems,
    load_insights, source_text,
)
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 9, 0, tzinfo=timezone.utc)

BODY = (
    "<p>AWS Transit Gateway now supports Gateway Load Balancer endpoints. "
    "You can attach up to 1,000 appliances to m7g.large instances in 30 Regions.</p>"
)

KO = {
    "headline": "AWS Transit Gateway, Gateway Load Balancer 연동 지원",
    "benefit": "보안 장비 연결 간소화",
    "lead": [
        "AWS Transit Gateway가 Gateway Load Balancer Endpoint를 지원합니다.",
        "보안 장비를 Transit Gateway에 직접 연결할 수 있습니다.",
    ],
    "features": [
        {"title": "Endpoint 연결", "points": ["Endpoint 직접 연결 지원", "Route Table 자동 구성"]},
        {"title": "규모", "points": ["1000개 장비 연결 지원", "30개 리전 지원"]},
    ],
    "regions": "30개 리전에서 사용할 수 있습니다.",
    "pricing": "별도 요금은 발표에 명시되지 않음",
    "oneLine": "Transit Gateway에서 Gateway Load Balancer Endpoint를 쓸 수 있습니다.",
    "takeaway": ["중앙 집중형 보안 검사 구조를 쓰는 팀에 의미가 있습니다."],
}
EN = {
    "headline": "AWS Transit Gateway now supports Gateway Load Balancer endpoints",
    "benefit": "Simpler security appliance attachment",
    "lead": [
        "AWS Transit Gateway supports Gateway Load Balancer endpoints.",
        "Security appliances attach to Transit Gateway directly.",
    ],
    "features": [
        {"title": "Endpoint attachment", "points": ["Direct endpoint attachment", "Automatic route table setup"]},
        {"title": "Scale", "points": ["Up to 1000 appliances", "Available in 30 Regions"]},
    ],
    "regions": "Available in 30 Regions.",
    "pricing": "No separate pricing is stated in the announcement.",
    "oneLine": "Transit Gateway can use Gateway Load Balancer endpoints.",
    "takeaway": ["Relevant for teams that centralize traffic inspection."],
}
GOOD = {"ko": KO, "en": EN}


def entry(suffix, body=BODY, title=None):
    return {
        "id": f"whats-new-v2#{suffix}", "date": "2026-11-17", "postedAt": "2026-11-17T18:00:00Z",
        "title": title or f"Introducing {suffix}", "url": f"https://aws.amazon.com/about-aws/whats-new/2026/11/{suffix}/",
        "bodyHtml": body, "products": ["aws-transit-gateway"], "categories": ["networking"],
    }


def raw(*entries):
    return {"year": 2026, "from": "2026-10-01", "to": "2026-12-31", "fetchedAt": "x", "items": list(entries)}


def changed(path, value):
    """GOOD with one place replaced; path is a tuple of keys and indexes."""
    answer = copy.deepcopy(GOOD)
    target = answer
    for step in path[:-1]:
        target = target[step]
    target[path[-1]] = value
    return answer


SOURCE = source_text(entry("a"))


def problems(answer):
    return insight_problems(answer, SOURCE)


def test_a_good_answer_has_no_problems():
    assert problems(GOOD) == []


@pytest.mark.parametrize("path, value, expected", [
    (("ko", "lead"), [], "ko.lead: 0 items"),
    (("ko", "lead"), ["가나다라마바사아자차 하나.", "가나다라마바사아자차 둘.", "가나다라마바사아자차 셋."], "ko.lead: 3 items"),
    (("en", "takeaway"), [], "en.takeaway: 0 items"),
    (("en", "takeaway"), ["Ten chars ok."] * 3, "en.takeaway: 3 items"),
    (("ko", "features"), [], "ko.features: 0 items"),
    (("en", "features"), [EN["features"][0]] * 4, "en.features: 4 items"),
    (("ko", "features", 1, "points"), ["하나만 있습니다"], "ko.features[1].points: 1 items"),
    (("ko", "features", 1, "points"), ["가나", "다라", "마바", "사아", "자차", "카타"], "ko.features[1].points: 6 items"),
])
def test_the_number_of_entries_is_checked(path, value, expected):
    answer = changed(path, value)
    assert expected in problems(answer)


def test_both_languages_need_the_same_number_of_groups():
    answer = copy.deepcopy(GOOD)
    answer["en"]["features"] = answer["en"]["features"][:1]
    assert any("features" in problem and "same" in problem for problem in problems(answer))


def test_korean_text_needs_hangul_and_english_text_must_have_none():
    assert "ko.lead[0]: no Korean" in problems(changed(("ko", "lead", 0), "Transit Gateway supports endpoints."))
    assert "ko.takeaway[0]: no Korean" in problems(changed(("ko", "takeaway", 0), "Transit Gateway now manages the endpoints."))
    # A headline or a benefit may consist of product names alone.
    assert problems(changed(("ko", "headline"), "Amazon EC2 M8g")) == []
    assert problems(changed(("ko", "benefit"), "AWS Lambda")) == []
    assert "en.oneLine: has Korean" in problems(changed(("en", "oneLine"), "Transit Gateway 지원 Endpoint"))
    assert "en.features[0].title: has Korean" in problems(changed(("en", "features", 0, "title"), "엔드포인트 연결"))


@pytest.mark.parametrize("mark", ["!", "🎉", "1️⃣", "—", "→", "·", "http://example.com", "☀", "✅", "ㆍ", "•", "∙", "->"])
def test_marks_that_are_not_allowed(mark):
    for lang, field in (("ko", "oneLine"), ("en", "pricing")):
        text = {"ko": "Transit Gateway에서 Endpoint를 쓸 수 있습니다 ", "en": "No separate pricing is stated "}[lang] + mark
        assert any(problem.startswith(f"{lang}.{field}:") for problem in problems(changed((lang, field), text)))


@pytest.mark.parametrize("lang, text", [
    ("ko", "HTTP 및 gRPC 라우팅 지원"),
    ("ko", "HTTPRoute 리소스로 구성"),
    ("en", "HTTPS listeners and HTTP APIs supported"),
    ("en", "Works with the httpd agent"),
])
def test_a_protocol_name_is_not_a_link(lang, text):
    assert problems(changed((lang, "features", 0, "points", 1), text)) == []


@pytest.mark.parametrize("text", ["See https://aws.amazon.com/ec2/ for details", "Listed at HTTP://Example.com", "Read www.example.com first"])
def test_a_web_address_is_refused(text):
    assert "en.pricing: has a web address" in problems(changed(("en", "pricing"), text))


def test_marks_are_found_inside_nested_text():
    assert problems(changed(("en", "features", 0, "points", 1), "Automatic setup!"))
    assert problems(changed(("ko", "takeaway", 0), "의미가 있는 변경입니다 → 확인하세요."))


def test_numbers_must_come_from_the_source():
    assert any("number 80 is not in the source" in p for p in problems(changed(("en", "oneLine"), "Up to 80% fewer steps in setup")))
    assert any("number 80 is not in the source" in p for p in problems(changed(("ko", "oneLine"), "설정 단계가 80% 줄어듭니다 정말로")))


def test_numbers_that_are_fine():
    # "1000" for "1,000"; the title counts as source; single digits and names with digits are not checked
    assert problems(changed(("en", "oneLine"), "Attach 1000 appliances to m7g.large in 3 steps")) == []
    title_source = source_text(entry("a")) + " Introducing 2026 Edition"
    assert insight_problems(changed(("en", "oneLine"), "The 2026 edition adds support"), title_source) == []
    assert any("number 2026" in p for p in problems(changed(("en", "oneLine"), "The 2026 edition adds support")))


def test_the_whole_part_of_a_decimal_in_the_source_counts():
    source = SOURCE + " Supports minor versions 17.4, 16.8 and 13.20."
    assert insight_problems(changed(("ko", "oneLine"), "PostgreSQL 13부터 17까지의 버전에 해당합니다"), source) == []
    assert insight_problems(changed(("en", "oneLine"), "For major versions 13 through 17 of the engine"), source) == []
    assert any("number 18" in p for p in insight_problems(changed(("en", "oneLine"), "For major versions 13 through 18"), source))


def test_a_number_the_source_spells_out_counts():
    source = SOURCE + " Now in eleven additional Regions, thirty in total, and twenty-five zones."
    assert insight_problems(changed(("ko", "oneLine"), "추가 리전 11곳을 더해 모두 30곳에서 쓸 수 있습니다"), source) == []
    assert insight_problems(changed(("en", "oneLine"), "Available in 25 zones after this change"), source) == []
    # "twenty-five" is 25, not 20 and 5
    assert any("number 20" in p for p in insight_problems(changed(("en", "oneLine"), "Available in 20 zones after this change"), source))
    assert any("number 40" in p for p in insight_problems(changed(("en", "oneLine"), "Available in 40 zones after this change"), source))


def test_a_month_or_a_decade_the_source_names_counts():
    source = SOURCE + " Supported until October 2032. Algorithms will be phased out over the next decade."
    assert insight_problems(changed(("ko", "oneLine"), "2032년 10월까지 지원되고 향후 10년 안에 폐지됩니다"), source) == []
    assert any("number 12" in p for p in insight_problems(changed(("ko", "oneLine"), "2032년 12월까지 지원됩니다 정말로"), source))
    # Without the month in the source the number is still refused.
    assert any("number 10" in p for p in problems(changed(("ko", "oneLine"), "올해 10월까지 지원됩니다 정말로")))


def test_a_trailing_period_and_commas_are_ignored_when_comparing():
    source = SOURCE + " It supports 2,500. Another 1,500.5 limit."
    answer = changed(("en", "oneLine"), "Supports 2500. And 1500.5 items")
    assert insight_problems(answer, source) == []


@pytest.mark.parametrize("path, short, long", [
    (("ko", "headline"), "가나다", "가" * 141),
    (("en", "headline"), "Abc", "A" * 141),
    (("ko", "benefit"), "가", "가" * 51),
    (("en", "benefit"), "A", "A" * 91),
    (("ko", "features", 0, "points", 0), "가", "가" * 141),
    (("en", "features", 0, "points", 0), "A", "A" * 141),
    (("ko", "regions"), "가", "가" * 901),
    (("en", "regions"), "A", "A" * 901),
    (("en", "pricing"), "A", "A" * 401),
    (("ko", "oneLine"), "가나다라마바사아자", "가" * 301),
    (("en", "lead", 0), "Too short", "A" * 601),
    (("ko", "takeaway", 0), "가나다라마바사아자", "가" * 601),
])
def test_lengths(path, short, long):
    assert problems(changed(path, short)), "too short"
    assert problems(changed(path, long)), "too long"


def test_length_limits_are_inclusive():
    # Product names stay in English, so a Korean headline can be as long as the English one.
    assert problems(changed(("ko", "headline"), "가" * 140)) == []
    assert problems(changed(("en", "headline"), "A" * 140)) == []
    # A line that lists thirty Regions by name (about 700 characters) is longer than a pricing line ever is.
    assert problems(changed(("ko", "regions"), "가" * 900)) == []
    assert problems(changed(("en", "pricing"), "A" * 400)) == []
    assert problems(changed(("ko", "benefit"), "가나")) == []


@pytest.mark.parametrize("answer", [None, [], {}, {"ko": KO}, {"ko": KO, "en": "x"}, {"ko": KO, "en": {**EN, "lead": "text"}}])
def test_a_malformed_answer_is_reported_not_raised(answer):
    assert problems(answer)


def test_source_text_is_the_first_6000_characters_of_the_cleaned_body():
    long = entry("a", body="<p>" + "word " * 3000 + "</p>")
    assert len(source_text(long)) == 6000
    assert source_text(entry("a")).startswith("AWS Transit Gateway now supports")


def test_the_hash_follows_the_title_and_the_body():
    base = insight_hash(entry("a"))
    assert len(base) == 16 and base == insight_hash(entry("a"))
    assert insight_hash(entry("a", body="<p>Other</p>")) != base
    assert insight_hash(entry("a", title="Another title")) != base


def test_keys_and_currency():
    assert insight_key(2026, "a") == "work/insights/2026/a.json"
    record = {"inputHash": insight_hash(entry("a")), "promptVersion": INSIGHT_VERSION, **GOOD}
    assert current(record, entry("a")) == GOOD
    assert current(None, entry("a")) is None
    assert current({**record, "promptVersion": "insight-0"}, entry("a")) is None
    assert current(record, entry("a", body="<p>Other</p>")) is None


def test_records_of_the_pilot_prompt_are_not_current():
    # The pilot records were written before the prompt gained its line about 리전.
    assert INSIGHT_VERSION == "insight-2"
    pilot = {"inputHash": insight_hash(entry("a")), "promptVersion": "insight-1", **GOOD}
    assert current(pilot, entry("a")) is None


class Scripted:
    model = "fake-sonnet"

    def __init__(self, *answers, usage=Usage(100, 50)):
        self.answers = list(answers)
        self.usage = usage
        self.prompts = []

    def complete(self, prompt, schema, max_tokens, system=None):
        self.prompts.append(prompt)
        answer = self.answers.pop(0) if self.answers else GOOD
        if isinstance(answer, Exception):
            raise answer
        return answer, self.usage


def run(store, items, model, **options):
    logs = []
    result = generate_insights(store, raw(*items), model, now=NOW, log=logs.append, **options)
    return result, logs


def test_writes_one_record_per_announcement(tmp_path):
    store, model = LocalStore(tmp_path), Scripted()
    result, logs = run(store, [entry("a"), entry("b")], model)
    assert (result.written, result.skipped, result.failed) == (2, 0, [])
    assert (result.usage.input_tokens, result.usage.output_tokens) == (200, 100)
    record = store.read_json("work/insights/2026/a.json")
    assert record["inputHash"] == insight_hash(entry("a"))
    assert (record["promptVersion"], record["model"], record["at"]) == (INSIGHT_VERSION, "fake-sonnet", "2026-11-18T09:00:00+00:00")
    assert (record["ko"], record["en"]) == (KO, EN)
    assert store.exists("work/insights/2026/b.json")
    assert len(logs) == 2 and all("written (100 in, 50 out)" in log for log in logs)
    assert "Introducing a" in model.prompts[0] and "AWS Transit Gateway now supports" in model.prompts[0]
    assert "{title}" not in model.prompts[0]


def test_a_second_run_calls_nothing(tmp_path):
    store = LocalStore(tmp_path)
    run(store, [entry("a"), entry("b")], Scripted())
    model = Scripted()
    result, _ = run(store, [entry("a"), entry("b")], model)
    assert (result.written, result.skipped) == (0, 2)
    assert model.prompts == []


def test_a_changed_body_or_prompt_version_is_written_again(tmp_path):
    store = LocalStore(tmp_path)
    run(store, [entry("a"), entry("b")], Scripted())
    record = store.read_json("work/insights/2026/b.json")
    store.write_json("work/insights/2026/b.json", {**record, "promptVersion": "insight-0"})
    model = Scripted()
    result, _ = run(store, [entry("a", body="<p>AWS Transit Gateway now supports Gateway Load Balancer endpoints. Attach 1,000 appliances in 30 Regions.</p>"), entry("b")], model)
    assert (result.written, result.skipped) == (2, 0)
    assert len(model.prompts) == 2


def test_a_bad_first_answer_is_retried_with_the_reason(tmp_path):
    store = LocalStore(tmp_path)
    bad = changed(("en", "oneLine"), "Up to 80% fewer steps in setup")
    model = Scripted(bad)
    result, _ = run(store, [entry("a")], model)
    assert (result.written, result.failed) == (1, [])
    assert len(model.prompts) == 2
    assert "앞선 답은 다음 이유로 쓸 수 없었다: " in model.prompts[1]
    assert "en.oneLine: number 80 is not in the source" in model.prompts[1]
    assert model.prompts[1].endswith("같은 문제가 없도록 처음부터 다시 쓴다.")
    assert "앞선 답은" not in model.prompts[0]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (200, 100)
    assert not store.exists("work/rejected/insights/2026/a.json")


def test_two_bad_answers_fail_and_the_last_one_is_kept(tmp_path):
    store = LocalStore(tmp_path)
    first, last = changed(("en", "oneLine"), "Up to 80% fewer steps"), changed(("en", "oneLine"), "Up to 90% fewer steps")
    result, logs = run(store, [entry("a")], Scripted(first, last))
    assert (result.written, result.failed) == (0, ["a"])
    assert not store.exists("work/insights/2026/a.json")
    assert store.read_json("work/rejected/insights/2026/a.json") == last
    assert (result.usage.input_tokens, result.usage.output_tokens) == (200, 100)
    assert "a: failed: " in logs[0] and "number 90" in logs[0]


def test_a_refusal_counts_as_a_failure_and_the_next_one_goes_on(tmp_path):
    store = LocalStore(tmp_path)
    model = Scripted(GenerateError("refused"), GenerateError("refused"))
    result, _ = run(store, [entry("a"), entry("b")], model, concurrency=1)
    assert (result.written, result.failed) == (1, ["a"])
    assert store.exists("work/insights/2026/b.json")


def test_an_unreadable_record_is_written_again(tmp_path):
    store = LocalStore(tmp_path)
    store.write_bytes("work/insights/2026/a.json", b"{not json")
    result, _ = run(store, [entry("a")], Scripted())
    assert (result.written, result.skipped) == (1, 0)
    assert store.read_json("work/insights/2026/a.json")["ko"] == KO


def test_keys_and_limit(tmp_path):
    store = LocalStore(tmp_path)
    items = [entry("a"), entry("b"), entry("c")]
    result, _ = run(store, items, Scripted(), keys=["b", "c"])
    assert result.written == 2 and not store.exists("work/insights/2026/a.json")
    result, _ = run(LocalStore(tmp_path / "two"), items, Scripted(), limit=2)
    assert result.written == 2
    assert LocalStore(tmp_path / "two").exists("work/insights/2026/a.json")
    assert not LocalStore(tmp_path / "two").exists("work/insights/2026/c.json")


def test_unknown_keys_are_reported_as_failed(tmp_path):
    result, logs = run(LocalStore(tmp_path), [entry("a")], Scripted(), keys=["nope"])
    assert result.failed == ["nope"] and result.written == 0
    assert "nope: failed: no such announcement" in logs[0]


def test_it_stops_starting_work_after_failures_in_a_row(tmp_path):
    store = LocalStore(tmp_path)
    model = Scripted(*[GenerateError("refused")] * 20)
    items = [entry(name) for name in "abcdefgh"]
    result, logs = run(store, items, model, concurrency=1, stop_after_failures=2)
    assert result.written == 0 and len(result.failed) == 2
    assert len(model.prompts) == 4  # two announcements, two tries each
    assert any("stopping" in log for log in logs)
    assert result.stopped is True


def test_a_run_that_did_everything_is_not_stopped(tmp_path):
    # Failures that do not reach the limit, and a limit reached by the last announcements, leave nothing unstarted.
    result, _ = run(LocalStore(tmp_path), [entry("a"), entry("b")], Scripted(GenerateError("refused"), GenerateError("refused")),
                    concurrency=1, stop_after_failures=2)
    assert (result.written, result.failed, result.stopped) == (1, ["a"], False)
    result, _ = run(LocalStore(tmp_path / "two"), [entry("a")], Scripted(*[GenerateError("refused")] * 2),
                    concurrency=1, stop_after_failures=1)
    assert (result.failed, result.stopped) == (["a"], False)


def test_load_insights_skips_files_it_cannot_read(tmp_path):
    store = LocalStore(tmp_path)
    run(store, [entry("a"), entry("b")], Scripted())
    store.write_bytes("work/insights/2026/broken.json", b"{not json")
    store.write_json("work/insights/2026/list.json", [1, 2])
    loaded = load_insights(store, 2026)
    assert sorted(loaded) == ["a", "b"]
    assert loaded["a"]["ko"] == KO
    assert load_insights(store, 2025) == {}


class FullDisk(LocalStore):
    def write_json(self, key, obj):
        if key.startswith("work/insights/"):
            raise OSError("no space left on device")
        super().write_json(key, obj)


def test_an_error_that_is_not_a_generate_error_such_as_a_storage_error_stops_the_run_and_cancels_queued_work(tmp_path):
    store = FullDisk(tmp_path)
    model = Scripted()
    with pytest.raises(OSError):
        run(store, [entry("a"), entry("b"), entry("c")], model, concurrency=1)
    assert len(model.prompts) == 1
    assert store.list("work/insights/2026") == []


def test_a_network_failure_from_the_model_fails_that_announcement_and_the_run_goes_on(tmp_path):
    # BedrockJson turns every failure of the call itself, a lost connection too, into a GenerateError.
    store = LocalStore(tmp_path)
    lost = GenerateError("model call failed: EndpointConnectionError: Could not connect to the endpoint URL")
    model = Scripted(lost, lost)
    result, logs = run(store, [entry("a"), entry("b"), entry("c")], model, concurrency=1)
    assert (result.written, result.failed, result.stopped) == (2, ["a"], False)
    assert len(model.prompts) == 4  # two tries for a, one each for b and c
    assert store.exists("work/insights/2026/b.json") and store.exists("work/insights/2026/c.json")
    assert any("a: failed: model call failed: EndpointConnectionError" in log for log in logs)


def test_five_points_are_accepted_although_the_prompt_asks_for_four():
    answer = changed(("ko", "features", 0, "points"), ["가나", "다라", "마바", "사아", "자차"])
    answer["en"]["features"][0]["points"] = ["One point", "Two points", "Three points", "Four points", "Five points"]
    assert problems(answer) == []


def test_a_korean_number_in_units_of_ten_thousand_is_not_compared_with_the_source():
    # "two billion vectors" in the source is "20억 개" in Korean.
    assert problems(changed(("ko", "oneLine"), "인덱스당 최대 20억 개 벡터를 저장할 수 있습니다.")) == []
    assert problems(changed(("ko", "oneLine"), "요청을 1,500만 건까지 처리할 수 있습니다.")) == []
    # The English text has no such unit, and a plain number is still checked in Korean.
    assert "en.oneLine: number 20 is not in the source" in problems(changed(("en", "oneLine"), "Stores up to 20 billion vectors per index."))
    assert "ko.oneLine: number 75 is not in the source" in problems(changed(("ko", "oneLine"), "비용을 최대 75% 줄일 수 있습니다."))


@pytest.mark.parametrize("text", [
    "요청을 1,500만 건까지 처리할 수 있습니다.",
    "인덱스당 최대 20억 개 벡터를 저장할 수 있습니다.",
    "연간 3조 원 규모의 요청을 처리할 수 있습니다.",
    "연간 45조 원 규모의 요청을 처리할 수 있습니다.",
    "동시에 50만 이상의 연결을 처리할 수 있습니다.",
    "동시에 처리할 수 있는 연결은 최대 50만.",
    "동시에 처리할 수 있는 연결은 최대 50만",
    "하루 최대 12만 토큰까지 처리할 수 있습니다.",
])
def test_a_number_with_a_korean_unit_is_not_compared_with_the_source(text):
    assert problems(changed(("ko", "oneLine"), text)) == []


def test_the_particle_man_after_a_number_is_not_a_unit():
    # "17만 지원합니다" means "supports only 17": 17 has to be in the source like any other number.
    answer = changed(("ko", "oneLine"), "PostgreSQL 17만 지원합니다")
    assert "ko.oneLine: number 17 is not in the source" in problems(answer)
    assert insight_problems(answer, SOURCE + " Amazon RDS supports PostgreSQL 17.") == []


def test_an_announcement_with_an_unusable_id_is_never_paid_for(tmp_path):
    store = LocalStore(tmp_path)
    model = Scripted()
    result, logs = run(store, [entry("a"), entry("x/../y"), entry("dot.name")], model)
    assert (result.written, result.failed) == (1, [])
    assert len(model.prompts) == 1
    assert store.list("work/insights/2026") == ["work/insights/2026/a.json"]
    assert any("left out 2 announcement(s) with an unusable id" in line for line in logs)


def test_an_unusable_id_named_in_keys_counts_as_a_failure_without_a_call(tmp_path):
    store = LocalStore(tmp_path)
    model = Scripted()
    result, _ = run(store, [entry("a"), entry("x/../y")], model, keys=["x/../y"])
    assert (result.written, result.failed) == (0, ["x/../y"])
    assert model.prompts == []


# ---- a failed announcement goes to the back of the queue --------------------------------------


class ByTitle(Scripted):
    """Refuses the announcements whose title is in `refused`, answers the others."""

    def __init__(self, refused):
        super().__init__()
        self.refused = set(refused)

    def complete(self, prompt, schema, max_tokens, system=None):
        self.prompts.append(prompt)
        title = prompt.split("공지 제목: ", 1)[1].split("\n", 1)[0]
        if title in self.refused:
            raise GenerateError("model call failed: ThrottlingException: rate exceeded")
        return GOOD, self.usage


def titles_of(prompts):
    return [prompt.split("공지 제목: ", 1)[1].split("\n", 1)[0] for prompt in prompts]


def test_a_failure_without_a_kept_answer_leaves_its_reason(tmp_path):
    store = LocalStore(tmp_path)
    result, _ = run(store, [entry("a")], Scripted(GenerateError("refused " + "x" * 300), GenerateError("refused " + "y" * 300)))
    assert result.failed == ["a"]
    mark = store.read_json("work/rejected/insights/2026/a.json")
    assert list(mark) == ["failed"] and mark["failed"].startswith("refused yyy") and len(mark["failed"]) == 200


def test_a_kept_rejected_answer_is_not_replaced_by_the_reason(tmp_path):
    store = LocalStore(tmp_path)
    last = changed(("en", "oneLine"), "Up to 90% fewer steps")
    run(store, [entry("a")], Scripted(GenerateError("refused"), last))
    assert store.read_json("work/rejected/insights/2026/a.json") == last


def test_a_success_removes_the_mark(tmp_path):
    store = LocalStore(tmp_path)
    store.write_json("work/rejected/insights/2026/a.json", {"failed": "earlier"})
    result, _ = run(store, [entry("a")], Scripted())
    assert result.written == 1 and not store.exists("work/rejected/insights/2026/a.json")


def test_announcements_that_failed_before_go_after_the_others_and_no_longer_block_them(tmp_path):
    store = LocalStore(tmp_path)
    failing = [entry(f"bad-{n}") for n in range(10)]
    fresh = [entry(f"new-{n}") for n in range(5)]
    model = ByTitle({item["title"] for item in failing})

    result, _ = run(store, failing + fresh, model, concurrency=1, stop_after_failures=10)
    assert (result.written, len(result.failed), result.stopped) == (0, 10, True)
    assert all(store.exists(f"work/rejected/insights/2026/bad-{n}.json") for n in range(10))

    model.prompts.clear()
    result, _ = run(store, failing + fresh, model, concurrency=1, stop_after_failures=10)
    assert result.written == 5
    assert titles_of(model.prompts[:5]) == [item["title"] for item in fresh]
    assert all(store.exists(f"work/insights/2026/new-{n}.json") for n in range(5))


def test_the_queue_keeps_its_order_within_each_group_and_the_limit_comes_after(tmp_path):
    store = LocalStore(tmp_path)
    for name in ("a", "c"):
        store.write_json(f"work/rejected/insights/2026/{name}.json", {"failed": "earlier"})
    model = Scripted()
    run(store, [entry(name) for name in "abcde"], model, concurrency=1, limit=4)
    assert titles_of(model.prompts) == ["Introducing b", "Introducing d", "Introducing e", "Introducing a"]


def test_a_mixed_case_id_is_written_under_its_lower_case_form(tmp_path):
    store = LocalStore(tmp_path)
    result, _ = run(store, [entry("launch-AbC")], Scripted())
    assert (result.written, result.failed) == (1, [])
    assert store.list("work/insights/2026") == ["work/insights/2026/launch-abc.json"]
