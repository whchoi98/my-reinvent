import json
import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
INSTALL = ROOT / "k8s" / "pipeline" / "install.sh"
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
    + """case "$1 $2" in
  "secretsmanager put-secret-value") cat > "$FAKE_STDIN_DIR/aws-put.stdin";;
  "secretsmanager get-secret-value")
    if [ -n "${FAKE_SECRET_FAIL:-}" ]; then echo "AccessDenied for ${FAKE_SECRET_FAIL}" >&2; exit 254; fi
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
    }
    for name in ("FAKE_CONTEXT", "FAKE_SECRET_FAIL", "FAKE_SECRET_JSON", "FAKE_DIFF_STATUS"):
        env.pop(name, None)
    return {"env": env, "log": log, "stdin": stdin_dir, "config": config, "tmp": tmp_path}


def run(sandbox, *args, script=INSTALL, **extra_env):
    env = {**sandbox["env"], **extra_env}
    return subprocess.run(["bash", str(script), *args], env=env, capture_output=True, text=True, encoding="utf-8")


def calls(sandbox):
    return [line for line in sandbox["log"].read_text().splitlines() if line]


@pytest.fixture
def image_file():
    path = ROOT / "k8s" / "pipeline" / ".image"
    existed = path.exists()
    backup = path.read_text() if existed else None
    path.write_text("registry.example/pipeline:tag1\n")
    yield path
    if existed:
        path.write_text(backup)
    else:
        path.unlink()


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
    path = ROOT / "k8s" / "pipeline" / ".image"
    assert not path.exists()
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
    create = lines[1].split()
    assert create[:5] == ["kubectl", "-n", "reinvent", "create", "job"]
    assert create[5] == "--from=cronjob/refresh"
    assert create[6].startswith("refresh-manual-")
    assert len(create) == 7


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


def test_entrypoint_fails_without_a_value_when_the_secret_cannot_be_read(sandbox):
    result = entrypoint(sandbox, FAKE_SECRET_FAIL="detail-from-aws")
    assert result.returncode == 1
    assert "cannot read the pipeline secret" in result.stderr
    assert "detail-from-aws" not in result.stdout + result.stderr
    assert not (sandbox["stdin"] / "python.env").exists()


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
