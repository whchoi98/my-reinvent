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

case "$MODE" in
  render)
    render
    ;;
  diff)
    # kubectl diff exits with 1 when it finds differences; anything above 1 is a real error.
    status=0
    render | kubectl diff -f - || status=$?
    if [ "$status" -gt 1 ]; then
      exit "$status"
    fi
    ;;
  apply)
    render | kubectl apply -f -
    kubectl -n reinvent rollout status deploy/web --timeout=600s
    ;;
  *)
    echo "usage: $0 render|diff|apply" >&2
    exit 2
    ;;
esac
