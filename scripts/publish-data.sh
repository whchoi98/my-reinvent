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

# What's New must not shrink by accident: a mirror with fewer announcements or fewer write-ups than the
# published one (a partial collection, a generation not pulled yet) would take them off the site.
published="$(mktemp)"
lookup_errors="$(mktemp)"
trap 'rm -f "$published" "$lookup_errors"' EXIT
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
# Then the files the lists point to, and the lists last, so that a list never names a file that is not there yet.
# The CLI matches a pattern against the whole path and its * also crosses "/", hence the year digits.
LISTS=(--exclude "data/[0-9][0-9][0-9][0-9]/index.*.json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9].json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9]/index.json"
  --exclude "data/whatsnew/[0-9][0-9][0-9][0-9]/months/*")
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" "${TEMP_EXCLUDES[@]}" \
  --exclude "img/*" "${LISTS[@]}" --cache-control "public, max-age=300" --only-show-errors
aws s3 sync "$DATA/public/" "s3://$BUCKET/public/" "${TEMP_EXCLUDES[@]}" \
  --exclude "img/*" --delete --cache-control "public, max-age=300" --only-show-errors
for private in raw work; do
  if [ -d "$DATA/$private" ]; then
    aws s3 sync "$DATA/$private/" "s3://$BUCKET/$private/" "${TEMP_EXCLUDES[@]}" --only-show-errors
  fi
done

echo "published $(find "$DATA/public" -type f | wc -l) public files"
