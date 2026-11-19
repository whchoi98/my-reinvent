#!/usr/bin/env bash
# Renders the refresh job's manifests with the values that are not committed, then shows, diffs
# or applies them. Also fills the job's secret and starts a one-off run.
#   k8s/pipeline/install.sh render | diff | apply | put-secret | run-now
# run-now refuses within 90 minutes before a scheduled start; FORCE=1 skips that check.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${1:-render}"

export CLUSTER_NAME="${CLUSTER_NAME:-ow-on-gpu}"
export KUBECONFIG="${KUBECONFIG:-$ROOT/.kubeconfig}"

# The CronJob's schedule and time limit in pipeline.yaml: minute 5 of hours 0, 6, 12 and 18 UTC, 90 minutes at most.
SCHEDULED_HOURS="0 6 12 18"
SCHEDULED_MINUTE=5
RUN_LIMIT=5400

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

# concurrencyPolicy: Forbid does not see a Job made by hand, so a manual run that is still going at a
# scheduled start would run beside the scheduled one. Refuse to start one less than RUN_LIMIT seconds
# before the next scheduled start, unless FORCE=1. The time comes from `date -u +%s`.
refuse_near_schedule() {
  if [ "${FORCE:-}" = "1" ]; then
    return 0
  fi
  local now day_second hour start next="" left
  now="$(date -u +%s)"
  case "$now" in
    '' | *[!0-9]*)
      echo "cannot read the current time from date -u +%s" >&2
      exit 1
      ;;
  esac
  day_second=$((now % 86400))
  for hour in $SCHEDULED_HOURS; do
    start=$((hour * 3600 + SCHEDULED_MINUTE * 60))
    if [ "$start" -ge "$day_second" ]; then
      next="$start"
      break
    fi
  done
  if [ -z "$next" ]; then  # after the last start of the day: the first one of tomorrow
    next=$((${SCHEDULED_HOURS%% *} * 3600 + SCHEDULED_MINUTE * 60 + 86400))
  fi
  left=$((next - day_second))
  if [ "$left" -lt "$RUN_LIMIT" ]; then
    local at=$((next % 86400)) free=$(((next + RUN_LIMIT) % 86400))
    printf '다음 예약 실행이 UTC %02d:%02d에 시작합니다(%d분 남음). 지금 시작하면 예약 실행과 겹칠 수 있어 시작하지 않습니다.\n' \
      $((at / 3600)) $((at % 3600 / 60)) $(((left + 59) / 60)) >&2
    printf '예약 실행은 시작하고 90분 안에 끝나므로 UTC %02d:%02d 뒤에 다시 실행하세요. 겹치지 않는다고 확신할 때만 FORCE=1을 붙입니다.\n' \
      $((free / 3600)) $((free % 3600 / 60)) >&2
    exit 1
  fi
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
    refuse_near_schedule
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
