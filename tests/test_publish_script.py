import json
import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None or shutil.which("python3") is None, reason="needs bash and python3")

# Logs every call. The bucket holds the files of $FAKE_BUCKET (a folder); a key it lacks makes cp and head-object fail.
FAKE_AWS = """#!/usr/bin/env bash
echo "aws $*" >> "$FAKE_LOG"
case "$1 $2" in
  "s3 cp")
    key="${3#s3://*/}"
    if [ -f "$FAKE_BUCKET/$key" ]; then cp "$FAKE_BUCKET/$key" "$4"; exit 0; fi
    echo "An error occurred (404)" >&2; exit 1;;
  "s3api head-object")
    while [ $# -gt 0 ]; do [ "$1" = "--key" ] && key="$2"; shift; done
    [ -f "$FAKE_BUCKET/$key" ] && exit 0 || exit 254;;
esac
exit 0
"""
FAKE_TERRAFORM = "#!/usr/bin/env bash\necho test-bucket\n"

LOCAL_STATUS = {"updatedAt": "2026-11-19T00:05:41+00:00", "steps": {}}


def executable(path, text):
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


@pytest.fixture
def env(tmp_path):
    data = tmp_path / "data"
    for required in (
        "2026/index.ko.json", "2026/index.en.json", "2025/index.ko.json", "2025/index.en.json",
        "2026/labels.ko.json", "2026/labels.en.json", "2025/labels.ko.json", "2025/labels.en.json",
        "whatsnew/2026.json", "whatsnew/2025.json", "whatsnew/2026/index.json", "whatsnew/2025/index.json",
    ):
        target = data / "public/data" / required
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("{}")
    bucket = tmp_path / "bucket"
    (bucket / "public/data/whatsnew").mkdir(parents=True)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    executable(bin_dir / "aws", FAKE_AWS)
    executable(bin_dir / "terraform", FAKE_TERRAFORM)
    log = tmp_path / "aws.log"
    log.write_text("")
    values = {
        **os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "DATA_DIR": str(data),
        "FAKE_LOG": str(log), "FAKE_BUCKET": str(bucket), "ALLOW_ENGLISH_ONLY": "1",
    }
    values.pop("ALLOW_STALE", None)

    def run(script, **extra):
        return subprocess.run(
            ["bash", str(SCRIPTS / script)], env={**values, **extra}, capture_output=True, text=True, encoding="utf-8"
        )

    return data, bucket, log, run


def set_status(folder, updated_at):
    path = folder / "public/data/status.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"updatedAt": updated_at, "steps": {}}))


def uploads(log):
    return [line for line in log.read_text().splitlines() if line.startswith("aws s3 sync")]


def test_publishes_when_neither_side_has_a_status_file(env):
    data, bucket, log, run = env
    result = run("publish-data.sh")
    assert result.returncode == 0, result.stderr
    assert uploads(log)


def test_publishes_when_only_the_bucket_has_none(env):
    data, bucket, log, run = env
    set_status(data, "2026-11-19T00:05:41+00:00")
    assert run("publish-data.sh").returncode == 0
    assert uploads(log)


def test_publishes_when_only_the_bucket_has_one_and_the_mirror_has_none(env):
    data, bucket, log, run = env
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    assert run("publish-data.sh").returncode == 0


def test_publishes_when_the_mirror_is_as_new_or_newer(env):
    data, bucket, log, run = env
    set_status(data, "2026-11-19T06:05:41+00:00")
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    assert run("publish-data.sh").returncode == 0
    set_status(bucket, "2026-11-18T06:05:41+00:00")
    assert run("publish-data.sh").returncode == 0


def test_stops_when_the_bucket_holds_newer_data_and_uploads_nothing(env):
    data, bucket, log, run = env
    set_status(data, "2026-11-19T00:05:41+00:00")
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    result = run("publish-data.sh")
    assert result.returncode == 1
    assert "scripts/pull-data.sh" in result.stderr and "클러스터가 더 새 자료" in result.stderr
    assert uploads(log) == []


def test_allow_stale_goes_ahead_anyway(env):
    data, bucket, log, run = env
    set_status(data, "2026-11-19T00:05:41+00:00")
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    assert run("publish-data.sh", ALLOW_STALE="1").returncode == 0
    assert uploads(log)


def test_times_in_other_offsets_are_compared_as_instants(env):
    data, bucket, log, run = env
    set_status(data, "2026-11-19T09:00:00+09:00")  # 00:00 UTC
    set_status(bucket, "2026-11-19T00:30:00+00:00")
    assert run("publish-data.sh").returncode == 1


def test_pull_downloads_the_2026_folders_and_files_the_cluster_writes(env):
    data, bucket, log, run = env
    (bucket / "public/data/whatsnew/2026.json").write_text("{}")
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    result = run("pull-data.sh")
    assert result.returncode == 0, result.stderr
    lines = log.read_text()
    assert "s3://test-bucket/public/data/2026/" in lines
    assert "s3://test-bucket/public/data/whatsnew/2026/" in lines
    assert (data / "public/data/status.json").is_file() and (data / "public/data/whatsnew/2026.json").is_file()


def test_pull_works_when_the_bucket_has_no_status_file_yet(env):
    data, bucket, log, run = env
    result = run("pull-data.sh")
    assert result.returncode == 0, result.stderr
    assert "not in the bucket yet" in result.stdout
    assert not (data / "public/data/status.json").exists()
