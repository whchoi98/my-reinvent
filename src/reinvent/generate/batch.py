from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import TypeVar

from reinvent.errors import GenerateError
from reinvent.generate.bedrock import Usage

T = TypeVar("T")
ATTEMPTS = 2


@dataclass
class GenerateResult:
    written: int = 0
    skipped: int = 0
    failed: list[str] = field(default_factory=list)
    usage: Usage = field(default_factory=Usage)
    stopped: bool = False  # the run stopped starting items after failures in a row


def run_batches(
    items: list[T],
    *,
    key: Callable[[T], str],
    call: Callable[[list[T]], tuple[dict[str, dict], Usage]],
    validate: Callable[[T, dict], list[str]],
    save: Callable[[T, dict], None],
    batch_size: int,
    concurrency: int,
    log: Callable[[str], None],
) -> GenerateResult:
    """Call the model for the items in batches; items with a bad answer get one more call."""

    def run(batch: list[T]) -> tuple[int, list[str], Usage]:
        usage = Usage()
        written = 0
        left = batch
        for attempt in range(ATTEMPTS):
            try:
                answers, spent = call(left)
            except GenerateError as error:
                log(f"batch of {len(left)} failed: {error}")
                if error.usage is not None:
                    usage.add(error.usage)
                continue
            usage.add(spent)
            again: list[T] = []
            for item in left:
                answer = answers.get(key(item))
                if answer is None or validate(item, answer):
                    again.append(item)
                else:
                    save(item, answer)
                    written += 1
            left = again
            if not left:
                break
            if attempt + 1 < ATTEMPTS:
                log(f"retrying {len(left)} of {len(batch)} items")
        return written, [key(item) for item in left], usage

    batches = [items[start:start + batch_size] for start in range(0, len(items), batch_size)]
    result = GenerateResult()
    with ThreadPoolExecutor(max_workers=max(1, concurrency)) as pool:
        for done, (written, failed, usage) in enumerate(pool.map(run, batches), start=1):
            result.written += written
            result.failed.extend(failed)
            result.usage.add(usage)
            log(f"batch {done}/{len(batches)}: {written} written, {len(failed)} failed")
    return result
