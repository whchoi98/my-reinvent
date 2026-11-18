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
