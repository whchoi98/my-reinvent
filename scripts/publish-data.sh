#!/usr/bin/env bash
# Uploads the local data mirror to the content bucket.
# public/ is what CloudFront serves; raw/ stays private.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/data"

# A sync with --delete from an empty folder would wipe the published site.
for required in public/data/2026/index.ko.json public/data/2025/index.ko.json; do
  if [ ! -s "$DATA/$required" ]; then
    echo "data/$required is missing: run the build commands first" >&2
    exit 1
  fi
done

BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"

aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" \
  --delete --cache-control "public, max-age=300" --only-show-errors
aws s3 sync "$DATA/raw/" "s3://$BUCKET/raw/" --only-show-errors

echo "published $(find "$DATA/public" -type f | wc -l) public files and $(find "$DATA/raw" -type f | wc -l) raw files"
