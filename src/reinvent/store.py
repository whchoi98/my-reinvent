from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any


class LocalStore:
    """Files under one root directory, addressed by bucket-style keys.

    A key looks like "raw/youtube/2025/videos.json". The layout mirrors the
    bucket, so a later stage can sync the directory as it is.
    """

    def __init__(self, root: Path | str) -> None:
        self.root = Path(root)

    def path(self, key: str) -> Path:
        candidate = Path(key)
        if not key or candidate.is_absolute() or ".." in candidate.parts:
            raise ValueError(f"invalid key: {key!r}")
        return self.root / candidate

    def exists(self, key: str) -> bool:
        return self.path(key).is_file()

    def read_bytes(self, key: str) -> bytes:
        return self.path(key).read_bytes()

    def write_bytes(self, key: str, data: bytes) -> None:
        target = self.path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=target.parent, prefix=".tmp-")
        try:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def read_json(self, key: str) -> Any:
        return json.loads(self.read_bytes(key).decode("utf-8"))

    def write_json(self, key: str, obj: Any) -> None:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        self.write_bytes(key, text.encode("utf-8"))

    def delete(self, key: str) -> None:
        """Remove a file. A key that does not exist is not an error."""
        self.path(key).unlink(missing_ok=True)

    def list(self, prefix: str) -> list[str]:
        base = self.path(prefix)
        if not base.is_dir():
            return []
        return sorted(
            found.relative_to(self.root).as_posix()
            for found in base.rglob("*")
            if found.is_file() and not found.name.startswith(".tmp-")
        )
