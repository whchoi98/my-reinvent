from __future__ import annotations

import json
import subprocess
from collections.abc import Callable
from pathlib import Path
from typing import Protocol

from reinvent.errors import ReinventError

TEMP_EXCLUDES = ["--exclude", "*.tmp-*", "--exclude", ".tmp-*"]
PUBLIC_CACHE = "public, max-age=300"
TIMEOUT_SECONDS = 900


class Mirror(Protocol):
    """The bucket as seen from a local folder. A prefix that ends with "/" is a folder, any other is one file."""

    def pull(self, prefix: str, *, only: list[str] | None = None) -> None: ...

    def push(self, prefix: str, *, delete: bool = False, exclude: list[str] | None = None) -> None: ...

    def list(self, prefix: str) -> list[str]: ...


class AwsCliMirror:
    """Mirror that shells out to the aws executable. The bucket name never reaches a message."""

    def __init__(self, bucket: str, root: Path | str, run: Callable = subprocess.run) -> None:
        self._bucket = bucket
        self._root = Path(root)
        self._run = run

    def _url(self, prefix: str) -> str:
        return f"s3://{self._bucket}/{prefix}"

    def _aws(self, *args: str) -> str:
        try:
            done = self._run(["aws", *args], capture_output=True, text=True, timeout=TIMEOUT_SECONDS)
        except FileNotFoundError:
            raise ReinventError("the aws command is not installed") from None
        except subprocess.TimeoutExpired:
            raise ReinventError(f"aws {args[0]} {args[1]} timed out after {TIMEOUT_SECONDS} seconds") from None
        except OSError as error:
            raise ReinventError(f"aws {args[0]} {args[1]} could not run: {type(error).__name__}") from None
        if done.returncode != 0:
            detail = (done.stderr or "").strip().splitlines()
            reason = detail[0].replace(self._bucket, "the content bucket")[:200] if detail else "no message"
            raise ReinventError(f"aws {args[0]} {args[1]} failed (exit {done.returncode}): {reason}")
        return done.stdout or ""

    def list(self, prefix: str) -> list[str]:
        out = self._aws("s3api", "list-objects-v2", "--bucket", self._bucket, "--prefix", prefix, "--output", "json")
        if not out.strip() or out.strip() == "null":
            return []
        contents = json.loads(out).get("Contents") or []
        return sorted(item["Key"] for item in contents if not item["Key"].endswith("/"))

    def pull(self, prefix: str, *, only: list[str] | None = None) -> None:
        target = self._root / prefix
        if prefix.endswith("/"):
            target.mkdir(parents=True, exist_ok=True)
            # Without --exact-timestamps a download skips a file of the same size unless the local copy is
            # the newer one, so a changed file of the same size would stay as it was on a machine that has it.
            command = ["s3", "sync", self._url(prefix), str(target) + "/", "--only-show-errors", "--exact-timestamps"]
            if only:
                command += ["--exclude", "*"]
                for pattern in only:
                    command += ["--include", pattern]
            self._aws(*command)
            return
        if prefix not in self.list(prefix):
            return  # a file that is not in the bucket yet is not an error
        target.parent.mkdir(parents=True, exist_ok=True)
        self._aws("s3", "cp", self._url(prefix), str(target), "--only-show-errors")

    def push(self, prefix: str, *, delete: bool = False, exclude: list[str] | None = None) -> None:
        source = self._root / prefix
        cache = ["--cache-control", PUBLIC_CACHE] if prefix.startswith("public/") else []
        if prefix.endswith("/"):
            if not source.is_dir():
                raise ReinventError(f"nothing to upload: {prefix} is missing locally")
            command = ["s3", "sync", str(source) + "/", self._url(prefix), "--only-show-errors", *TEMP_EXCLUDES]
            for pattern in exclude or []:
                command += ["--exclude", pattern]
            if delete:
                command.append("--delete")
            self._aws(*command, *cache)
            return
        if not source.is_file():
            raise ReinventError(f"nothing to upload: {prefix} is missing locally")
        self._aws("s3", "cp", str(source), self._url(prefix), "--only-show-errors", *cache)
