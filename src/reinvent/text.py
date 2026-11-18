from __future__ import annotations

import html
import re

_TAG = re.compile(r"<[^>]+>")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def clean_text(value: str | None) -> str:
    """Plain text without markup, entities or runs of whitespace."""
    text = html.unescape(_TAG.sub(" ", value or ""))
    return re.sub(r"\s+", " ", text).strip()


def lead(text: str, sentences: int = 1, limit: int = 200) -> str:
    """The first sentences of a text, cut to at most `limit` characters."""
    head = " ".join(_SENTENCE_END.split(text.strip())[:sentences])
    if len(head) <= limit:
        return head
    return head[: limit - 1].rstrip() + "…"
