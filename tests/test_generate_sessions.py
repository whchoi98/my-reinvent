from datetime import datetime, timezone

import pytest
from session_samples import CAPTION, KO_DETAIL, VOCABULARY, ScriptedModel, facts_answer, write_answer

from reinvent.errors import GenerateError, ReinventError
from reinvent.generate import sessions as sessions_module
from reinvent.generate.bedrock import Usage
from reinvent.generate.facts import FACTS_VERSION
from reinvent.generate.sessions import generate_sessions
from reinvent.generate.store import detail_key, facts_key
from reinvent.generate.writeup import WRITE_VERSION
from reinvent.normalize.model import Normalized, Session, Video
from reinvent.store import LocalStore
from reinvent.transcript import caption_key, source_hash

NOW = datetime(2026, 11, 18, 3, 0, tzinfo=timezone.utc)


def session(code, video_id, duration):
    return Session(
        key=f"2025-{code}", year=2025, code=code, title={"en": f"Talk {code}", "ko": None},
        abstract={"en": "The abstract.", "ko": None}, source_abstract="youtube-description",
        video=Video(video_id, f"https://www.youtube.com/watch?v={video_id}", duration, "2025-12-07"),
    )


def normalized():
    return Normalized(2025, [session("CMP307", "vidCMP30700", 2649), session("STG201", "vidSTG20100", 1200)], {})


def make_store(tmp_path, videos=("vidCMP30700", "vidSTG20100"), caption=CAPTION):
    store = LocalStore(tmp_path)
    store.write_json("raw/youtube/2025/captions/_index.json", {video: {"lang": "en", "asr": False, "events": 2} for video in videos})
    for video in videos:
        store.write_bytes(caption_key(2025, video), caption)
    return store


def run(store, model, **options):
    logs = []
    result = generate_sessions(store, normalized(), model, VOCABULARY, now=NOW, log=logs.append, **options)
    return result, logs


def test_writes_a_facts_record_and_a_detail_record_per_session(tmp_path):
    store, model = make_store(tmp_path), ScriptedModel()
    result, logs = run(store, model)
    assert (result.written, result.skipped, result.failed) == (2, 0, [])
    assert sorted(model.calls) == ["facts", "facts", "verify", "verify", "write", "write"]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (6000, 600)
    detail = store.read_json(detail_key(2025, "2025-CMP307"))
    assert (detail["promptVersion"], detail["factsVersion"]) == (WRITE_VERSION, FACTS_VERSION)
    assert (detail["model"], detail["at"]) == ("fake-sonnet", "2026-11-18T03:00:00+00:00")
    assert detail["inputHash"] == source_hash(normalized().sessions[0], CAPTION)
    assert detail["chapters"][1] == {"startSec": 600, "title": {"ko": "성능", "en": "Performance"}}
    assert detail["detail"]["ko"] == KO_DETAIL and detail["oneLine"]["en"].startswith("What to check")
    assert detail["removed"] == [] and detail["styleFixed"] is False
    facts = store.read_json(facts_key(2025, "2025-CMP307"))
    assert facts["promptVersion"] == FACTS_VERSION and facts["facts"]["serviceIds"] == ["amazon-ec2"]
    assert facts["facts"]["speakers"] == [{"name": "Ana Lee", "title": "", "company": "AWS"}]
    assert any("2025-CMP307: written" in line for line in logs)


def test_a_second_run_skips_what_is_already_written(tmp_path):
    store = make_store(tmp_path)
    run(store, ScriptedModel())
    again = ScriptedModel()
    result, _ = run(store, again)
    assert (result.written, result.skipped, again.calls) == (0, 2, [])


def test_a_new_write_version_reuses_the_facts(tmp_path, monkeypatch):
    store = make_store(tmp_path)
    run(store, ScriptedModel())
    monkeypatch.setattr(sessions_module, "WRITE_VERSION", "detail-next")
    again = ScriptedModel()
    result, _ = run(store, again)
    assert result.written == 2 and sorted(again.calls) == ["verify", "verify", "write", "write"]
    assert store.read_json(detail_key(2025, "2025-STG201"))["promptVersion"] == "detail-next"


def test_a_changed_caption_starts_over(tmp_path):
    store = make_store(tmp_path)
    run(store, ScriptedModel())
    store.write_bytes(caption_key(2025, "vidSTG20100"), CAPTION + b" ")
    again = ScriptedModel()
    result, _ = run(store, again)
    assert (result.written, result.skipped) == (1, 1) and again.calls == ["facts", "write", "verify"]


