import json
import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None or shutil.which("python3") is None, reason="needs bash and python3")

# Logs every call. The bucket holds the files of $FAKE_BUCKET (a folder). A key it lacks fails with the 404 text of
# the real CLI; with FAKE_LOOKUP_FAILS set every lookup fails the way expired credentials do.
FAKE_AWS = """#!/usr/bin/env bash
echo "aws $*" >> "$FAKE_LOG"
lookup_fails() { echo "An error occurred (ExpiredToken) when calling the operation for test-bucket" >&2; exit 255; }
case "$1 $2" in
  "s3 cp")
    key="${3#s3://*/}"
    [ -n "${FAKE_LOOKUP_FAILS:-}" ] && lookup_fails
    if [ -f "$FAKE_BUCKET/$key" ]; then cp "$FAKE_BUCKET/$key" "$4"; exit 0; fi
    echo "fatal error: An error occurred (404) when calling the HeadObject operation: Key does not exist" >&2; exit 1;;
  "s3api head-object")
    while [ $# -gt 0 ]; do [ "$1" = "--key" ] && key="$2"; shift; done
    [ -n "${FAKE_LOOKUP_FAILS:-}" ] && lookup_fails
    [ -f "$FAKE_BUCKET/$key" ] && exit 0
    echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2; exit 254;;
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

    def run(script, *args, **extra):
        return subprocess.run(
            ["bash", str(SCRIPTS / script), *args], env={**values, **extra}, capture_output=True, text=True, encoding="utf-8"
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


def test_stops_when_only_the_bucket_has_a_status_file(env):
    data, bucket, log, run = env
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    result = run("publish-data.sh")
    assert result.returncode == 1
    assert "scripts/pull-data.sh" in result.stderr and uploads(log) == []
    assert run("publish-data.sh", ALLOW_STALE="1").returncode == 0


def test_a_failed_lookup_is_not_taken_for_a_missing_file(env):
    data, bucket, log, run = env
    result = run("publish-data.sh", FAKE_LOOKUP_FAILS="1")
    assert result.returncode == 1
    assert "조회가 실패했다" in result.stderr and "test-bucket" not in result.stderr
    assert uploads(log) == []
    # ALLOW_STALE skips this guard only: the comparison of What's New still needs the bucket and stops the script.
    forced = run("publish-data.sh", FAKE_LOOKUP_FAILS="1", ALLOW_STALE="1")
    assert forced.returncode == 1
    assert "조회가 실패했다" not in forced.stderr and "could not read the published What's New list" in forced.stderr
    assert "test-bucket" not in forced.stderr and uploads(log) == []


def test_the_files_the_cluster_owns_are_never_uploaded_or_deleted(env):
    data, bucket, log, run = env
    assert run("publish-data.sh").returncode == 0
    public = [line for line in uploads(log) if "s3://test-bucket/public/ " in line + " " and "public/img" not in line]
    # Two uploads of public/: the files lists point to, then everything with --delete. Neither touches the cluster's files.
    assert len(public) == 2
    for line in public:
        assert "--exclude data/status.json" in line and "--exclude data/2026/captions-needed.txt" in line
    assert "--delete" not in public[0] and "--delete" in public[1]


def test_both_guards_look_at_the_bucket_before_anything_is_uploaded(env):
    data, bucket, log, run = env
    assert run("publish-data.sh").returncode == 0
    calls = log.read_text().splitlines()
    first_upload = next(index for index, line in enumerate(calls) if line.startswith("aws s3 sync"))
    lookups = [line.split()[3].split("/public/data/")[1] for line in calls[:first_upload] if line.startswith("aws s3 cp")]
    assert lookups == ["status.json", "whatsnew/2025.json", "whatsnew/2026.json"]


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


def test_pull_takes_a_changed_file_even_when_its_size_is_the_same(env):
    # By default `aws s3 sync` to a folder skips a file of the same size unless the local copy is the newer one,
    # so an index whose count went from 450 to 451 stayed at 450 here after the cluster's first refresh.
    data, bucket, log, run = env
    assert run("pull-data.sh").returncode == 0
    syncs = uploads(log)
    assert syncs and all("--exact-timestamps" in line for line in syncs)


def test_only_the_two_2026_public_folders_are_mirrored_with_delete(env):
    data, bucket, log, run = env
    assert run("pull-data.sh").returncode == 0
    syncs = uploads(log)
    deleting = [line for line in syncs if "--delete" in line]
    assert len(syncs) == 5 and len(deleting) == 2
    assert all(("s3://test-bucket/public/data/2026/" in line) or ("s3://test-bucket/public/data/whatsnew/2026/" in line) for line in deleting)


def test_pull_stops_when_a_lookup_fails_instead_of_skipping(env):
    data, bucket, log, run = env
    result = run("pull-data.sh", FAKE_LOOKUP_FAILS="1")
    assert result.returncode == 1 and "조회가 실패했다" in result.stderr


def test_pull_works_when_the_bucket_has_no_status_file_yet(env):
    data, bucket, log, run = env
    result = run("pull-data.sh")
    assert result.returncode == 0, result.stderr
    assert "not in the bucket yet" in result.stdout
    assert not (data / "public/data/status.json").exists()


CLUSTER_FOLDERS = (
    "raw/catalog/2026/", "raw/youtube/2026/", "work/insights/2026/", "work/abstract/2026/", "work/rejected/insights/2026/",
    "public/data/2026/", "public/data/whatsnew/2026/",
)
CLUSTER_FILES = ("raw/whatsnew/2026.json", "work/whatsnew/2026.json", "public/data/whatsnew/2026.json", "public/data/status.json")


def test_pull_for_the_cluster_takes_only_what_the_job_writes(env):
    # Before a publish this machine needs the job's latest 2026 files, and nothing else: a plain pull puts the
    # bucket's older raw/ and work/ files over the 2025 files made here and not published yet.
    data, bucket, log, run = env
    for key in CLUSTER_FILES:
        (bucket / key).parent.mkdir(parents=True, exist_ok=True)
        (bucket / key).write_text("{}")
    result = run("pull-data.sh", "--cluster")
    assert result.returncode == 0, result.stderr
    syncs = uploads(log)
    assert len(syncs) == len(CLUSTER_FOLDERS)
    for folder in CLUSTER_FOLDERS:
        assert any(f"s3://test-bucket/{folder} " in line for line in syncs), folder
    assert all("--exact-timestamps" in line for line in syncs)
    deleting = [line for line in syncs if "--delete" in line]
    assert len(deleting) == 2 and all("public/data/" in line for line in deleting)
    for key in CLUSTER_FILES:
        assert (data / key).is_file(), key
    assert "2025" not in log.read_text()


def test_pull_refuses_an_argument_it_does_not_know(env):
    data, bucket, log, run = env
    result = run("pull-data.sh", "--everything")
    assert result.returncode == 2 and "--cluster" in result.stderr
    assert log.read_text() == ""


def test_the_stale_warning_names_the_pull_that_keeps_local_2025_work(env):
    data, bucket, log, run = env
    set_status(bucket, "2026-11-19T06:05:41+00:00")
    result = run("publish-data.sh")
    assert result.returncode == 1 and "scripts/pull-data.sh --cluster" in result.stderr
