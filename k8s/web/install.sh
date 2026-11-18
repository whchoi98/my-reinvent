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

render() {
  kubectl kustomize "$HERE" | envsubst '$WEB_IMAGE $CLUSTER_NAME'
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
    render | kubectl apply -f -
    kubectl -n reinvent rollout status deploy/web --timeout=600s
    ;;
  *)
    echo "usage: $0 render|diff|apply" >&2
    exit 2
    ;;
esac
