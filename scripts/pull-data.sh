#!/usr/bin/env bash
# Brings the private folders and the images of the bucket to a machine that does not have them,
# so that `build` keeps the generated text. Nothing is deleted locally.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${DATA_DIR:-$ROOT/data}"
BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"

# The cluster refreshes the 2026 data; these are what it publishes.
for pair in raw:raw work:work public/img:public/img public/data/2026:public/data/2026 public/data/whatsnew/2026:public/data/whatsnew/2026; do
  remote="${pair%%:*}"
  local_path="${pair##*:}"
  mkdir -p "$DATA/$local_path"
  aws s3 sync "s3://$BUCKET/$remote/" "$DATA/$local_path/" --only-show-errors
  echo "$local_path: $(find "$DATA/$local_path" -type f | wc -l) files"
done

# Single files. One that the bucket does not have yet is skipped.
for key in public/data/whatsnew/2026.json public/data/status.json; do
  if aws s3api head-object --bucket "$BUCKET" --key "$key" >/dev/null 2>&1; then
    mkdir -p "$(dirname "$DATA/$key")"
    aws s3 cp "s3://$BUCKET/$key" "$DATA/$key" --only-show-errors
    echo "$key: downloaded"
  else
    echo "$key: not in the bucket yet"
  fi
done
