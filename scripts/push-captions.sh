#!/usr/bin/env bash
# Uploads caption files collected on a PC to the bucket's inbox, where the cluster picks them up.
# Usage: scripts/push-captions.sh <zip or folder> [year]   (year defaults to 2026)
# Only *.json3 files go up. Zip members are flattened to their base names.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-}"
YEAR="${2:-2026}"

if [ -z "$SRC" ]; then
  echo "usage: scripts/push-captions.sh <zip or folder> [year]" >&2
  exit 1
fi
if ! [[ "$YEAR" =~ ^[0-9]{4}$ ]]; then
  echo "year must be exactly four digits, for example 2026" >&2
  exit 1
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

if [ -d "$SRC" ]; then
  find "$SRC" -type f -name '*.json3' -exec cp {} "$STAGE"/ \;
elif [ -f "$SRC" ]; then
  python3 - "$SRC" "$STAGE" <<'PY'
import os, sys, zipfile

src, stage = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src) as archive:
    for member in archive.infolist():
        name = os.path.basename(member.filename.replace("\\", "/"))
        if member.is_dir() or not name.endswith(".json3") or name in ("", ".", ".."):
            continue
        with archive.open(member) as source, open(os.path.join(stage, name), "wb") as target:
            target.write(source.read())
PY
else
  echo "$SRC is not a file or folder" >&2
  exit 1
fi

COUNT="$(find "$STAGE" -maxdepth 1 -type f -name '*.json3' | wc -l | tr -d ' ')"
if [ "$COUNT" -eq 0 ]; then
  echo "no .json3 caption files found in $SRC" >&2
  exit 1
fi

BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"
# The CLI's own error text can name the bucket, so it is not shown.
if ! aws s3 sync "$STAGE/" "s3://$BUCKET/inbox/captions/$YEAR/" --exclude "*" --include "*.json3" --only-show-errors >/dev/null 2>&1; then
  echo "올리지 못했습니다. 자격 증명과 네트워크를 확인한 뒤 다시 실행하세요." >&2
  exit 1
fi
echo "uploaded $COUNT caption files for $YEAR"
