#!/usr/bin/env bash
# Builds the refresh job image on this machine and pushes it to ECR.
# The machine is arm64, so the image is arm64, like the nodes it runs on.
# The image reference is written to k8s/pipeline/.image, which git does not track.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REGION="${AWS_REGION:-ap-northeast-2}"

if [ "$(uname -m)" != "aarch64" ] && [ "$(uname -m)" != "arm64" ]; then
  echo "this machine is not arm64: build on an arm64 machine" >&2
  exit 1
fi

REPOSITORY="$(terraform -chdir="$ROOT/infra/terraform/pipeline" output -raw repository_url)"
TAG="$(date -u +%Y%m%d-%H%M%S)"

docker build -f "$ROOT/Dockerfile.pipeline" -t "$REPOSITORY:$TAG" "$ROOT"
aws ecr get-login-password --region "$REGION" |
  docker login --username AWS --password-stdin "${REPOSITORY%%/*}" >/dev/null
docker push --quiet "$REPOSITORY:$TAG" >/dev/null
printf '%s\n' "$REPOSITORY:$TAG" >"$ROOT/k8s/pipeline/.image"
echo "pushed image tag $TAG"