def test_a_step_that_fails_twice_fails_the_session_and_keeps_the_facts(tmp_path):
    store = make_store(tmp_path)
    model = ScriptedModel(write=[GenerateError("the model stopped with refusal", Usage(500, 50))])
    result, logs = run(store, model)
    assert result.written == 0 and sorted(result.failed) == ["2025-CMP307", "2025-STG201"]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (4000, 400)
    assert any("failed: the model stopped with refusal" in line for line in logs)
    assert store.exists(facts_key(2025, "2025-CMP307")) and not store.exists(detail_key(2025, "2025-CMP307"))
    again = ScriptedModel()
    result, _ = run(store, again)
    assert result.written == 2 and "facts" not in again.calls


def test_a_bad_answer_is_asked_again_once(tmp_path):
    store = make_store(tmp_path)
    model = ScriptedModel(write=[write_answer(detail={"ko": "짧습니다.", "en": "Short."}), write_answer()])
    result, logs = run(store, model, keys=["2025-CMP307"], concurrency=1)
    assert result.written == 1 and model.calls == ["facts", "write", "write", "verify"]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (4000, 400)
    assert any("2025-CMP307: written" in line and "retried after: write-up: detail.ko is too short" in line for line in logs)
    assert "앞선 답은 다음 문제로 쓰지 못했다: detail.ko is too short" in model.prompts[2]
    assert "앞선 답" not in model.prompts[1]
    assert store.read_json("work/rejected/2025/2025-CMP307-write.json")["detail"]["ko"] == "짧습니다."


def test_a_session_written_at_the_first_try_logs_no_retry(tmp_path):
    _, logs = run(make_store(tmp_path), ScriptedModel(), keys=["2025-CMP307"], concurrency=1)
    assert not any("retried" in line for line in logs)


def test_reported_sentences_are_removed_and_marks_are_fixed(tmp_path):
    store = make_store(tmp_path)
    marked = KO_DETAIL.replace("벤치마크 결과를 보여 줍니다.", "벤치마크 → 결과를 보여 줍니다.")
    answer = write_answer(detail={"ko": marked, "en": write_answer()["detail"]["en"]})
    reported = {"unsupported": [{"lang": "ko", "field": "detail", "sentence": "근거 없는 문장입니다.", "reason": "not said", "verdict": "unsupported"}]}
    fix = {"lines": ["벤치마크 결과를 보여 줍니다."]}
    model = ScriptedModel(write=[answer], verify=[reported], fix=[fix])
    result, _ = run(store, model, keys=["2025-CMP307"], concurrency=1)
    assert result.written == 1 and model.calls == ["facts", "write", "verify", "fix"]
    detail = store.read_json(detail_key(2025, "2025-CMP307"))
    assert [row["reason"] for row in detail["removed"]] == ["not said"] and detail["styleFixed"] is True
    assert "→" not in detail["detail"]["ko"] and "근거 없는 문장입니다." not in detail["detail"]["ko"]


def test_a_flagged_sentence_that_cannot_be_cut_fails_the_session(tmp_path):
    store = make_store(tmp_path)
    flagged = {"unsupported": [{"lang": "ko", "field": "oneLine", "sentence": write_answer()["oneLine"]["ko"], "reason": "x", "verdict": "unsupported"}]}
    model = ScriptedModel(verify=[flagged])
    result, logs = run(store, model, keys=["2025-CMP307"], concurrency=1)
    assert result.written == 0 and result.failed == ["2025-CMP307"]
    assert any("verification left 1 flagged sentence(s) in place (oneLine.ko: the one-line intro cannot be cut)" in line for line in logs)
    assert store.exists(facts_key(2025, "2025-CMP307")) and not store.exists(detail_key(2025, "2025-CMP307"))


def test_unknown_keys_are_refused(tmp_path):
    with pytest.raises(ReinventError, match="2025-NOPE"):
        run(make_store(tmp_path), ScriptedModel(), keys=["2025-NOPE"])


def test_a_requested_session_without_a_caption_fails(tmp_path):
    store, model = make_store(tmp_path, videos=("vidCMP30700",)), ScriptedModel()
    result, logs = run(store, model, keys=["2025-CMP307", "2025-STG201"])
    assert result.written == 1 and result.failed == ["2025-STG201"]
    assert any("2025-STG201: failed: no caption" in line for line in logs)


def test_a_whole_year_run_passes_over_sessions_without_a_caption(tmp_path):
    result, _ = run(make_store(tmp_path, videos=("vidCMP30700",)), ScriptedModel())
    assert (result.written, result.failed) == (1, [])


def test_limit_caps_the_sessions_of_one_run(tmp_path):
    model = ScriptedModel()
    result, _ = run(make_store(tmp_path), model, limit=1)
    assert result.written == 1 and len(model.calls) == 3


