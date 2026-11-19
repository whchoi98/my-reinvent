#!/usr/bin/env bash
# Uploads caption files collected on a PC to the bucket's inbox, where the cluster picks them up.
# Usage: scripts/push-captions.sh <zip, tar.gz or folder> [year]   (year defaults to 2026)
# Only *.json3 files go up. Members of a zip or a tar.gz (the kit makes one when zip is missing) are
# flattened to their base names; links and other special members are skipped, and nothing is written
# outside the temporary folder.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-}"
YEAR="${2:-2026}"

if [ -z "$SRC" ]; then
  echo "usage: scripts/push-captions.sh <zip, tar.gz or folder> [year]" >&2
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
import os, sys, tarfile, zipfile

src, stage = sys.argv[1], sys.argv[2]


def base_name(path):
    """The file name a member is staged under, or None when it is not a caption file."""
    name = os.path.basename(path.replace("\\", "/"))
    return name if name.endswith(".json3") and name not in ("", ".", "..") else None


def stage_file(name, data):
    with open(os.path.join(stage, name), "wb") as target:
        target.write(data)


if zipfile.is_zipfile(src):
    with zipfile.ZipFile(src) as archive:
        for member in archive.infolist():
            name = base_name(member.filename)
            if member.is_dir() or name is None:
                continue
            with archive.open(member) as source:
                stage_file(name, source.read())
elif tarfile.is_tarfile(src):
    with tarfile.open(src) as archive:
        for member in archive:
            name = base_name(member.name)
            if not member.isfile() or name is None:  # directories, links and devices are skipped
                continue
            source = archive.extractfile(member)
            stage_file(name, source.read())
else:
    sys.exit(f"{src} is not a zip or tar.gz file")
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
