import json

import pytest
from datetime import datetime, timezone

from reinvent.generate.bedrock import Usage
from reinvent.generate.whatsnew import BODY_LIMIT, PROMPT_VERSION, body_text, generate_whatsnew, item_hash, public_id, validate, work_key
from reinvent.store import LocalStore

NOW = datetime(2026, 11, 18, 9, 0, tzinfo=timezone.utc)


def entry(suffix, categories=("analytics",), body="<p>Amazon EMR Serverless now offers an agent. You can select a goal.</p>"):
    return {"id": f"whats-new-v2#{suffix}", "date": "2026-11-17", "postedAt": "2026-11-17T18:00:00Z",
            "title": f"Introducing {suffix}", "url": f"https://aws.amazon.com/about-aws/whats-new/2026/11/{suffix}/",
            "bodyHtml": body, "products": ["amazon-emr"], "categories": list(categories)}


def raw(*entries):
    return {"year": 2026, "from": "2026-11-01", "to": "2026-12-04", "items": list(entries)}


def good(item_id):
    return {"id": item_id, "title": "Amazon EMR Serverless에 최적화 에이전트 추가",
            "summary": "Amazon EMR Serverless에 최적화 에이전트가 추가됐습니다. 목표를 고르면 설정 변경을 추천합니다.",
            "category": "analytics"}


class FakeModel:
    model = "fake-sonnet"

    def __init__(self):
        self.sent = []

    def complete(self, prompt, schema, max_tokens):
        rows = json.loads(prompt[prompt.index("[{"):])
        self.sent.append(rows)
        return {"items": [good(row["id"]) for row in rows]}, Usage(100, 50)


def run(store, model, *entries, **options):
    return generate_whatsnew(store, raw(*entries), model, concurrency=1, now=NOW, log=lambda line: None, **options)


def test_writes_title_summary_and_category(tmp_path):
    store, model, first = LocalStore(tmp_path), FakeModel(), entry("launch-a")
    result = run(store, model, first)
    assert (result.written, result.failed) == (1, [])
    assert store.read_json(work_key(2026)) == {"items": {"launch-a": {
        "inputHash": item_hash(first), "promptVersion": PROMPT_VERSION, "model": "fake-sonnet",
        "at": "2026-11-18T09:00:00+00:00", "title": "Amazon EMR Serverless에 최적화 에이전트 추가",
        "summary": "Amazon EMR Serverless에 최적화 에이전트가 추가됐습니다. 목표를 고르면 설정 변경을 추천합니다.",
        "category": "analytics"}}}
    assert model.sent == [[{"id": "launch-a", "title": "Introducing launch-a",
                            "body": "Amazon EMR Serverless now offers an agent. You can select a goal."}]]


def test_keeps_fresh_items_and_redoes_changed_ones(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    run(store, model, entry("launch-a"), entry("launch-b"))
    result = run(store, model, entry("launch-a"), entry("launch-b", body="<p>The text changed. It is new.</p>"))
    assert result.written == 1
    assert [row["id"] for row in model.sent[-1]] == ["launch-b"]
    assert sorted(store.read_json(work_key(2026))["items"]) == ["launch-a", "launch-b"]


def test_redoes_items_written_with_an_older_prompt_version(tmp_path):
    store, model, first = LocalStore(tmp_path), FakeModel(), entry("launch-a")
    run(store, model, first)
    data = store.read_json(work_key(2026))
    data["items"]["launch-a"]["promptVersion"] = "whatsnew-ko-0"
    store.write_json(work_key(2026), data)
    result = run(store, model, first)
    assert result.written == 1
    assert [row["id"] for row in model.sent[-1]] == ["launch-a"]
    assert store.read_json(work_key(2026))["items"]["launch-a"]["promptVersion"] == PROMPT_VERSION


def test_batches_and_limit(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    assert run(store, model, *[entry(f"launch-{n}") for n in range(40)], batch_size=15, limit=31).written == 31
    assert [len(rows) for rows in model.sent] == [15, 15, 1]


def test_body_is_cut_and_public_id_drops_the_namespace():
    assert public_id(entry("launch-a")) == "launch-a"
    assert public_id(entry("launch-AbC")) == "launch-abc"  # the id is a file name and part of an address
    long_entry = entry("launch-a", body="<p>" + "word " * 1000 + "</p>")
    assert len(body_text(long_entry)) == BODY_LIMIT
    first = entry("launch-a", body="<p>" + "a" * BODY_LIMIT + "x</p>")
    second = entry("launch-a", body="<p>" + "a" * BODY_LIMIT + "y</p>")
    assert item_hash(first) == item_hash(second)
    assert item_hash(long_entry) != item_hash(entry("launch-a"))


def test_progress_survives_a_crash(tmp_path):
    class Crashing(FakeModel):
        def complete(self, prompt, schema, max_tokens):
            if self.sent:
                raise RuntimeError("boom")
            return super().complete(prompt, schema, max_tokens)

    store = LocalStore(tmp_path)
    with pytest.raises(RuntimeError):
        run(store, Crashing(), entry("launch-a"), entry("launch-b"), batch_size=1)
    assert list(store.read_json(work_key(2026))["items"]) == ["launch-a"]


class CountingStore(LocalStore):
    def __init__(self, root):
        super().__init__(root)
        self.work_writes = 0

    def write_json(self, key, obj):
        if key == work_key(2026):
            self.work_writes += 1
        super().write_json(key, obj)


def test_the_work_file_is_written_every_fifteen_items_and_at_the_end(tmp_path):
    store = CountingStore(tmp_path)
    entries = [entry(f"launch-{n}") for n in range(31)]
    assert run(store, FakeModel(), *entries, batch_size=10).written == 31
    assert store.work_writes <= 4
    assert sorted(store.read_json(work_key(2026))["items"]) == sorted(public_id(item) for item in entries)


def test_items_saved_before_an_error_are_in_the_work_file(tmp_path):
    class FailsSecond(FakeModel):
        def complete(self, prompt, schema, max_tokens):
            if self.sent:
                raise RuntimeError("the disk is full")
            return super().complete(prompt, schema, max_tokens)

    store = CountingStore(tmp_path)
    with pytest.raises(RuntimeError):
        run(store, FailsSecond(), *[entry(f"launch-{n}") for n in range(10)], batch_size=5)
    assert sorted(store.read_json(work_key(2026))["items"]) == [f"launch-{n}" for n in range(5)]
    assert store.work_writes == 1


def test_invalid_answer_is_not_written(tmp_path):
    class English(FakeModel):
        def complete(self, prompt, schema, max_tokens):
            answer, usage = super().complete(prompt, schema, max_tokens)
            return {"items": [{**item, "title": "English only title"} for item in answer["items"]]}, usage

    store = LocalStore(tmp_path)
    result = run(store, English(), entry("launch-a"))
    assert (result.written, result.failed) == (0, ["launch-a"])
    assert not store.exists(work_key(2026))


def test_validate():
    assert validate(good("x")) == []
    assert validate({**good("x"), "title": "Amazon EMR Serverless agent"}) == ["title has no Korean"]
    assert validate({**good("x"), "title": "가" * 141}) == ["title length 141"]
    assert validate({**good("x"), "summary": "짧습니다."}) == ["summary is too short"]
    assert validate({**good("x"), "category": "nonsense"}) == ["unknown category nonsense"]
    assert validate({**good("x"), "summary": good("x")["summary"] + " A → B"}) == ["summary uses →"]
