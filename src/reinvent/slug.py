from __future__ import annotations

import re
import unicodedata


def slugify(value: str) -> str:
    """Turn a display name into a language-neutral identifier.

    "Security & Identity" -> "security-identity", "Wynn/Encore" -> "wynn-encore".
    """
    ascii_text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    lowered = ascii_text.lower().replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", lowered).strip("-")
