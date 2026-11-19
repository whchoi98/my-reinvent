#!/usr/bin/env bash
# Brings data from the bucket to this machine.
#
#   scripts/pull-data.sh            everything: the private folders and the images, for a machine that has none
#   scripts/pull-data.sh --cluster  only what the refresh job writes (the 2026 files and the status file)
#
# Use --cluster before a publish while the job is on. The plain form takes all of raw/ and work/, so it puts the
# bucket's older copies over files made here and not published yet (a 2025 generation, for one).
#
# Nothing is deleted locally, with one exception: public/data/2026/ and public/data/whatsnew/2026/ mirror what the
# cluster published, so a file the cluster removed is removed here too (a session or an announcement that is gone
# must not come back with the next publish). Local files under public/ can always be rebuilt with the build commands.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${DATA_DIR:-$ROOT/data}"

# remote folder : local folder : delete (1 = mirror exactly)
case "${1:-}" in
  "")
    FOLDERS="raw:raw:0 work:work:0 public/img:public/img:0 public/data/2026:public/data/2026:1 public/data/whatsnew/2026:public/data/whatsnew/2026:1"
    FILES="public/data/whatsnew/2026.json public/data/status.json"
    ;;
  --cluster)
    FOLDERS="raw/catalog/2026:raw/catalog/2026:0 raw/youtube/2026:raw/youtube/2026:0 work/insights/2026:work/insights/2026:0"
    FOLDERS="$FOLDERS work/abstract/2026:work/abstract/2026:0 work/rejected/insights/2026:work/rejected/insights/2026:0"
    FOLDERS="$FOLDERS public/data/2026:public/data/2026:1 public/data/whatsnew/2026:public/data/whatsnew/2026:1"
    FILES="raw/whatsnew/2026.json work/whatsnew/2026.json public/data/whatsnew/2026.json public/data/status.json"
    ;;
  *)
    echo "usage: $0 [--cluster]" >&2
    exit 2
    ;;
esac

BUCKET="$(terraform -chdir="$ROOT/infra/terraform/base" output -raw content_bucket)"

for triple in $FOLDERS; do
  remote="${triple%%:*}"
  rest="${triple#*:}"
  local_path="${rest%%:*}"
  mirror_exactly="${rest##*:}"
  # By default a download skips a file of the same size unless the local copy is the newer one, so a list whose
  # count went from 450 to 451 would stay at 450 here. With --exact-timestamps every file whose time differs
  # from the bucket's is taken (the first pull after local builds downloads those files once more).
  options=(--only-show-errors --exact-timestamps)
  if [ "$mirror_exactly" = "1" ]; then
    options+=(--delete)
  fi
  mkdir -p "$DATA/$local_path"
  aws s3 sync "s3://$BUCKET/$remote/" "$DATA/$local_path/" "${options[@]}"
  echo "$local_path: $(find "$DATA/$local_path" -type f | wc -l) files"
done

# Single files. An object that is not there yet is skipped; any other failure of the lookup stops the script.
for key in $FILES; do
  if lookup_error="$(aws s3api head-object --bucket "$BUCKET" --key "$key" 2>&1 >/dev/null)"; then
    mkdir -p "$(dirname "$DATA/$key")"
    aws s3 cp "s3://$BUCKET/$key" "$DATA/$key" --only-show-errors
    echo "$key: downloaded"
  elif printf '%s' "$lookup_error" | grep -qE '\(404\)|NoSuchKey|Not Found'; then
    echo "$key: not in the bucket yet"
  else
    echo "$key: 조회가 실패했다(없는 것이 아니다). 자격 증명과 네트워크를 확인하라." >&2
    exit 1
  fi
done
