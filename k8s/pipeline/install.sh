#!/usr/bin/env bash
# Renders the refresh job's manifests with the values that are not committed, then shows, diffs
# or applies them. Also fills the job's secret and starts a one-off run.
#   k8s/pipeline/install.sh render | diff | apply | put-secret | run-now
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${1:-render}"

export CLUSTER_NAME="${CLUSTER_NAME:-ow-on-gpu}"
export KUBECONFIG="${KUBECONFIG:-$ROOT/.kubeconfig}"

if ! command -v terraform >/dev/null 2>&1; then
  echo "terraform is not installed or not on PATH" >&2
  exit 1
fi

read_output() {
  local dir="$1" name="$2" value err
  err="$(mktemp)"
  if ! value="$(terraform -chdir="$ROOT/infra/terraform/$dir" output -raw "$name" 2>"$err")" || [ -z "$value" ]; then
    echo "cannot read the output $name of infra/terraform/$dir (apply infra/terraform/base and infra/terraform/pipeline first): $(tr '\n' ' ' <"$err")" >&2
    rm -f "$err"
    exit 1
  fi
  rm -f "$err"
  printf '%s' "$value"
}

render() {
  if [ ! -s "$HERE/.image" ]; then
    echo "k8s/pipeline/.image is missing: run scripts/build-pipeline.sh first" >&2
    exit 1
  fi
  PIPELINE_IMAGE="$(cat "$HERE/.image")"
  CONTENT_BUCKET="$(read_output base content_bucket)"
  PIPELINE_SECRET="$(read_output pipeline pipeline_secret_name)"
  export PIPELINE_IMAGE CONTENT_BUCKET PIPELINE_SECRET
  kubectl kustomize "$HERE" | envsubst '$PIPELINE_IMAGE $CONTENT_BUCKET $PIPELINE_SECRET'
}

# The cluster is shared and other kubeconfigs exist on this machine: refuse to act on another one.
require_cluster() {
  local context
  context="$(kubectl config current-context)"
  case "$context" in
    */"$CLUSTER_NAME") ;;
    *)
      echo "the current kubectl context is not the cluster $CLUSTER_NAME: refusing to continue" >&2
      exit 1
      ;;
  esac
}

# Reads the two local files and puts the three values into the secret. The value goes through
# a shell variable and a pipe only: not to the screen, a file or an argument list.
put_secret() {
  set +x
  local dir name json
  dir="${REINVENT_CONFIG_DIR:-$HOME/.config/my-reinvent}"
  name="$(read_output pipeline pipeline_secret_name)"
  json="$(python3 -c '
import json, sys
from pathlib import Path

directory = Path(sys.argv[1])
key_file = directory / "youtube_api_key"
catalog_file = directory / "catalog.json"
if not key_file.is_file():
    sys.exit("missing file: youtube_api_key")
if not catalog_file.is_file():
    sys.exit("missing file: catalog.json")
key = key_file.read_text(encoding="utf-8").strip()
try:
    entry = json.loads(catalog_file.read_text(encoding="utf-8")).get("2026") or {}
except ValueError:
    sys.exit("catalog.json is not valid JSON")
profile = str(entry.get("api_profile_id", "")).strip()
widget = str(entry.get("widget_id", "")).strip()
missing = [label for label, value in (("youtube_api_key", key), ("catalog.json api_profile_id for 2026", profile), ("catalog.json widget_id for 2026", widget)) if not value]
if missing:
    sys.exit("empty value: " + ", ".join(missing))
sys.stdout.write(json.dumps({"youtube_api_key": key, "catalog_api_profile_id": profile, "catalog_widget_id": widget}))
' "$dir")" || exit 1
  printf '%s' "$json" \
    | aws secretsmanager put-secret-value --region "${AWS_REGION:-ap-northeast-2}" --secret-id "$name" --secret-string file:///dev/stdin --output text --query VersionId >/dev/null
  echo "the pipeline secret is updated"
}

case "$MODE" in
  render)
    render
    ;;
  diff)
    require_cluster
    # kubectl diff exits with 1 when it finds differences; anything above 1 is a real error.
    status=0
    render | kubectl diff -f - || status=$?
    if [ "$status" -gt 1 ]; then
      exit "$status"
    fi
    ;;
  apply)
    require_cluster
    # The namespace belongs to k8s/web; this folder only adds the job to it.
    kubectl get namespace reinvent >/dev/null 2>&1 || {
      echo "the namespace reinvent does not exist: run k8s/web/install.sh apply first" >&2
      exit 1
    }
    render | kubectl apply -f -
    ;;
  put-secret)
    put_secret
    ;;
  run-now)
    require_cluster
    # Two refreshes at once would write the same files: wait for the running one.
    running="$(kubectl -n reinvent get jobs -o jsonpath='{range .items[*]}{.metadata.name} {.status.active}{"\n"}{end}' |
      awk '$1 ~ /^refresh-/ && $2 + 0 > 0 { print $1; exit }')"
    if [ -n "$running" ]; then
      echo "the job $running is still running: wait for it to finish" >&2
      exit 1
    fi
    kubectl -n reinvent create job --from=cronjob/refresh "refresh-manual-$(date -u +%Y%m%d%H%M%S)"
    ;;
  *)
    echo "usage: $0 render|diff|apply|put-secret|run-now" >&2
    exit 2
    ;;
esac
