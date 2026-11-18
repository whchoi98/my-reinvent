from __future__ import annotations

import json
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import TypeVar

from reinvent.errors import GenerateError, ReinventError
from reinvent.generate.batch import ATTEMPTS, GenerateResult
from reinvent.generate.bedrock import JsonModel, Usage
from reinvent.generate.facts import FACTS_VERSION, Vocabulary, extract_facts
from reinvent.generate.store import detail_key, facts_key, written_from
from reinvent.generate.writeup import (
    WRITE_VERSION, find_unsupported, fix_style, korean_problems, remove_unsupported, write_up,
)
from reinvent.normalize.model import Normalized, Session
from reinvent.store import LocalStore
from reinvent.transcript import caption_key, paragraphs, render, source_hash

T = TypeVar("T")


def _attempt(
    call: Callable[[str | None], tuple[T, Usage]],
    usage: Usage,
    retried: list[str],
    keep: Callable[[dict], None] | None = None,
) -> T:
    """Run one model step, and once more when it fails.

    The step is told why its last try failed. The tokens of failed tries are counted too, their
    reasons are added to `retried`, and a rejected answer is handed to `keep` for diagnosis.
    """
    failure: str | None = None
    for _ in range(ATTEMPTS):
        try:
            value, spent = call(failure)
        except GenerateError as error:
            if error.usage is not None:
                usage.add(error.usage)
            if keep is not None and error.answer is not None:
                keep(error.answer)
            failure = str(error)
            retried.append(failure)
            continue
        usage.add(spent)
        return value
    raise GenerateError(failure or "no attempt was made")


def _read(store: LocalStore, key: str) -> dict | None:
    return store.read_json(key) if store.exists(key) else None


def write_session(
    store: LocalStore, session: Session, caption: bytes, source: str,
    model: JsonModel, vocabulary: Vocabulary, clock: Callable[[], str], usage: Usage, retried: list[str],
) -> None:
    """Facts, texts, verification and style check for one session. Writes its two work records.

    `usage` collects the tokens of every call, also when the session fails half way;
    `retried` collects the reasons of the tries that had to be repeated.
    """
    try:
        rows = paragraphs(json.loads(caption))
    except ValueError:
        raise GenerateError("the caption is not JSON") from None
    if not rows:
        raise GenerateError("the caption has no text")
    transcript = render(rows)
    year, key = session.year, session.key
    duration = session.video.duration_sec if session.video else 0

    record = _read(store, facts_key(year, key))
    if written_from(record, source, FACTS_VERSION):
        facts = record["facts"]
    else:
        facts = _attempt(lambda _why: extract_facts(model, session, transcript, vocabulary), usage, retried)
        store.write_json(facts_key(year, key), {
            "key": key, "inputHash": source, "promptVersion": FACTS_VERSION,
            "model": model.model, "at": clock(), "facts": facts,
        })

    texts = _attempt(
        lambda why: write_up(model, session, transcript, facts, previous=why), usage, retried,
        keep=lambda answer: store.write_json(f"work/rejected/{year}/{key}-write.json", answer),
    )
    reported = _attempt(lambda _why: find_unsupported(model, session, transcript, texts), usage, retried)
    texts, removed, unresolved = remove_unsupported(texts, reported)
    if unresolved:
        first = unresolved[0]
        raise GenerateError(
            f"verification left {len(unresolved)} flagged sentence(s) in place "
            f"({first['field']}.{first['lang']}: {first['reason']})"
        )
    style_fixed = bool(korean_problems(texts))
    if style_fixed:
        checked = texts
        texts = _attempt(lambda _why: fix_style(model, checked, duration), usage, retried)
    store.write_json(detail_key(year, key), {
        "key": key, "inputHash": source, "promptVersion": WRITE_VERSION, "factsVersion": FACTS_VERSION,
        "model": model.model, "at": clock(), **texts, "removed": removed, "styleFixed": style_fixed,
    })


def generate_sessions(
    store: LocalStore,
    normalized: Normalized,
    model: JsonModel,
    vocabulary: Vocabulary,
    *,
    keys: list[str] | None = None,
    limit: int | None = None,
    concurrency: int = 4,
    stop_after_failures: int = 10,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> GenerateResult:
    """Write the summary and the write-up of every session that has a caption and no current record.

    A run stops starting sessions after `stop_after_failures` failures in a row; the ones already running finish.
    """
    year = normalized.year
    by_key = {session.key: session for session in normalized.sessions}
    if keys is not None:
        unknown = [key for key in keys if key not in by_key]
        if unknown:
            raise ReinventError(f"unknown session keys for {year}: {', '.join(unknown[:5])}")
    if keys is not None:
        keys = list(dict.fromkeys(keys))
    chosen = [by_key[key] for key in keys] if keys is not None else normalized.sessions
    index_key = f"raw/youtube/{year}/captions/_index.json"
    captioned = set(store.read_json(index_key)) if store.exists(index_key) else set()

    result = GenerateResult()
    todo: list[tuple[Session, str]] = []
    for session in chosen:
        if (
            session.video is None or session.video.id not in captioned
            or not store.exists(caption_key(year, session.video.id))
        ):
            if keys is not None:  # asked for by name, so say why nothing happens
                result.failed.append(session.key)
                log(f"{session.key}: failed: no caption")
            continue
        source = source_hash(session, store.read_bytes(caption_key(year, session.video.id)))
        detail = _read(store, detail_key(year, session.key))
        facts = _read(store, facts_key(year, session.key))
        if (
            written_from(detail, source, WRITE_VERSION) and written_from(facts, source, FACTS_VERSION)
            and detail.get("factsVersion") == FACTS_VERSION
        ):
            result.skipped += 1
            continue
        todo.append((session, source))
    if limit is not None:
        todo = todo[:limit]

    def clock() -> str:
        return (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")

    def work(item: tuple[Session, str]) -> tuple[str, str | None, Usage, list[str]]:
        session, source = item
        usage = Usage()
        retried: list[str] = []
        try:
            caption = store.read_bytes(caption_key(year, session.video.id))
            write_session(store, session, caption, source, model, vocabulary, clock, usage, retried)
        except GenerateError as error:
            return session.key, str(error), usage, retried
        return session.key, None, usage, retried

    with ThreadPoolExecutor(max_workers=max(1, concurrency)) as pool:
        futures = [pool.submit(work, item) for item in todo]
        in_a_row, finished, stopped = 0, 0, False
        try:
            for future in as_completed(futures):
                if future.cancelled():
                    continue
                finished += 1
                key, failure, usage, retried = future.result()
                result.usage.add(usage)
                if failure is None:
                    in_a_row = 0
                    result.written += 1
                    again = f"; retried after: {'; '.join(retried)}" if retried else ""
                    log(f"{finished}/{len(todo)} {key}: written ({usage.input_tokens} in, {usage.output_tokens} out{again})")
                    continue
                result.failed.append(key)
                log(f"{finished}/{len(todo)} {key}: failed: {failure}")
                in_a_row += 1
                if in_a_row >= stop_after_failures and not stopped:
                    stopped = True
                    log(f"stopping: {stop_after_failures} sessions in a row failed; "
                        "the sessions not started yet are left untouched")
                    for pending in futures:
                        pending.cancel()
        except BaseException:
            log("stopping: waiting for the sessions already running; the queued ones are cancelled")
            pool.shutdown(wait=True, cancel_futures=True)  # queued sessions must not start and make paid calls
            log(
                f"so far: written {result.written}, failed {len(result.failed)}, "
                f"tokens in {result.usage.input_tokens}, out {result.usage.output_tokens}"
            )
            raise
    return result
