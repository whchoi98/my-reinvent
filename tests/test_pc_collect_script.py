import os
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

import pytest

KIT = Path(__file__).resolve().parents[1] / "tools" / "pc-captions"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("zip") is None, reason="needs bash and zip"
)

FAKE_YT_DLP = """#!/usr/bin/env bash
if [ "${1:-}" = "--help" ]; then echo "    --js-runtimes RUNTIME[:PATH]"; exit 0; fi
while [ $# -gt 0 ]; do
  case "$1" in
    -a) list="$2"; shift 2;;
    -o) template="$2"; shift 2;;
    *) shift;;
  esac
done
out="${template%%/*}"
status=0
while IFS= read -r url; do
  id="${url##*v=}"
  case "$id" in
    *FAIL*) echo "WARNING: $id: Sign in to confirm you are not a bot" >&2; status=1;;
    *) echo '{"events":[{"segs":[{"utf8":"hello"}]}]}' > "$out/$id.en.json3";;
  esac
done < "$list"
exit $status
"""


@pytest.fixture
def kit(tmp_path):
    work = tmp_path / "kit"
    work.mkdir()
    shutil.copy(KIT / "collect.sh", work / "collect.sh")
    ids = ["AAAAAAAAAA1", "-BBBBBBBBB2", "CCCFAILCCC3", "DDDDDDDDD_4"]
    listing = "\r\n".join(f"https://www.youtube.com/watch?v={video_id}" for video_id in ids)
    (work / "video-urls-2025.txt").write_bytes(listing.encode())
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    fake = bin_dir / "yt-dlp"
    fake.write_text(FAKE_YT_DLP)
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}

    def run(*args):
        return subprocess.run(
            ["bash", str(work / "collect.sh"), *args], env=env, capture_output=True, text=True, encoding="utf-8"
        )

    return work, run


def captured(work):
    return sorted(path.name for path in (work / "captions").glob("*.json3"))


def test_limit_then_resume_then_zip(kit):
    work, run = kit
    first = run("2")
    assert first.returncode == 0
    assert "자막을 받은 영상: 2 / 4" in first.stdout
    assert captured(work) == ["-BBBBBBBBB2.en.json3", "AAAAAAAAAA1.en.json3"]

    second = run()
    assert second.returncode == 0
    assert "자막을 받을 영상: 2개 (전체 4개)" in second.stdout
    assert "자막을 받은 영상: 3 / 4" in second.stdout
    assert "아직 못 받은 영상이 있습니다" in second.stdout
    with zipfile.ZipFile(work / "captions-2025.zip") as archive:
        names = sorted(Path(name).name for name in archive.namelist())
    assert names == ["-BBBBBBBBB2.en.json3", "AAAAAAAAAA1.en.json3", "DDDDDDDDD_4.en.json3"]


def test_rejects_a_count_that_is_not_a_number(kit):
    _, run = kit
    result = run("abc")
    assert result.returncode == 1
    assert "개수는 숫자로" in result.stderr


def test_the_url_list_covers_every_2025_video():
    lines = (KIT / "video-urls-2025.txt").read_text().split()
    assert len(lines) == len(set(lines)) == 1027
    assert all(line.startswith("https://www.youtube.com/watch?v=") and len(line.split("v=")[1]) == 11 for line in lines)


# ---- 2026: pending list from the site, upload with the AWS CLI, schedule ----

FAKE_CURL = """#!/usr/bin/env bash
echo "curl $*" >> "$FAKE_LOG"
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2;;
    --max-time) shift 2;;
    -*) shift;;
    *) url="$1"; shift;;
  esac
done
if [ -n "${FAKE_CURL_FAILS:-}" ]; then echo "curl: (22) The requested URL returned error: 404" >&2; exit 22; fi
cat "$FAKE_LIST" > "$out"
"""

FAKE_AWS = """#!/usr/bin/env bash
echo "aws $*" >> "$FAKE_LOG"
if [ -n "${FAKE_AWS_FAILS:-}" ]; then echo "An error occurred for secret-bucket-name" >&2; exit 255; fi
exit 0
"""

FAKE_CRONTAB = """#!/usr/bin/env bash
echo "crontab $*" >> "$FAKE_LOG"
if [ "${1:-}" = "-l" ]; then
  if [ -f "$FAKE_CRON" ]; then cat "$FAKE_CRON"; exit 0; fi
  echo "no crontab for tester" >&2; exit 1
fi
cat > "$FAKE_CRON"
"""

SITE = "https://site.example"
LIST_2026 = "https://www.youtube.com/watch?v=EEEEEEEEE15\nhttps://www.youtube.com/watch?v=FFFFFFFFF16\n"


def executable(path, text):
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