def test_a_caption_without_text_fails_before_any_call(tmp_path):
    model = ScriptedModel()
    result, logs = run(make_store(tmp_path, caption=b'{"events": []}'), model, keys=["2025-CMP307"])
    assert result.failed == ["2025-CMP307"] and model.calls == []
    assert any("the caption has no text" in line for line in logs)


def test_a_write_up_made_from_older_facts_is_written_again(tmp_path):
    store = make_store(tmp_path)
    run(store, ScriptedModel())
    key = detail_key(2025, "2025-CMP307")
    record = store.read_json(key)
    store.write_json(key, {**record, "factsVersion": "facts-0"})
    again = ScriptedModel()
    result, _ = run(store, again)
    assert (result.written, result.skipped) == (1, 1) and again.calls == ["write", "verify"]
    assert store.read_json(key)["factsVersion"] == FACTS_VERSION


def test_duplicate_keys_run_once(tmp_path):
    model = ScriptedModel()
    result, _ = run(make_store(tmp_path), model, keys=["2025-CMP307", "2025-CMP307"], concurrency=1)
    assert result.written == 1 and len(model.calls) == 3


def test_a_caption_in_the_index_but_missing_on_disk_is_no_caption(tmp_path):
    store = make_store(tmp_path)
    (tmp_path / caption_key(2025, "vidSTG20100")).unlink()
    model = ScriptedModel()
    result, logs = run(store, model, keys=["2025-STG201"])
    assert result.failed == ["2025-STG201"] and model.calls == []
    assert any("2025-STG201: failed: no caption" in line for line in logs)
    result, _ = run(store, ScriptedModel())
    assert (result.written, result.failed) == (1, [])


def test_a_failure_stops_the_queued_sessions(tmp_path):
    codes = ("CMP307", "STG201", "AIM301", "NET201")
    sessions = [session(code, f"vid{code}", 1200) for code in codes]
    store = make_store(tmp_path, videos=tuple(f"vid{code}" for code in codes))
    model = ScriptedModel(facts=[RuntimeError("boom"), facts_answer()])
    logs = []
    with pytest.raises(RuntimeError, match="boom"):
        generate_sessions(store, Normalized(2025, sessions, {}), model, VOCABULARY, now=NOW, log=logs.append, concurrency=1)
    assert len(model.calls) <= 4  # four untouched sessions would have needed ten calls
    assert logs[0] == "stopping: waiting for the sessions already running; the queued ones are cancelled"
    assert logs[-1].startswith("so far: written ") and ", failed " in logs[-1] and ", tokens in " in logs[-1]


def test_a_run_that_keeps_failing_stops_and_leaves_the_rest_untouched(tmp_path):
    codes = ("CMP307", "STG201", "AIM301", "NET201", "SEC301", "DAT201")
    sessions = [session(code, f"vid{code}", 1200) for code in codes]
    store = make_store(tmp_path, videos=tuple(f"vid{code}" for code in codes))
    model = ScriptedModel(write=[GenerateError("the model stopped with refusal", Usage(500, 50))])
    logs = []
    result = generate_sessions(
        store, Normalized(2025, sessions, {}), model, VOCABULARY, now=NOW, log=logs.append,
        concurrency=1, stop_after_failures=2,
    )
    assert result.written == 0 and 2 <= len(result.failed) <= 3
    assert logs.count("stopping: 2 sessions in a row failed; the sessions not started yet are left untouched") == 1
    assert not any(store.exists(detail_key(2025, f"2025-{code}")) for code in codes)
    untouched = [code for code in codes if not store.exists(facts_key(2025, f"2025-{code}"))]
    assert len(untouched) >= 2 and len(result.failed) + len(untouched) == len(codes)


def test_a_written_session_resets_the_failure_count(tmp_path):
    codes = ("CMP307", "STG201", "AIM301", "NET201")
    sessions = [session(code, f"vid{code}", 1200) for code in codes]
    store = make_store(tmp_path, videos=tuple(f"vid{code}" for code in codes))
    refusal = GenerateError("the model stopped with refusal", Usage(500, 50))
    # each failing session asks twice (ATTEMPTS); the third and fourth ask succeed
    model = ScriptedModel(write=[refusal, refusal, write_answer(), refusal, refusal, write_answer()])
    logs = []
    result = generate_sessions(
        store, Normalized(2025, sessions, {}), model, VOCABULARY, now=NOW, log=logs.append,
        concurrency=1, stop_after_failures=2,
    )
    assert not any("stopping" in line for line in logs) and result.written + len(result.failed) == 4
