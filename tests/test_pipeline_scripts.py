import json
import os
import re
import shutil
import stat
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PIPELINE_DIR = ROOT / "k8s" / "pipeline"
ENTRYPOINT = ROOT / "scripts" / "refresh-entrypoint.sh"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("envsubst") is None or shutil.which("python3") is None,
    reason="needs bash, envsubst and python3",
)

KEY = "AIzaFAKE-key-value-0001"
PROFILE = "profile-value-0002"
WIDGET = "widget-value-0003"

FAKE_LOG = 'echo "$(basename "$0") $*" >> "$FAKE_LOG"\n'

FAKE_KUBECTL = (
    "#!/usr/bin/env bash\n"
    + FAKE_LOG
    + """case "$1" in
  config) echo "${FAKE_CONTEXT:-arn:aws:eks:xx:000000000000:cluster/ow-on-gpu}";;
  kustomize) cat <<'YAML'
image: ${PIPELINE_IMAGE}
bucket: ${CONTENT_BUCKET}
secret: ${PIPELINE_SECRET}
keep: ${SOMETHING_ELSE}
YAML
  ;;
  -n) if [ "$3" = "get" ]; then printf '%b' "${FAKE_JOBS:-}"; fi;;
  apply) cat > "$FAKE_STDIN_DIR/kubectl-$1.stdin";;
  diff) cat > "$FAKE_STDIN_DIR/kubectl-$1.stdin"; exit "${FAKE_DIFF_STATUS:-0}";;
esac
exit 0
"""
)

FAKE_TERRAFORM = (
    "#!/usr/bin/env bash\n"
    + FAKE_LOG
    + """name="${@: -1}"
case "$name" in
  content_bucket) printf 'bucket-from-base';;
  pipeline_secret_name) printf 'secret-from-pipeline';;
  *) echo "no such output" >&2; exit 1;;
esac
"""
)

FAKE_AWS = (
    "#!/usr/bin/env bash\n"
    + FAKE_LOG
    + """echo "AWS_DEFAULT_REGION=${AWS_DEFAULT_REGION-unset}" > "$FAKE_STDIN_DIR/aws.region"
env > "$FAKE_STDIN_DIR/aws.env"
if [ -n "${FAKE_AWS_FAIL:-}" ]; then echo "$FAKE_AWS_FAIL" >&2; exit 254; fi
case "$1 $2" in
  "secretsmanager put-secret-value") cat > "$FAKE_STDIN_DIR/aws-put.stdin";;
  "secretsmanager get-secret-value")
    printf '%s' "$FAKE_SECRET_JSON";;
esac
exit 0
"""
)

FAKE_PYTHON = """#!/usr/bin/env bash
echo "python $*" >> "$FAKE_LOG"
{
  echo "YOUTUBE_API_KEY=${YOUTUBE_API_KEY-unset}"
  echo "CATALOG_API_PROFILE_ID=${CATALOG_API_PROFILE_ID-unset}"
  echo "CATALOG_WIDGET_ID=${CATALOG_WIDGET_ID-unset}"
  echo "PIPELINE_SECRET=${PIPELINE_SECRET-unset}"
} > "$FAKE_STDIN_DIR/python.env"
"""


REAL_DATE = shutil.which("date")
# `date -u +%s` answers FAKE_NOW, so a test sets the clock; every other use goes to the real date.
FAKE_DATE = f"""#!/usr/bin/env bash
if [ "$*" = "-u +%s" ]; then echo "$FAKE_NOW"; exit 0; fi
exec {REAL_DATE} "$@"
"""


def utc(text: str) -> str:
    """Epoch seconds of an ISO time in UTC, as `date -u +%s` prints them."""
    return str(int(datetime.fromisoformat(text).replace(tzinfo=timezone.utc).timestamp()))


def make_executable(path: Path, text: str) -> None:
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


