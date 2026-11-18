import json
from datetime import datetime, timezone

from reinvent.errors import GenerateError
from reinvent.generate.abstracts import PROMPT_VERSION, generate_abstracts, validate
from reinvent.generate.bedrock import Usage
from reinvent.generate.store import abstract_key, input_hash
from reinvent.normalize.model import Normalized, Session
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 9, 0, tzinfo=timezone.utc)
ABSTRACT = "Learn how to give agents short-term and long-term memory. We walk through code that stores events."


def session(code, abstract=ABSTRACT):
    return Session(key=f"2026-{code}", year=2026, code=code, title={"en": f"Title {code}", "ko": None},
                   abstract={"en": abstract, "ko": None}, source_abstract="catalog", type="chalk-talk")


def normalized(*sessions):
    return Normalized(2026, list(sessions), {"type": {"chalk-talk": "Chalk talk"}})


def good(key):
    return {"key": key, "oneLine": "에이전트에 단기 기억과 장기 기억을 더하는 방법",
            "text": "에이전트에 기억을 더하는 방법을 다룹니다. 이벤트를 저장하는 코드를 살펴봅니다.",
            "points": ["단기 기억과 장기 기억", "이벤트 저장 코드", "이후 세션에서 불러오기"]}


class FakeModel:
    model = "fake-sonnet"

    def __init__(self, answer=None):
        self.prompts = []
        self.answer = answer

    def complete(self, prompt, schema, max_tokens):
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        sent = json.loads(prompt[prompt.index("[{"):])
        items = self.answer(sent) if self.answer else [good(row["key"]) for row in sent]
        return {"items": items}, Usage(100, 50)


def run(store, model, *sessions, **options):
    return generate_abstracts(store, normalized(*sessions), model, concurrency=1, now=NOW, log=lambda line: None, **options)


def test_writes_one_record_per_session(tmp_path):
    store, model, target = LocalStore(tmp_path), FakeModel(), session("AIM333")
    result = run(store, model, target)
    assert (result.written, result.skipped, result.failed) == (1, 0, [])
    assert store.read_json(abstract_key(2026, "2026-AIM333")) == {
        "key": "2026-AIM333", "inputHash": input_hash(target), "promptVersion": PROMPT_VERSION,
        "model": "fake-sonnet", "at": "2026-11-18T09:00:00+00:00",
        "oneLine": {"ko": "에이전트에 단기 기억과 장기 기억을 더하는 방법"},
        "summary": {"ko": {"text": "에이전트에 기억을 더하는 방법을 다룹니다. 이벤트를 저장하는 코드를 살펴봅니다.",
                           "points": ["단기 기억과 장기 기억", "이벤트 저장 코드", "이후 세션에서 불러오기"]}},
    }
    sent = json.loads(model.prompts[0][model.prompts[0].index("[{"):])
    assert sent == [{"key": "2026-AIM333", "type": "초크 토크", "title": "Title AIM333", "abstract": ABSTRACT}]


def test_skips_short_abstracts_and_fresh_records(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    result = run(store, model, session("AIM333"), session("ACT001", "Trivia night."))
    assert (result.written, result.skipped) == (1, 1)
    again = run(store, model, session("AIM333"), session("ACT001", "Trivia night."))
    assert (again.written, len(model.prompts)) == (0, 1)


def test_regenerates_when_the_abstract_changed(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    run(store, model, session("AIM333"))
    changed = session("AIM333", ABSTRACT + " Bring your laptop.")
    assert run(store, model, changed).written == 1
    assert store.read_json(abstract_key(2026, "2026-AIM333"))["inputHash"] == input_hash(changed)


def test_batches_and_limit(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    sessions = [session(f"AIM{number}") for number in range(100, 145)]
    assert run(store, model, *sessions, batch_size=20, limit=41).written == 41
    assert len(model.prompts) == 3


def test_an_invalid_answer_is_not_written(tmp_path):
    store = LocalStore(tmp_path)
    model = FakeModel(lambda sent: [{**good(row["key"]), "oneLine": "Memory for agents"} for row in sent])
    result = run(store, model, session("AIM333"))
    assert (result.written, result.failed) == (0, ["2026-AIM333"])
    assert not store.exists(abstract_key(2026, "2026-AIM333"))
    assert len(model.prompts) == 2


def test_a_failing_model_reports_every_session(tmp_path):
    result = run(LocalStore(tmp_path), FakeModel(GenerateError("throttled")), session("AIM333"))
    assert (result.written, result.failed) == (0, ["2026-AIM333"])


def test_validate():
    assert validate(good("k")) == []
    assert validate({**good("k"), "oneLine": "English only"}) == ["oneLine has no Korean"]
    assert validate({**good("k"), "oneLine": "기억을 더하는 방법."}) == ["oneLine ends with a period"]
    assert validate({**good("k"), "oneLine": "가" * 81}) == ["oneLine length 81"]
    assert validate({**good("k"), "text": "짧음"}) == ["text is too short"]
    assert validate({**good("k"), "points": ["하나"]}) == ["points count 1"]
    assert validate({**good("k"), "text": good("k")["text"] + " A → B"}) == ["text uses →"]
