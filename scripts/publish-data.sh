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

# Temporary files of the two guards below; one trap removes them all.
REMOTE_STATUS="$(mktemp)"
published="$(mktemp)"
lookup_errors="$(mktemp)"
trap 'rm -f "$REMOTE_STATUS" "$published" "$lookup_errors"' EXIT

# The cluster refreshes the 2026 data and writes public/data/status.json last. A bucket copy that is newer than this
# mirror's (or one that this mirror lacks) means the mirror is behind, and publishing it would roll the cluster's work
# back. A bucket without the file passes. Any other failure of the lookup stops the script.
if [ "${ALLOW_STALE:-}" != "1" ]; then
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
      echo "scripts/pull-data.sh --cluster를 먼저 돌려 받은 뒤 올려라(작업이 쓰는 2026 파일만 받는다). 그래도 올리려면 ALLOW_STALE=1을 붙인다." >&2
      exit 1
    }
  fi
fi

# What's New must not shrink by accident: a mirror with fewer announcements or fewer write-ups than the
# published one (a partial collection, a generation not pulled yet) would take them off the site.
shrunk=0
for local_list in "$DATA"/public/data/whatsnew/[0-9][0-9][0-9][0-9].json; do
  [ -f "$local_list" ] || continue
  year="$(basename "$local_list" .json)"
  if ! aws s3 cp "s3://$BUCKET/public/data/whatsnew/$year.json" - >"$published" 2>"$lookup_errors"; then
    if grep -q -E '\(404\)|NoSuchKey|Not Found|does not exist' "$lookup_errors"; then
      continue  # never published: nothing to compare
    fi
    # The CLI's own message names the bucket, so it is not shown.
    echo "could not read the published What's New list of $year to compare it with $local_list; nothing was uploaded" >&2
    exit 1
  fi
  status=0
  python3 - "$local_list" "$published" "$year" <<'PY' || status=$?
import json, sys

local_path, published_path, year = sys.argv[1:4]


def counts(path):
    with open(path, encoding="utf-8") as handle:
        items = json.load(handle)["items"]
    return len(items), sum(1 for item in items if item.get("insight") is True)


local, published = counts(local_path), counts(published_path)
if any(mine * 10 < theirs * 9 for mine, theirs in zip(local, published)):
    print(f"whatsnew/{year}.json: local {local[0]} items, {local[1]} with an insight; "
          f"published {published[0]} items, {published[1]} with an insight", file=sys.stderr)
    sys.exit(3)
PY
  if [ "$status" = 3 ]; then
    shrunk=1
  elif [ "$status" != 0 ]; then
    echo "could not compare the What's New list of $year with the published one; nothing was uploaded" >&2
    exit 1
  fi
done
if [ "$shrunk" = 1 ]; then
  if [ "${ALLOW_SHRINK:-}" = "1" ]; then
    echo "ALLOW_SHRINK=1: publishing the smaller What's New anyway" >&2
  else
    echo "the local What's New has under 90% of the published announcements or write-ups, so publishing would remove them from the site." >&2
    echo "Run the collect, generate and build commands (or scripts/pull-data.sh) first." >&2
    echo "For a deliberate shrink set ALLOW_SHRINK=1." >&2
    exit 1
  fi
fi

# Images first: a detail file must never point at an image that is not there yet.
if [ -d "$DATA/public/img" ]; then
  aws s3 sync "$DATA/public/img/" "s3://$BUCKET/public/img/" "${TEMP_EXCLUDES[@]}" \
    --delete --cache-control "public, max-age=86400" --only-show-errors
fi
# status.json and the caption list belong to the cluster: a PC never uploads or deletes them.
CLUSTER_OWNED=(--exclude "data/status.json" --exclude "data/2026/captions-needed.txt")
# Then the files the lists point to, and the lists last, so that a list never names a file that is not there yet.
# The CLI matches a pattern against the whole path and its * also crosses "/", hence the year digits.
LISTS=(--exclude "data/[0-9][0-9][0-9][0-9]/index.*.json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9].json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9]/index.json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9]/months/*")
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" "${TEMP_EXCLUDES[@]}" \
  --exclude "img/*" "${CLUSTER_OWNED[@]}" "${LISTS[@]}" --cache-control "public, max-age=300" --only-show-errors
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" "${TEMP_EXCLUDES[@]}" \
  --exclude "img/*" "${CLUSTER_OWNED[@]}" --delete --cache-control "public, max-age=300" --only-show-errors
for private in raw work; do
  if [ -d "$DATA/$private" ]; then
    aws s3 sync "$DATA/$private/" "s3://$BUCKET/$private/" "${TEMP_EXCLUDES[@]}" --only-show-errors
  fi
done

echo "published $(find "$DATA/public" -type f | wc -l) public files"
