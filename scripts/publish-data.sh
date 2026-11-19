#!/usr/bin/env bash
# Uploads the local data mirror to the content bucket.
# public/ is what CloudFront serves; raw/ and work/ stay private.
# DATA_DIR overrides the mirror folder (default: data/ in this repository).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${DATA_DIR:-$ROOT/data}"

# A sync with --delete from an incomplete folder would wipe or downgrade the published site.
for required in public/data/2026/index.ko.json public/data/2026/index.en.json \
  public/data/2025/index.ko.json public/data/2025/index.en.json \
  public/data/2026/labels.ko.json public/data/2026/labels.en.json \
  public/data/2025/labels.ko.json public/data/2025/labels.en.json \
  public/data/whatsnew/2026.json public/data/whatsnew/2025.json \
  public/data/whatsnew/2026/index.json public/data/whatsnew/2025/index.json; do
  if [ ! -s "$DATA/$required" ]; then
    echo "$DATA/$required is missing or empty: run scripts/pull-data.sh on a new machine, or the build commands" >&2
    exit 1
  fi
done

# The published Korean text is generated, so a mirror without it would replace Korean text with English.
if [ "${ALLOW_ENGLISH_ONLY:-}" != "1" ]; then
  python3 - "$DATA" <<'PY' || {
import json, re, sys

data = sys.argv[1]
hangul = re.compile("[가-힣]")


def load(path):
    with open(f"{data}/public/data/{path}", encoding="utf-8") as handle:
        return json.load(handle)


checks = []
sessions = load("2026/index.ko.json")["sessions"]
checks.append(("2026/index.ko.json (oneLine)", sum(1 for s in sessions if hangul.search(s.get("oneLine") or "")), len(sessions)))
for year in (2026, 2025):
    items = load(f"whatsnew/{year}.json")["items"]
    checks.append((f"whatsnew/{year}.json (title.ko)", sum(1 for i in items if hangul.search((i.get("title") or {}).get("ko") or "")), len(items)))
bad = False
for name, korean, total in checks:
    if total == 0 or korean * 4 < total * 3:
        print(f"{name}: only {korean} of {total} have Korean text", file=sys.stderr)
        bad = True
sys.exit(1 if bad else 0)
PY
    echo "the generated Korean text is missing from $DATA, so publishing would downgrade the site." >&2
    echo "On a new machine run scripts/pull-data.sh; otherwise run the generate and build commands." >&2
    echo "For a deliberate first publish without Korean text set ALLOW_ENGLISH_ONLY=1." >&2
    exit 1
  }
fi

BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"
TEMP_EXCLUDES=(--exclude "*.tmp-*" --exclude ".tmp-*")

# The cluster refreshes the 2026 data and writes public/data/status.json last. A bucket copy that is newer than this
# mirror's (or one that this mirror lacks) means the mirror is behind, and publishing it would roll the cluster's work
# back. A bucket without the file passes. Any other failure of the lookup stops the script.
if [ "${ALLOW_STALE:-}" != "1" ]; then
  REMOTE_STATUS="$(mktemp)"
  trap 'rm -f "$REMOTE_STATUS"' EXIT
  if LOOKUP_ERROR="$(aws s3 cp "s3://$BUCKET/public/data/status.json" "$REMOTE_STATUS" --only-show-errors 2>&1 >/dev/null)"; then
    REMOTE_HAS_STATUS=1
  elif printf '%s' "$LOOKUP_ERROR" | grep -qE '\(404\)|NoSuchKey|Not Found'; then
    REMOTE_HAS_STATUS=0
  else
    echo "버킷의 public/data/status.json을 확인하지 못했다(없는 것이 아니라 조회가 실패했다). 자격 증명과 네트워크를 확인하라." >&2
    echo "확인 없이 올리려면 ALLOW_STALE=1을 붙인다." >&2
    exit 1
  fi
  if [ "$REMOTE_HAS_STATUS" = "1" ]; then
    python3 - "$DATA/public/data/status.json" "$REMOTE_STATUS" <<'PY' || {
import json, os, sys
from datetime import datetime


def stamp(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return datetime.fromisoformat(json.load(handle)["updatedAt"])
    except (OSError, ValueError, KeyError, TypeError):
        return None


local, remote = sys.argv[1], sys.argv[2]
if not os.path.isfile(local):
    sys.exit(1)  # the bucket has a status file and this mirror has none
mine, theirs = stamp(local), stamp(remote)
sys.exit(1 if mine is None or (theirs and theirs > mine) else 0)
PY
      echo "클러스터가 더 새 자료를 올렸다: 버킷의 public/data/status.json이 이 PC의 것보다 새롭거나 이 PC에 없다." >&2
      echo "scripts/pull-data.sh를 먼저 돌려 받은 뒤 올려라. 그래도 올리려면 ALLOW_STALE=1을 붙인다." >&2
      exit 1
    }
  fi
fi

# Images first: a detail file must never point at an image that is not there yet.
if [ -d "$DATA/public/img" ]; then
  aws s3 sync "$DATA/public/img/" "s3://$BUCKET/public/img/" "${TEMP_EXCLUDES[@]}" \
    --delete --cache-control "public, max-age=86400" --only-show-errors
fi
# status.json and the caption list belong to the cluster: a PC never uploads or deletes them.
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" "${TEMP_EXCLUDES[@]}" \
  --exclude "img/*" --exclude "data/status.json" --exclude "data/2026/captions-needed.txt" --delete --cache-control "public, max-age=300" --only-show-errors
for private in raw work; do
  if [ -d "$DATA/$private" ]; then
    aws s3 sync "$DATA/$private/" "s3://$BUCKET/$private/" "${TEMP_EXCLUDES[@]}" --only-show-errors
  fi
done

echo "published $(find "$DATA/public" -type f | wc -l) public files"
