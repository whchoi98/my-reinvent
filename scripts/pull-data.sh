#!/usr/bin/env bash
# Brings the private folders and the images of the bucket to a machine that does not have them,
# so that `build` keeps the generated text. Nothing is deleted locally.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${DATA_DIR:-$ROOT/data}"
BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"

for pair in raw:raw work:work public/img:public/img; do
  remote="${pair%%:*}"
  local_path="${pair##*:}"
  mkdir -p "$DATA/$local_path"
  aws s3 sync "s3://$BUCKET/$remote/" "$DATA/$local_path/" --only-show-errors
  echo "$local_path: $(find "$DATA/$local_path" -type f | wc -l) files"
done
