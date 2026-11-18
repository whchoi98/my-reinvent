from reinvent.generate.store import abstract_key, fresh, input_hash, load_abstracts
from reinvent.normalize.model import Session
from reinvent.store import LocalStore


def session(abstract="Learn practical strategies. Walk away with a plan."):
    return Session(
        key="2026-ANT319", year=2026, code="ANT319",
        title={"en": "Tips for querying Apache Iceberg", "ko": None},
        abstract={"en": abstract, "ko": None}, source_abstract="catalog",
    )


def record(target, version="abstract-ko-1"):
    return {"key": target.key, "inputHash": input_hash(target), "promptVersion": version,
            "model": "m", "at": "2026-11-18T09:00:00+00:00",
            "oneLine": {"ko": "Apache Iceberg 질의 요령"}, "summary": {"ko": {"text": "요약입니다.", "points": ["하나", "둘"]}}}


def test_abstract_key():
    assert abstract_key(2026, "2026-ANT319") == "work/abstract/2026/2026-ANT319.json"


def test_input_hash_follows_title_and_abstract():
    first = input_hash(session())
    assert len(first) == 16
    assert first == input_hash(session())
    assert first != input_hash(session("Another abstract."))


def test_fresh_needs_the_same_input_and_version():
    target = session()
    assert fresh(record(target), target)
    assert fresh(record(target), target, "abstract-ko-1")
    assert not fresh(record(target), target, "abstract-ko-2")
    assert not fresh(record(target), session("Changed."))
    assert not fresh(None, target)


def test_load_abstracts_reads_one_year(tmp_path):
    store = LocalStore(tmp_path)
    target = session()
    store.write_json(abstract_key(2026, target.key), record(target))
    store.write_json(abstract_key(2025, "2025-CMP307"), {"key": "2025-CMP307"})
    assert list(load_abstracts(store, 2026)) == ["2026-ANT319"]
    assert load_abstracts(store, 2024) == {}
