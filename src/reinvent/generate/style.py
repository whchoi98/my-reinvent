from __future__ import annotations

import re

_HANGUL = re.compile(r"[가-힣]")
_MARKS = ("—", "→", "·")  # the site's Korean text does not use these inside prose


def has_hangul(text: str) -> bool:
    return bool(_HANGUL.search(text))


def style_problems(text: str) -> list[str]:
    return [f"uses {mark}" for mark in _MARKS if mark in text]
