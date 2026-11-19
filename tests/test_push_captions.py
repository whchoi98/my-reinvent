import os
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "push-captions.sh"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None or shutil.which("python3") is None, reason="needs bash and python3")

# The fake aws records the call and copies what it would upload, so the test can see the staged files.
FAKE_AWS = """#!/usr/bin/env bash
echo "aws $*" >> "$FAKE_LOG"
if [ -n "${FAKE_AWS_FAILS:-}" ]; then exit 255; fi
mkdir -p "$FAKE_UPLOADED" && cp "$3"* "$FAKE_UPLOADED"/
echo "$3" > "$FAKE_LOG.stage"
"""
FAKE_TERRAFORM = "#!/usr/bin/env bash\necho \"terraform $*\" >> \"$FAKE_LOG\"\necho secret-bucket-name\n"


def executable(path, text):
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


@pytest.fixture
def push(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    executable(bin_dir / "aws", FAKE_AWS)
    executable(bin_dir / "terraform", FAKE_TERRAFORM)
    log = tmp_path / "calls.log"
    log.write_text("")
    uploaded = tmp_path / "uploaded"
    env = {
        **os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "FAKE_LOG": str(log),
        "FAKE_UPLOADED": str(uploaded),
    }

    def run(*args, **extra):
        return subprocess.run(
            ["bash", str(SCRIPT), *args], env={**env, **extra}, capture_output=True, text=True, encoding="utf-8"
        )

    return run, log, uploaded, tmp_path


def make_zip(path, names):
    with zipfile.ZipFile(path, "w") as archive:
        for name in names:
            archive.writestr(name, "{}")


def test_a_zip_uploads_only_json3_files_flattened(push):
    run, log, uploaded, tmp = push
    bundle = tmp / "captions-2026.zip"
    make_zip(bundle, ["A1.en.json3", "sub/B2.en.json3", "../escape.json3", "notes.txt", "dir/"])
    result = run(str(bundle))
    assert result.returncode == 0
    assert sorted(path.name for path in uploaded.iterdir()) == ["A1.en.json3", "B2.en.json3", "escape.json3"]
    assert not (tmp.parent / "escape.json3").exists()
    assert "uploaded 3 caption files for 2026" in result.stdout
    assert "secret-bucket-name" not in result.stdout + result.stderr
    sync = [line for line in log.read_text().splitlines() if line.startswith("aws ")]
    assert len(sync) == 1
    assert sync[0].endswith(" s3://secret-bucket-name/inbox/captions/2026/ --exclude * --include *.json3 --only-show-errors")
    assert "terraform -chdir=" in log.read_text() and "output -raw content_bucket" in log.read_text()


def test_a_folder_uploads_its_json3_files_and_the_year_can_be_given(push):
    run, log, uploaded, tmp = push
    folder = tmp / "caps"
    (folder / "nested").mkdir(parents=True)
    (folder / "A1.en.json3").write_text("{}")
    (folder / "nested" / "B2.en.json3").write_text("{}")
    (folder / "skip.txt").write_text("x")
    result = run(str(folder), "2025")
    assert result.returncode == 0
    assert sorted(path.name for path in uploaded.iterdir()) == ["A1.en.json3", "B2.en.json3"]
    assert "s3://secret-bucket-name/inbox/captions/2025/" in log.read_text()


def test_the_temporary_folder_is_removed(push):
    run, log, _, tmp = push
    bundle = tmp / "c.zip"
    make_zip(bundle, ["A1.en.json3"])
    run(str(bundle))
    stage = Path((Path(str(log) + ".stage")).read_text().strip().removeprefix("").split()[0])
    assert not stage.exists()


def test_nothing_to_upload_fails_without_calling_aws(push):
    run, log, _, tmp = push
    bundle = tmp / "empty.zip"
    make_zip(bundle, ["notes.txt"])
    result = run(str(bundle))
    assert result.returncode == 1
    assert "no .json3 caption files" in result.stderr
    assert "aws " not in log.read_text()


def test_bad_arguments(push):
    run, _, _, tmp = push
    assert run().returncode == 1
    assert run(str(tmp / "missing.zip")).returncode == 1
    bundle = tmp / "c.zip"
    make_zip(bundle, ["A1.en.json3"])
    assert run(str(bundle), "20x6").returncode == 1


def test_an_upload_failure_is_reported_and_leaves_no_temp_folder(push):
    run, _, _, tmp = push
    bundle = tmp / "c.zip"
    make_zip(bundle, ["A1.en.json3"])
    result = run(str(bundle), FAKE_AWS_FAILS="1")
    assert result.returncode != 0
    assert "uploaded" not in result.stdout