@pytest.fixture
def sandbox(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    make_executable(bin_dir / "kubectl", FAKE_KUBECTL)
    make_executable(bin_dir / "terraform", FAKE_TERRAFORM)
    make_executable(bin_dir / "aws", FAKE_AWS)
    make_executable(bin_dir / "python", FAKE_PYTHON)
    make_executable(bin_dir / "date", FAKE_DATE)
    stdin_dir = tmp_path / "stdin"
    stdin_dir.mkdir()
    config = tmp_path / "config"
    config.mkdir()
    (config / "youtube_api_key").write_text(KEY + "\n")
    (config / "catalog.json").write_text(
        json.dumps({"2026": {"api_profile_id": PROFILE, "widget_id": WIDGET}, "2025": {"api_profile_id": "x", "widget_id": "y"}})
    )
    log = tmp_path / "calls.log"
    log.write_text("")
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "FAKE_LOG": str(log),
        "FAKE_STDIN_DIR": str(stdin_dir),
        "REINVENT_CONFIG_DIR": str(config),
        "KUBECONFIG": str(tmp_path / "kubeconfig"),
        "FAKE_NOW": utc("2026-11-19T03:00:00"),  # far from a scheduled start, so run-now may go ahead
    }
    for name in ("AWS_REGION", "AWS_DEFAULT_REGION", "FAKE_JOBS", "FAKE_AWS_FAIL", "FAKE_CONTEXT", "FAKE_SECRET_JSON", "FAKE_DIFF_STATUS", "FORCE"):
        env.pop(name, None)
    # The script locates its manifests and the image file through its own folder: run a copy,
    # so no test touches the repository's k8s/ folder (where a deployed .image may exist).
    copy = tmp_path / "repo" / "k8s" / "pipeline"
    copy.mkdir(parents=True)
    for name in ("install.sh", "kustomization.yaml", "pipeline.yaml"):
        shutil.copy(PIPELINE_DIR / name, copy / name)
    return {"env": env, "log": log, "stdin": stdin_dir, "config": config, "tmp": tmp_path, "install": copy / "install.sh", "image": copy / ".image"}


def run(sandbox, *args, script=None, **extra_env):
    env = {**sandbox["env"], **extra_env}
    script = script or sandbox["install"]
    return subprocess.run(["bash", str(script), *args], env=env, capture_output=True, text=True, encoding="utf-8")


def calls(sandbox):
    return [line for line in sandbox["log"].read_text().splitlines() if line]


@pytest.fixture
def image_file(sandbox):
    sandbox["image"].write_text("registry.example/pipeline:tag1\n")
    return sandbox["image"]


def test_render_substitutes_only_the_three_values(sandbox, image_file):
    result = run(sandbox, "render")
    assert result.returncode == 0, result.stderr
    assert "image: registry.example/pipeline:tag1" in result.stdout
    assert "bucket: bucket-from-base" in result.stdout
    assert "secret: secret-from-pipeline" in result.stdout
    assert "keep: ${SOMETHING_ELSE}" in result.stdout
    outputs = [line for line in calls(sandbox) if line.startswith("terraform")]
    assert any("infra/terraform/base output -raw content_bucket" in line for line in outputs)
    assert any("infra/terraform/pipeline output -raw pipeline_secret_name" in line for line in outputs)
    assert not any("kubectl config" in line for line in calls(sandbox))


def test_render_without_image_stops(sandbox):
    assert not sandbox["image"].exists()
    result = run(sandbox, "render")
    assert result.returncode == 1
    assert "build-pipeline.sh" in result.stderr


def test_diff_checks_cluster_then_diffs_rendered_manifest(sandbox, image_file):
    result = run(sandbox, "diff", FAKE_DIFF_STATUS="1")
    assert result.returncode == 0
    lines = calls(sandbox)
    assert lines.index("kubectl config current-context") < lines.index("kubectl diff -f -")
    assert "secret: secret-from-pipeline" in (sandbox["stdin"] / "kubectl-diff.stdin").read_text()


def test_diff_reports_a_real_kubectl_error(sandbox, image_file):
    assert run(sandbox, "diff", FAKE_DIFF_STATUS="2").returncode == 2


