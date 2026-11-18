import json
from datetime import datetime, timezone

from reinvent.generate.bedrock import Usage
from reinvent.generate.whatsnew import PROMPT_VERSION, generate_whatsnew, item_hash, public_id, validate, work_key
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


def test_batches_and_limit(tmp_path):
    store, model = LocalStore(tmp_path), FakeModel()
    assert run(store, model, *[entry(f"launch-{n}") for n in range(40)], batch_size=15, limit=31).written == 31
    assert [len(rows) for rows in model.sent] == [15, 15, 1]


def test_body_is_cut_and_public_id_drops_the_namespace():
    assert public_id(entry("launch-a")) == "launch-a"
    long_entry = entry("launch-a", body="<p>" + "word " * 1000 + "</p>")
    assert item_hash(long_entry) != item_hash(entry("launch-a"))


def test_validate():
    assert validate(good("x")) == []
    assert validate({**good("x"), "title": "Amazon EMR Serverless agent"}) == ["title has no Korean"]
    assert validate({**good("x"), "title": "가" * 91}) == ["title length 91"]
    assert validate({**good("x"), "summary": "짧습니다."}) == ["summary is too short"]
    assert validate({**good("x"), "category": "nonsense"}) == ["unknown category nonsense"]
    assert validate({**good("x"), "summary": good("x")["summary"] + " A → B"}) == ["summary uses →"]