@pytest.fixture
def kit26(tmp_path):
    work = tmp_path / "kit"
    work.mkdir()
    for name in ("collect.sh", "schedule.sh"):
        shutil.copy(KIT / name, work / name)
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    executable(bin_dir / "yt-dlp", FAKE_YT_DLP)
    executable(bin_dir / "curl", FAKE_CURL)
    executable(bin_dir / "crontab", FAKE_CRONTAB)
    log = tmp_path / "calls.log"
    log.write_text("")
    served = tmp_path / "served.txt"
    served.write_text(LIST_2026)
    env = {
        **os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "FAKE_LOG": str(log),
        "FAKE_LIST": str(served), "FAKE_CRON": str(tmp_path / "cron.txt"), "YEAR": "2026", "SITE": SITE,
    }
    for name in ("BUCKET", "FAKE_CURL_FAILS", "FAKE_AWS_FAILS"):
        env.pop(name, None)

    def run(*args, script="collect.sh", **extra):
        values = {**env, **extra}
        values = {key: value for key, value in values.items() if value is not None}
        return subprocess.run(
            ["bash", str(work / script), *args], env=values, capture_output=True, text=True, encoding="utf-8"
        )

    def with_aws():
        executable(bin_dir / "aws", FAKE_AWS)

    return work, run, log, served, with_aws


def calls(log):
    return log.read_text().splitlines()


def test_2026_downloads_the_list_and_makes_a_zip_without_aws(kit26):
    work, run, log, _, _ = kit26
    result = run()
    assert result.returncode == 0
    assert f"curl -fsS --max-time 30 -o video-urls-2026.txt.tmp {SITE}/data/2026/captions-needed.txt" in calls(log)
    assert (work / "video-urls-2026.txt").read_text() == LIST_2026
    assert not (work / "video-urls-2026.txt.tmp").exists()
    assert "자막을 받을 영상: 2개 (전체 2개)" in result.stdout
    assert "aws 명령이나 버킷 이름이 없어 올리지 않습니다" in result.stdout
    assert sorted(path.name for path in (work / "captions-2026").glob("*.json3")) == [
        "EEEEEEEEE15.en.json3", "FFFFFFFFF16.en.json3",
    ]
    assert "결과 파일: " in result.stdout and result.stdout.strip().splitlines()[-1].endswith("captions-2026.zip")
    with zipfile.ZipFile(work / "captions-2026.zip") as archive:
        assert len(archive.namelist()) == 2


def test_2026_accepts_a_trailing_slash_and_reads_site_txt(kit26):
    work, run, log, _, _ = kit26
    (work / "site.txt").write_bytes(b"https://file.example/\r\n")
    result = run(SITE=None)
    assert result.returncode == 0
    assert "https://file.example/data/2026/captions-needed.txt" in log.read_text()
    assert "//data/" not in log.read_text()


@pytest.mark.parametrize("site", ["http://site.example", "ftp://site.example", "site.example", "http://localhost.evil.com"])
def test_2026_rejects_an_address_that_is_not_https(kit26, site):
    _, run, log, _, _ = kit26
    result = run(SITE=site)
    assert result.returncode == 1
    assert "https://로 시작" in result.stderr
    assert calls(log) == []


def test_2026_allows_a_local_http_address_for_tests(kit26):
    _, run, _, _, _ = kit26
    assert run(SITE="http://127.0.0.1:8000/").returncode == 0
    assert run(SITE="http://localhost").returncode == 0


def test_2026_without_a_site_address_stops_with_guidance(kit26):
    _, run, log, _, _ = kit26
    result = run(SITE=None)
    assert result.returncode == 1
    assert "사이트 주소가 없습니다" in result.stderr
    assert calls(log) == []


def test_2026_missing_list_exits_zero_and_cleans_up(kit26):
    work, run, _, _, _ = kit26
    result = run(FAKE_CURL_FAILS="1")
    assert result.returncode == 0
    assert "목록을 받지 못했습니다. 영상이 아직 없거나 주소가 틀렸습니다." in result.stdout
    assert not (work / "video-urls-2026.txt.tmp").exists()
    assert not (work / "video-urls-2026.txt").exists()


def test_2026_empty_list_has_nothing_to_do(kit26):
    work, run, log, served, with_aws = kit26
    with_aws()
    served.write_text("")
    result = run(BUCKET="secret-bucket-name")
    assert result.returncode == 0
    assert "새로 받을 영상이 없습니다." in result.stdout
    assert not any(line.startswith("aws ") for line in calls(log))
    assert not (work / "captions-2026.zip").exists()