def test_apply_checks_cluster_and_namespace_then_applies(sandbox, image_file):
    result = run(sandbox, "apply")
    assert result.returncode == 0, result.stderr
    lines = calls(sandbox)
    order = [
        lines.index("kubectl config current-context"),
        lines.index("kubectl get namespace reinvent"),
        lines.index("kubectl apply -f -"),
    ]
    assert order == sorted(order)
    assert "kubectl create namespace reinvent" not in lines
    assert "image: registry.example/pipeline:tag1" in (sandbox["stdin"] / "kubectl-apply.stdin").read_text()


@pytest.mark.parametrize("mode", ["diff", "apply", "run-now"])
def test_refuses_another_cluster(sandbox, image_file, mode):
    result = run(sandbox, mode, FAKE_CONTEXT="arn:aws:eks:xx:000000000000:cluster/other")
    assert result.returncode == 1
    assert "refusing to continue" in result.stderr
    assert not any(line.startswith(("kubectl apply", "kubectl diff", "kubectl -n")) for line in calls(sandbox))


def test_run_now_creates_a_job_from_the_cronjob(sandbox):
    result = run(sandbox, "run-now")
    assert result.returncode == 0, result.stderr
    lines = calls(sandbox)
    assert lines[0] == "kubectl config current-context"
    assert lines[1].startswith("kubectl -n reinvent get jobs")
    create = lines[2].split()
    assert create[:5] == ["kubectl", "-n", "reinvent", "create", "job"]
    assert create[5] == "--from=cronjob/refresh"
    assert create[6].startswith("refresh-manual-")
    assert len(create) == 7


def test_run_now_refuses_while_a_refresh_is_running(sandbox):
    result = run(sandbox, "run-now", FAKE_JOBS="refresh-29600000 1\nrefresh-manual-20261119000000 \n")
    assert result.returncode == 1
    assert "refresh-29600000" in result.stderr
    assert not any(" create job " in line for line in calls(sandbox))


def test_run_now_ignores_finished_and_unrelated_jobs(sandbox):
    result = run(sandbox, "run-now", FAKE_JOBS="refresh-29600000 \nrefresh-29500000 0\nother-job 1\n")
    assert result.returncode == 0, result.stderr
    assert any(" create job " in line for line in calls(sandbox))


def created(sandbox):
    return [line for line in calls(sandbox) if " create job " in line]


@pytest.mark.parametrize("now, minutes, start", [
    ("2026-11-19T04:35:01", 90, "06:05"),  # 5,399 seconds before 06:05
    ("2026-11-19T06:05:00", 0, "06:05"),  # the scheduled minute itself
    ("2026-11-19T23:00:00", 65, "00:05"),  # across midnight
])
def test_run_now_refuses_within_ninety_minutes_before_a_scheduled_start(sandbox, now, minutes, start):
    result = run(sandbox, "run-now", FAKE_NOW=utc(now))
    assert result.returncode == 1
    assert f"UTC {start}" in result.stderr and f"{minutes}분" in result.stderr
    assert "FORCE=1" in result.stderr
    assert created(sandbox) == []


@pytest.mark.parametrize("now", ["2026-11-19T04:35:00", "2026-11-19T22:35:00", "2026-11-19T06:05:01"])
def test_run_now_goes_ahead_ninety_minutes_or_more_before_a_scheduled_start(sandbox, now):
    result = run(sandbox, "run-now", FAKE_NOW=utc(now))
    assert result.returncode == 0, result.stderr
    assert len(created(sandbox)) == 1


def test_run_now_with_force_ignores_the_schedule_but_not_a_running_job(sandbox):
    inside = utc("2026-11-19T05:30:00")
    assert run(sandbox, "run-now", FAKE_NOW=inside, FORCE="1").returncode == 0
    assert len(created(sandbox)) == 1
    busy = run(sandbox, "run-now", FAKE_NOW=inside, FORCE="1", FAKE_JOBS="refresh-29600000 1\n")
    assert busy.returncode == 1 and "refresh-29600000" in busy.stderr


def test_run_now_says_when_it_can_run_again(sandbox):
    result = run(sandbox, "run-now", FAKE_NOW=utc("2026-11-19T17:00:00"))
    assert result.returncode == 1
    assert "UTC 18:05" in result.stderr and "UTC 19:35" in result.stderr


