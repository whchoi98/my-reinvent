import json
from types import SimpleNamespace

import pytest

from reinvent.errors import ReinventError
from reinvent.mirror import AwsCliMirror

BUCKET = "secret-content-bucket"


class FakeRun:
    def __init__(self, listing=None, returncode=0, stderr=""):
        self.calls = []
        self.listing = listing or {}
        self.returncode = returncode
        self.stderr = stderr

    def __call__(self, command, **kwargs):
        self.calls.append(command)
        stdout = ""
        if command[1:3] == ["s3api", "list-objects-v2"]:
            prefix = command[command.index("--prefix") + 1]
            keys = [key for key in self.listing if key.startswith(prefix)]
            stdout = json.dumps({"Contents": [{"Key": key} for key in keys]}) if keys else ""
        return SimpleNamespace(returncode=self.returncode, stdout=stdout, stderr=self.stderr)


def mirror(tmp_path, run):
    return AwsCliMirror(BUCKET, tmp_path, run=run)


def test_pull_of_a_folder_syncs_it_down_and_creates_the_local_folder(tmp_path):
    run = FakeRun()
    mirror(tmp_path, run).pull("work/insights/2026/")
    assert run.calls == [[
        "aws", "s3", "sync", f"s3://{BUCKET}/work/insights/2026/", str(tmp_path / "work/insights/2026") + "/", "--only-show-errors",
        "--exact-timestamps",  # without it a changed file of the same size is not downloaded over an older local one
    ]]
    assert (tmp_path / "work/insights/2026").is_dir()


def test_pull_with_only_picks_just_those_files(tmp_path):
    run = FakeRun()
    mirror(tmp_path, run).pull("raw/catalog/2026/", only=["sessions-2026-11-18.json"])
    assert run.calls[0][-6:] == ["--only-show-errors", "--exact-timestamps", "--exclude", "*", "--include", "sessions-2026-11-18.json"]


def test_pull_of_a_file_copies_it_when_it_exists(tmp_path):
    run = FakeRun(listing={"public/data/status.json": 1})
    mirror(tmp_path, run).pull("public/data/status.json")
    assert run.calls[-1] == [
        "aws", "s3", "cp", f"s3://{BUCKET}/public/data/status.json", str(tmp_path / "public/data/status.json"), "--only-show-errors",
    ]


def test_pull_of_a_missing_file_is_not_an_error(tmp_path):
    run = FakeRun(listing={"public/data/status.json.bak": 1})  # a longer name must not count
    mirror(tmp_path, run).pull("public/data/status.json")
    assert all(call[2] != "cp" for call in run.calls)


def test_list_returns_sorted_keys_and_an_empty_list_for_nothing(tmp_path):
    run = FakeRun(listing={"raw/catalog/2026/b.json": 1, "raw/catalog/2026/a.json": 1, "raw/catalog/2026/": 1})
    assert mirror(tmp_path, run).list("raw/catalog/2026/") == ["raw/catalog/2026/a.json", "raw/catalog/2026/b.json"]
    assert run.calls[0] == ["aws", "s3api", "list-objects-v2", "--bucket", BUCKET, "--prefix", "raw/catalog/2026/", "--output", "json"]
    assert mirror(tmp_path, FakeRun()).list("nothing/") == []


def test_push_of_a_private_folder_has_no_cache_header_and_skips_temporary_files(tmp_path):
    (tmp_path / "work/abstract/2026").mkdir(parents=True)
    run = FakeRun()
    mirror(tmp_path, run).push("work/abstract/2026/")
    call = run.calls[0]
    assert call[:5] == ["aws", "s3", "sync", str(tmp_path / "work/abstract/2026") + "/", f"s3://{BUCKET}/work/abstract/2026/"]
    assert "--cache-control" not in call and "--delete" not in call
    assert call[call.index("--exclude") : call.index("--exclude") + 4] == ["--exclude", "*.tmp-*", "--exclude", ".tmp-*"]


def test_push_of_public_data_sets_the_cache_header_and_honours_delete_and_exclude(tmp_path):
    (tmp_path / "public/data/2026").mkdir(parents=True)
    run = FakeRun()
    mirror(tmp_path, run).push("public/data/2026/", delete=True, exclude=["captions-needed.txt"])
    call = run.calls[0]
    assert "--delete" in call
    assert call[call.index("--cache-control") + 1] == "public, max-age=300"
    assert "captions-needed.txt" in call and call[call.index("captions-needed.txt") - 1] == "--exclude"


def test_push_of_a_file_copies_it(tmp_path):
    (tmp_path / "public/data").mkdir(parents=True)
    (tmp_path / "public/data/status.json").write_text("{}")
    run = FakeRun()
    mirror(tmp_path, run).push("public/data/status.json")
    assert run.calls[0] == [
        "aws", "s3", "cp", str(tmp_path / "public/data/status.json"), f"s3://{BUCKET}/public/data/status.json",
        "--only-show-errors", "--cache-control", "public, max-age=300",
    ]


def test_push_of_something_that_is_not_there_is_an_error(tmp_path):
    run = FakeRun()
    with pytest.raises(ReinventError):
        mirror(tmp_path, run).push("work/abstract/2026/")
    with pytest.raises(ReinventError):
        mirror(tmp_path, run).push("public/data/status.json")
    assert run.calls == []


def test_a_failing_command_raises_without_the_bucket_name(tmp_path):
    run = FakeRun(returncode=1, stderr=f"fatal error: Unable to locate s3://{BUCKET}/raw/x\nsecond line")
    with pytest.raises(ReinventError) as caught:
        mirror(tmp_path, run).pull("raw/whatsnew/")
    assert BUCKET not in str(caught.value)
    assert "the content bucket" in str(caught.value)
    assert "exit 1" in str(caught.value)


def test_a_missing_aws_executable_is_a_reinvent_error(tmp_path):
    def run(command, **kwargs):
        raise FileNotFoundError("aws")

    with pytest.raises(ReinventError, match="aws"):
        mirror(tmp_path, run).list("raw/")


def test_a_timeout_is_a_reinvent_error_and_the_call_has_a_limit(tmp_path):
    import subprocess

    seen = {}

    def run(command, **kwargs):
        seen.update(kwargs)
        raise subprocess.TimeoutExpired(command, 900)

    with pytest.raises(ReinventError, match="timed out") as caught:
        mirror(tmp_path, run).list("raw/")
    assert seen["timeout"] == 900 and BUCKET not in str(caught.value)


def test_any_other_os_error_is_a_reinvent_error_without_the_bucket_name(tmp_path):
    def run(command, **kwargs):
        raise PermissionError(f"cannot run for {BUCKET}")

    with pytest.raises(ReinventError, match="could not run") as caught:
        mirror(tmp_path, run).list("raw/")
    assert BUCKET not in str(caught.value)
