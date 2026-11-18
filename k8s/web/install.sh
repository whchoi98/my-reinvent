#!/usr/bin/env bash
# Renders the manifests with the values that are not committed, then shows, diffs or applies them.
#   k8s/web/install.sh render | diff | apply
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE="${1:-render}"

export CLUSTER_NAME="${CLUSTER_NAME:-ow-on-gpu}"
export KUBECONFIG="${KUBECONFIG:-$ROOT/.kubeconfig}"

if [ ! -s "$HERE/.image" ]; then
  echo "k8s/web/.image is missing: run scripts/build-web.sh first" >&2
  exit 1
fi
WEB_IMAGE="$(cat "$HERE/.image")"
export WEB_IMAGE

# Names of the assistant's table and of the content bucket come from Terraform outputs.
if ! command -v terraform >/dev/null 2>&1; then
  echo "terraform is not installed or not on PATH" >&2
  exit 1
fi

read_output() {
  local dir="$1" name="$2" value err
  err="$(mktemp)"
  if ! value="$(terraform -chdir="$ROOT/infra/terraform/$dir" output -raw "$name" 2>"$err")" || [ -z "$value" ]; then
    echo "cannot read the output $name of infra/terraform/$dir (apply infra/terraform/base and infra/terraform/chat first): $(tr '\n' ' ' <"$err")" >&2
    rm -f "$err"
    exit 1
  fi
  rm -f "$err"
  printf '%s' "$value"
}
CHAT_TABLE="$(read_output chat chat_table)"
CONTENT_BUCKET="$(read_output base content_bucket)"
export CHAT_TABLE CONTENT_BUCKET

render() {
  kubectl kustomize "$HERE" | envsubst '$WEB_IMAGE $CLUSTER_NAME $CHAT_TABLE $CONTENT_BUCKET'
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
    # A first install has no namespace yet; the Secret below needs it.
    # Only when it is missing: applying a bare namespace over the existing one would drop its labels for a moment.
    kubectl get namespace reinvent >/dev/null 2>&1 || kubectl create namespace reinvent
    # The hash secret goes straight from Terraform into a Secret; it is never echoed or rendered.
    read_output chat chat_hash_secret \
      | kubectl -n reinvent create secret generic web-chat --from-file=hashSecret=/dev/stdin --dry-run=client -o yaml \
      | kubectl apply -f -
    render | kubectl apply -f -
    kubectl -n reinvent rollout status deploy/web --timeout=600s
    ;;
  *)
    echo "usage: $0 render|diff|apply" >&2
    exit 2
    ;;
esac