def test_the_schedule_that_run_now_assumes_is_the_one_in_the_manifest():
    manifest = (PIPELINE_DIR / "pipeline.yaml").read_text()
    script = (PIPELINE_DIR / "install.sh").read_text()
    assert 'schedule: "5 0,6,12,18 * * *"' in manifest
    assert 'timeZone: "Etc/UTC"' in manifest
    assert "activeDeadlineSeconds: 5400" in manifest
    assert 'SCHEDULED_HOURS="0 6 12 18"' in script and "SCHEDULED_MINUTE=5" in script and "RUN_LIMIT=5400" in script


def test_put_secret_sends_exactly_three_keys_and_prints_no_value(sandbox):
    result = run(sandbox, "put-secret")
    assert result.returncode == 0, result.stderr
    sent = json.loads((sandbox["stdin"] / "aws-put.stdin").read_text())
    assert sent == {"youtube_api_key": KEY, "catalog_api_profile_id": PROFILE, "catalog_widget_id": WIDGET}
    for value in (KEY, PROFILE, WIDGET):
        assert value not in result.stdout + result.stderr
        assert not any(value in line for line in calls(sandbox))
    put = [line for line in calls(sandbox) if line.startswith("aws secretsmanager put-secret-value")]
    assert len(put) == 1
    assert "--secret-id secret-from-pipeline" in put[0]
    assert "--secret-string file:///dev/stdin" in put[0]
    assert not any(line.startswith("kubectl") for line in calls(sandbox))
    assert "--region ap-northeast-2" in put[0]
    environment = (sandbox["stdin"] / "aws.env").read_text()
    for value in (KEY, PROFILE, WIDGET):
        assert value not in environment


def test_put_secret_fails_without_a_success_line_when_aws_fails(sandbox):
    result = run(sandbox, "put-secret", FAKE_AWS_FAIL="boom")
    assert result.returncode != 0
    assert "updated" not in result.stdout
    for value in (KEY, PROFILE, WIDGET):
        assert value not in result.stdout + result.stderr


@pytest.mark.parametrize(
    "remove, expected",
    [("youtube_api_key", "youtube_api_key"), ("catalog.json", "catalog.json")],
)
def test_put_secret_names_a_missing_file_and_sends_nothing(sandbox, remove, expected):
    (sandbox["config"] / remove).unlink()
    result = run(sandbox, "put-secret")
    assert result.returncode != 0
    assert expected in result.stderr
    assert not (sandbox["stdin"] / "aws-put.stdin").exists()
    assert not any(line.startswith("aws secretsmanager put-secret-value") for line in calls(sandbox))


def test_put_secret_names_an_empty_value_and_sends_nothing(sandbox):
    (sandbox["config"] / "catalog.json").write_text(json.dumps({"2026": {"api_profile_id": PROFILE, "widget_id": ""}}))
    result = run(sandbox, "put-secret")
    assert result.returncode != 0
    assert "widget_id" in result.stderr
    assert PROFILE not in result.stdout + result.stderr
    assert not (sandbox["stdin"] / "aws-put.stdin").exists()


SECRET_JSON = json.dumps({"youtube_api_key": KEY, "catalog_api_profile_id": PROFILE, "catalog_widget_id": WIDGET})


def entrypoint(sandbox, *args, **extra_env):
    env = {"PIPELINE_SECRET": "secret-from-pipeline", "FAKE_SECRET_JSON": SECRET_JSON, "DATA_DIR": "/data-test", **extra_env}
    return run(sandbox, *args, script=ENTRYPOINT, **env)


def test_entrypoint_exports_the_three_values_and_runs_refresh(sandbox):
    result = entrypoint(sandbox, "--steps", "whatsnew")
    assert result.returncode == 0, result.stderr
    seen = (sandbox["stdin"] / "python.env").read_text().splitlines()
    assert seen == [
        f"YOUTUBE_API_KEY={KEY}",
        f"CATALOG_API_PROFILE_ID={PROFILE}",
        f"CATALOG_WIDGET_ID={WIDGET}",
        "PIPELINE_SECRET=secret-from-pipeline",
    ]
    lines = calls(sandbox)
    assert "aws secretsmanager get-secret-value --secret-id secret-from-pipeline --query SecretString --output text" in lines
    assert "python -m reinvent --data-dir /data-test refresh --year 2026 --steps whatsnew" in lines
    for value in (KEY, PROFILE, WIDGET):
        assert value not in result.stdout + result.stderr