def test_2026_uploads_with_aws_and_skips_the_zip(kit26):
    work, run, log, _, with_aws = kit26
    with_aws()
    result = run(BUCKET="secret-bucket-name")
    assert result.returncode == 0
    assert (
        'aws s3 sync captions-2026/ s3://secret-bucket-name/inbox/captions/2026/ --exclude * --include *.json3 --only-show-errors'
        in calls(log)
    )
    assert "자막을 올렸습니다. 폴더의 자막 파일: 2개" in result.stdout
    assert not (work / "captions-2026.zip").exists()
    assert "secret-bucket-name" not in result.stdout + result.stderr


def test_2026_reads_the_bucket_from_bucket_txt(kit26):
    work, run, log, _, with_aws = kit26
    with_aws()
    (work / "bucket.txt").write_bytes(b"file-bucket\r\nignored\n")
    result = run()
    assert "s3://file-bucket/inbox/captions/2026/" in log.read_text()
    assert "file-bucket" not in result.stdout + result.stderr


def test_2026_makes_a_zip_when_the_upload_fails(kit26):
    work, run, _, _, with_aws = kit26
    with_aws()
    result = run(BUCKET="secret-bucket-name", FAKE_AWS_FAILS="1")
    assert result.returncode == 0
    assert "올리지 못했습니다" in result.stdout
    assert "secret-bucket-name" not in result.stdout + result.stderr
    assert (work / "captions-2026.zip").exists()
    assert "결과 파일: " in result.stdout


def test_2026_makes_a_zip_when_there_is_no_bucket_name(kit26):
    work, run, log, _, with_aws = kit26
    with_aws()
    result = run()
    assert "aws 명령이나 버킷 이름이 없어 올리지 않습니다" in result.stdout
    assert not any(line.startswith("aws ") for line in calls(log))
    assert (work / "captions-2026.zip").exists()


def test_2026_skips_videos_that_already_have_a_caption(kit26):
    work, run, _, _, with_aws = kit26
    with_aws()
    folder = work / "captions-2026"
    folder.mkdir()
    (folder / "EEEEEEEEE15.en.json3").write_text("{}")
    result = run(BUCKET="b")
    assert "자막을 받을 영상: 1개 (전체 2개)" in result.stdout


def test_an_unknown_year_is_refused(kit26):
    _, run, _, _, _ = kit26
    result = run(YEAR="2024")
    assert result.returncode == 1
    assert "YEAR는 2025 또는 2026" in result.stderr


def cron_lines(work_dir):
    return (work_dir.parent / "cron.txt").read_text().splitlines() if (work_dir.parent / "cron.txt").exists() else []


def test_schedule_installs_one_line_and_is_idempotent(kit26):
    work, run, _, _, _ = kit26
    other = "30 1 * * * echo keep me"
    (work.parent / "cron.txt").write_text(other + "\n")
    first = run("install", script="schedule.sh")
    assert first.returncode == 0
    second = run("install", script="schedule.sh")
    assert "이미 예약되어 있습니다." in second.stdout
    lines = cron_lines(work)
    assert lines[0] == other
    assert lines[1:] == [f'0 */6 * * * YEAR=2026 "{work}/collect.sh" >> "{work}/collect.log" 2>&1 # my-reinvent captions']
    status = run("status", script="schedule.sh")
    assert status.stdout.strip() == lines[1]


def test_schedule_works_without_an_existing_crontab_and_removes_only_its_line(kit26):
    work, run, _, _, _ = kit26
    assert run("status", script="schedule.sh").stdout.strip() == "예약이 없습니다."
    assert run("remove", script="schedule.sh").stdout.strip() == "예약이 없습니다."
    assert run("install", script="schedule.sh").returncode == 0
    (work.parent / "cron.txt").write_text("5 5 * * * keep\n" + (work.parent / "cron.txt").read_text())
    removed = run("remove", script="schedule.sh")
    assert removed.returncode == 0
    assert cron_lines(work) == ["5 5 * * * keep"]
    assert run("status", script="schedule.sh").stdout.strip() == "예약이 없습니다."


def test_schedule_refuses_a_folder_path_that_would_break_the_line(tmp_path, kit26):
    _, run, log, _, _ = kit26
    odd = tmp_path / "100%folder"
    odd.mkdir()
    shutil.copy(KIT / "schedule.sh", odd / "schedule.sh")
    result = subprocess.run(
        ["bash", str(odd / "schedule.sh"), "install"], env={**os.environ, "PATH": f"{tmp_path / 'bin'}{os.pathsep}{os.environ['PATH']}", "FAKE_LOG": str(log), "FAKE_CRON": str(tmp_path / "cron.txt")},
        capture_output=True, text=True, encoding="utf-8",
    )
    assert result.returncode == 1
    assert "예약할 수 없습니다" in result.stderr
    assert calls(log) == []


def test_schedule_rejects_an_unknown_action(kit26):
    _, run, _, _, _ = kit26
    assert run("bogus", script="schedule.sh").returncode == 1
