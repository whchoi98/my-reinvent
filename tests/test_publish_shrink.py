import fnmatch
import json
import os
import shlex
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "publish-data.sh"
BUCKET = "fake-content-bucket"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")

FAKE_TERRAFORM = f"""#!/usr/bin/env bash
echo "{BUCKET}"
"""

# Logs every call; `s3 cp s3://<bucket>/<key> -` prints the object from $FAKE_BUCKET.
FAKE_AWS = """#!/usr/bin/env bash
printf '%q ' "$@" >> "$AWS_LOG"
printf '\\n' >> "$AWS_LOG"
if [ "$1 $2" = "s3 cp" ]; then
  if [ -n "${FAKE_AWS_FAIL:-}" ]; then
    echo "Could not connect to the endpoint URL: \\"https://${3#s3://}\\"" >&2
    exit 255
  fi
  key="${3#s3://*/}"
  if [ -f "$FAKE_BUCKET/$key" ]; then
    cat "$FAKE_BUCKET/$key"
  else
    echo "fatal error: An error occurred (404) when calling the HeadObject operation: Key \\"$key\\" does not exist" >&2
    exit 1
  fi
fi
"""


def news(count, insights):
    return {"items": [{"id": f"n-{n}", "title": {"ko": "새 기능 출시", "en": "Launch"}, "insight": n < insights}
                      for n in range(count)]}


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")


@pytest.fixture
def publish(tmp_path):
    data, bucket, bin_dir = tmp_path / "data", tmp_path / "bucket", tmp_path / "bin"
    public = data / "public" / "data"
    for year in (2025, 2026):
        for lang in ("ko", "en"):
            write(public / f"{year}/index.{lang}.json", {"sessions": [{"key": "k", "oneLine": "한 줄 소개"}]})
            write(public / f"{year}/labels.{lang}.json", {})
        write(public / f"whatsnew/{year}.json", news(10, 10))
        write(public / f"whatsnew/{year}/index.json", {"months": []})
        write(bucket / f"public/data/whatsnew/{year}.json", news(10, 10))
    bin_dir.mkdir()
    for name, body in (("aws", FAKE_AWS), ("terraform", FAKE_TERRAFORM)):
        (bin_dir / name).write_text(body)
        (bin_dir / name).chmod(0o755 | stat.S_IEXEC)
    log = tmp_path / "aws.log"

    def run(**env):
        log.write_text("")
        result = subprocess.run(
            ["bash", str(SCRIPT)], capture_output=True, text=True, encoding="utf-8",
            env={**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "DATA_DIR": str(data),
                 "FAKE_BUCKET": str(bucket), "AWS_LOG": str(log),
                 # The guard about a newer bucket has its own tests (test_publish_script.py); it is skipped here
                 # so that every lookup in these tests is the comparison of What's New.
                 "ALLOW_STALE": "1", **env},
        )
        calls = [shlex.split(line) for line in log.read_text().splitlines()]
        return result, calls

    return public, bucket, run


def syncs(calls):
    return [call for call in calls if call[:2] == ["s3", "sync"]]


def test_equal_numbers_publish(publish):
    _, _, run = publish
    result, calls = run()
    assert result.returncode == 0, result.stderr
    assert [call[:3] for call in calls[:2]] == [["s3", "cp", f"s3://{BUCKET}/public/data/whatsnew/2025.json"],
                                                ["s3", "cp", f"s3://{BUCKET}/public/data/whatsnew/2026.json"]]
    assert syncs(calls)


@pytest.mark.parametrize("local, ok", [
    (news(9, 9), True),  # 90% is still fine
    (news(8, 8), False),  # fewer items
    (news(10, 8), False),  # as many items, fewer insights
])
def test_a_smaller_local_whats_new_stops_before_any_upload(publish, local, ok):
    public, _, run = publish
    write(public / "whatsnew/2026.json", local)
    result, calls = run()
    if ok:
        assert result.returncode == 0, result.stderr
        return
    assert result.returncode == 1
    count, insights = len(local["items"]), sum(item["insight"] for item in local["items"])
    assert f"local {count} items, {insights} with an insight; published 10 items, 10 with an insight" in result.stderr
    assert "ALLOW_SHRINK=1" in result.stderr
    assert syncs(calls) == []


def test_allow_shrink_publishes_anyway(publish):
    public, _, run = publish
    write(public / "whatsnew/2026.json", news(2, 0))
    result, calls = run(ALLOW_SHRINK="1")
    assert result.returncode == 0, result.stderr
    assert syncs(calls)


def test_nothing_in_the_bucket_publishes(publish):
    _, bucket, run = publish
    shutil.rmtree(bucket)
    result, calls = run()
    assert result.returncode == 0, result.stderr
    assert syncs(calls)


def test_a_failing_lookup_stops_without_naming_the_bucket(publish):
    _, _, run = publish
    result, calls = run(FAKE_AWS_FAIL="1")
    assert result.returncode == 1
    assert "could not read the published" in result.stderr
    assert BUCKET not in result.stdout + result.stderr
    assert syncs(calls) == []


def test_details_go_up_before_the_lists_that_point_at_them(publish):
    _, _, run = publish
    result, calls = run()
    assert result.returncode == 0, result.stderr
    public_syncs = [call for call in syncs(calls) if call[3] == f"s3://{BUCKET}/public/"]
    assert len(public_syncs) == 2
    first, second = public_syncs
    assert "--delete" not in first and "--delete" in second
    for call in public_syncs:
        assert call[call.index("--cache-control") + 1] == "public, max-age=300"
        assert "img/*" in [call[n + 1] for n, arg in enumerate(call) if arg == "--exclude"]
    # The CLI matches a pattern against the whole path and its * crosses "/", as fnmatch does.
    held_back = [first[n + 1] for n, arg in enumerate(first) if arg == "--exclude"]

    def excluded(path):
        return any(fnmatch.fnmatch(path, pattern) for pattern in held_back)

    for listing in ("data/2026/index.ko.json", "data/2025/index.en.json", "data/whatsnew/2026.json",
                    "data/whatsnew/2025/index.json", "data/whatsnew/2025/months/2025-12.json"):
        assert excluded(listing), listing
    for detail in ("data/whatsnew/2025/items/launch-a.json", "data/2026/sessions/2026-KEY002.json",
                   "data/2026/labels.ko.json", "index.html"):
        assert not excluded(detail), detail