def test_entrypoint_uses_the_year_from_the_environment(sandbox):
    assert entrypoint(sandbox, REFRESH_YEAR="2027").returncode == 0
    assert "python -m reinvent --data-dir /data-test refresh --year 2027" in calls(sandbox)


def test_entrypoint_fails_with_the_kind_of_failure_and_no_identifiers(sandbox):
    message = (
        "An error occurred (AccessDenied) when calling the GetSecretValue operation: User: "
        "arn:aws:sts::123456789012:assumed-role/some-role/session is not authorized on 123456789012\nsecond line"
    )
    result = entrypoint(sandbox, FAKE_AWS_FAIL=message)
    assert result.returncode == 1
    assert "cannot read the pipeline secret" in result.stderr
    assert "AccessDenied" in result.stderr
    assert "arn:***" in result.stderr
    assert "123456789012" not in result.stderr + result.stdout
    assert "arn:aws" not in result.stderr
    assert "second line" not in result.stderr
    assert not (sandbox["stdin"] / "python.env").exists()


def test_entrypoint_cuts_a_long_failure_message(sandbox):
    result = entrypoint(sandbox, FAKE_AWS_FAIL="x" * 1000)
    assert result.returncode == 1
    assert "x" * 201 not in result.stderr


def test_entrypoint_gives_the_aws_cli_its_region(sandbox):
    assert entrypoint(sandbox, AWS_REGION="ap-northeast-2").returncode == 0
    assert (sandbox["stdin"] / "aws.region").read_text().strip() == "AWS_DEFAULT_REGION=ap-northeast-2"


def test_entrypoint_keeps_an_explicit_default_region(sandbox):
    assert entrypoint(sandbox, AWS_REGION="ap-northeast-2", AWS_DEFAULT_REGION="eu-west-1").returncode == 0
    assert (sandbox["stdin"] / "aws.region").read_text().strip() == "AWS_DEFAULT_REGION=eu-west-1"


@pytest.mark.parametrize("drop", ["youtube_api_key", "catalog_api_profile_id", "catalog_widget_id"])
def test_entrypoint_fails_naming_the_field_never_a_value(sandbox, drop):
    values = json.loads(SECRET_JSON)
    del values[drop]
    result = entrypoint(sandbox, FAKE_SECRET_JSON=json.dumps(values))
    assert result.returncode == 1
    assert drop in result.stderr
    for value in (KEY, PROFILE, WIDGET):
        assert value not in result.stdout + result.stderr
    assert not (sandbox["stdin"] / "python.env").exists()


def test_entrypoint_fails_when_the_secret_name_is_missing(sandbox):
    result = run(sandbox, script=ENTRYPOINT, FAKE_SECRET_JSON=SECRET_JSON, PIPELINE_SECRET="")
    assert result.returncode != 0
    assert not (sandbox["stdin"] / "python.env").exists()


def test_entrypoint_never_enables_tracing():
    text = ENTRYPOINT.read_text()
    assert "set -x" not in text
    assert "set +x" in text


def test_the_real_manifest_keeps_its_guards():
    text = (PIPELINE_DIR / "pipeline.yaml").read_text()
    assert sorted(set(re.findall(r"\$\{(\w+)\}", text))) == ["CONTENT_BUCKET", "PIPELINE_IMAGE", "PIPELINE_SECRET"]
    assert len(re.findall(r"\$\{", text)) == 3
    for line in (
        "name: AWS_REGION",
        "name: AWS_DEFAULT_REGION",
        "readOnlyRootFilesystem: true",
        "runAsNonRoot: true",
        "concurrencyPolicy: Forbid",
        "backoffLimit: 0",
        'karpenter.sh/do-not-disrupt: "true"',
    ):
        assert line in text
