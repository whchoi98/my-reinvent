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
  --exclude "img/*" --delete --cache-control "public, max-age=300" --only-show-errors
if [ -d "$DATA/public/img" ]; then
  aws s3 sync "$DATA/public/img/" "s3://$BUCKET/public/img/" \
    --delete --cache-control "public, max-age=86400" --only-show-errors
fi
for private in raw work; do
  if [ -d "$DATA/$private" ]; then
    aws s3 sync "$DATA/$private/" "s3://$BUCKET/$private/" --only-show-errors
  fi
done

echo "published $(find "$DATA/public" -type f | wc -l) public files"
