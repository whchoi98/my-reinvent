from reinvent.errors import GenerateError
from reinvent.generate.batch import run_batches
from reinvent.generate.bedrock import Usage


def runner(items, call, validate=lambda item, answer: [], batch_size=2):
    saved = {}
    result = run_batches(
        items, key=lambda item: item, call=call, validate=validate,
        save=lambda item, answer: saved.__setitem__(item, answer),
        batch_size=batch_size, concurrency=1, log=lambda line: None,
    )
    return result, saved


def test_saves_every_valid_answer_and_sums_usage():
    calls = []

    def call(batch):
        calls.append(list(batch))
        return {item: {"v": item.upper()} for item in batch}, Usage(10, 5)

    result, saved = runner(["a", "b", "c"], call)
    assert calls == [["a", "b"], ["c"]]
    assert saved == {"a": {"v": "A"}, "b": {"v": "B"}, "c": {"v": "C"}}
    assert (result.written, result.failed) == (3, [])
    assert (result.usage.input_tokens, result.usage.output_tokens) == (20, 10)


def test_retries_only_the_items_that_failed_validation():
    calls = []

    def call(batch):
        calls.append(list(batch))
        return {item: {"v": "ok" if len(calls) > 1 else item} for item in batch}, Usage(1, 1)

    result, saved = runner(["a", "bad"], call, validate=lambda item, answer: ["bad"] if answer["v"] == "bad" else [])
    assert calls == [["a", "bad"], ["bad"]]
    assert saved == {"a": {"v": "a"}, "bad": {"v": "ok"}}
    assert result.failed == []


def test_reports_items_that_fail_twice_or_are_missing_from_the_answer():
    def call(batch):
        return {item: {"v": item} for item in batch if item != "gone"}, Usage(1, 1)

    result, saved = runner(["a", "gone"], call)
    assert saved == {"a": {"v": "a"}}
    assert (result.written, result.failed) == (1, ["gone"])


def test_a_failed_call_counts_as_one_attempt():
    attempts = []

    def call(batch):
        attempts.append(1)
        if len(attempts) == 1:
            raise GenerateError("throttled")
        return {item: {"v": item} for item in batch}, Usage(1, 1)

    result, saved = runner(["a"], call)
    assert saved == {"a": {"v": "a"}}
    assert result.failed == []


def test_concurrent_batches_keep_the_good_ones_when_one_batch_fails():
    import threading

    lock = threading.Lock()
    returned = []

    def call(batch):
        if "c" in batch:
            raise GenerateError("throttled")
        with lock:
            returned.append(len(batch))
        return {item: {"v": item} for item in batch}, Usage(10, 5)

    saved = {}
    result = run_batches(
        list("abcdefg"), key=lambda item: item, call=call, validate=lambda item, answer: [],
        save=lambda item, answer: saved.__setitem__(item, answer),
        batch_size=2, concurrency=4, log=lambda line: None,
    )
    assert sorted(saved) == ["a", "b", "e", "f", "g"]
    assert sorted(result.failed) == ["c", "d"]
    assert result.written == 5
    assert (result.usage.input_tokens, result.usage.output_tokens) == (10 * len(returned), 5 * len(returned))


def test_tokens_of_a_thrown_away_answer_are_counted():
    def call(batch):
        raise GenerateError("cut off", Usage(7, 3))

    result, saved = runner(["a"], call)
    assert saved == {}
    assert result.failed == ["a"]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (14, 6)
