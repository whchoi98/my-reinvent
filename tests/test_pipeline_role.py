"""The job's role and the job's paths must agree: every upload is allowed, nothing more is written.

infra/terraform/pipeline/main.tf is read as text: the lists in its locals block and the Resource lists
of the read statement, with ${local.refresh_year} filled in.
"""
import re
from fnmatch import fnmatchcase
from pathlib import Path

import pytest

from reinvent import refresh

MAIN = Path(__file__).resolve().parents[1] / "infra" / "terraform" / "pipeline" / "main.tf"
TEXT = MAIN.read_text()
YEAR = 2026


def resolved(text: str) -> str:
    year = re.search(r"^\s*refresh_year\s*=\s*(\d{4})\s*$", TEXT, re.MULTILINE).group(1)
    return text.replace("${local.refresh_year}", year).replace("${local.bucket_arn}/", "")


def local_list(name: str) -> list[str]:
    body = re.search(rf"^\s*{name}\s*=\s*\[(.*?)\]", TEXT, re.MULTILINE | re.DOTALL).group(1)
    return [resolved(item) for item in re.findall(r'"([^"]+)"', body)]


def statement(sid: str) -> str:
    """The text of one policy statement, from its Sid to the closing brace of the statement."""
    start = re.search(rf'Sid\s*=\s*"{sid}"', TEXT).start()
    return TEXT[start:TEXT.index("\n      },", start)]


def resource_list(sid: str) -> list[str]:
    body = re.search(r"Resource\s*=\s*\[(.*?)\]", statement(sid), re.DOTALL).group(1)
    return [resolved(item) for item in re.findall(r'"([^"]+)"', body)]


PUTS = local_list("job_writes")
DELETES = local_list("job_deletes")
READS = resource_list("ReadContent")
LISTS = [resolved(item) for item in re.findall(r'"([^"]+)"', re.search(r'"s3:prefix"\s*=\s*\[(.*?)\]', statement("ListContent")).group(1))]


def covered(path: str, patterns: list[str]) -> bool:
    """A file path must match a pattern; a folder (ending in "/") must have its files matched."""
    sample = path + "deep/file.json" if path.endswith("/") else path
    return any(fnmatchcase(sample, pattern) for pattern in patterns)


class ListingMirror:
    def list(self, prefix):
        return [f"{prefix}sessions-2026-11-18.json"]


def test_the_put_statement_lists_exactly_the_2026_paths():
    assert PUTS == [
        "raw/whatsnew/2026.json", "raw/catalog/2026/*", "raw/youtube/2026/*",
        "work/whatsnew/2026.json", "work/insights/2026/*", "work/abstract/2026/*", "work/rejected/insights/2026/*",
        "public/data/2026/*", "public/data/whatsnew/2026.json", "public/data/whatsnew/2026/*", "public/data/status.json",
    ]
    write = statement("WriteContent")
    assert '"s3:PutObject"' in write and '"s3:AbortMultipartUpload"' in write  # the same prefixes for both
    assert "local.job_writes" in write and "local.job_deletes" in statement("DeleteStale2026Content")


@pytest.mark.parametrize("name", refresh.ORDER)
def test_every_upload_of_a_step_is_allowed(name):
    for prefix, options in refresh.pushes(name, YEAR):
        assert covered(prefix, PUTS), f"{prefix} is not covered by a put prefix"
        if options.get("delete"):
            assert covered(prefix, DELETES), f"{prefix} deletes but is not covered by a delete prefix"
        assert any(fnmatchcase(prefix, pattern) for pattern in LISTS), f"{prefix} cannot be listed"


def test_the_status_file_and_the_caption_list_are_allowed():
    for path in (refresh.STATUS_KEY, f"public/data/{YEAR}/captions-needed.txt"):
        assert covered(path, PUTS) and covered(path, READS)


def test_only_the_2026_public_folders_can_be_deleted():
    assert DELETES == ["public/data/2026/*", "public/data/whatsnew/2026/*"]
    deleting = [prefix for name in refresh.ORDER for prefix, options in refresh.pushes(name, YEAR) if options.get("delete")]
    assert sorted(deleting) == ["public/data/2026/", "public/data/whatsnew/2026/"]


@pytest.mark.parametrize("name", refresh.ORDER)
def test_every_download_of_a_step_is_allowed(name):
    for prefix, _ in refresh.pull_plan(name, YEAR, ListingMirror()):
        assert covered(prefix, READS), f"{prefix} is not covered by a read prefix"
        assert any(fnmatchcase(prefix, pattern) for pattern in LISTS), f"{prefix} cannot be listed"
    assert covered(refresh.STATUS_KEY, READS)


def test_nothing_of_2025_or_the_images_can_be_written():
    for path in ("public/data/2025/index.ko.json", "public/data/whatsnew/2025.json", "public/data/whatsnew/2025/index.json",
                 "public/img/2026/x.jpg", "raw/whatsnew/2025.json", "work/insights/2025/a.json", "work/detail/2026/k.json"):
        assert not covered(path, PUTS), path
        assert not covered(path, DELETES), path
