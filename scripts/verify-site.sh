#!/usr/bin/env bash
# Checks the deployed site from the outside. Prints one line per check and fails on the first miss.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN="${SITE_DOMAIN:-$(terraform -chdir="$ROOT/infra/terraform/edge" output -raw site_domain)}"
BASE="https://$DOMAIN"

check() {
  local name="$1" actual="$2" expected="$3"
  if [ "$actual" = "$expected" ]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: expected '$expected', got '$actual'"
    exit 1
  fi
}

check "healthz status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/healthz")" "200"
check "healthz body" "$(curl -s "$BASE/healthz")" "ok"
check "root redirects" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")" "307"
check "root redirect target" "$(curl -s -o /dev/null -D - "$BASE/" | tr -d '\r' | awk 'tolower($1)=="location:" {print $2}')" "/ko"
check "korean page status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko")" "200"
check "korean page title" "$(curl -s "$BASE/ko" | grep -o '<title>[^<]*</title>' | head -1)" "<title>re:Invent 세션 안내</title>"
check "english page title" "$(curl -s "$BASE/en" | grep -o '<title>[^<]*</title>' | head -1)" "<title>re:Invent Session Guide</title>"
check "unknown language" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ja")" "404"
check "http redirects to https" "$(curl -s -o /dev/null -w '%{http_code}' "http://$DOMAIN/healthz")" "301"

for year in 2026 2025; do
  check "index $year status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/$year/index.ko.json")" "200"
  check "index $year type" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE/data/$year/index.ko.json")" "application/json"
  count="$(curl -s --compressed "$BASE/data/$year/index.ko.json" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["sessions"]))')"
  if [ "$count" -gt 1000 ]; then
    echo "ok    index $year has $count sessions"
  else
    echo "FAIL  index $year has only $count sessions"
    exit 1
  fi
done
check "what's new status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/whatsnew/2026.json")" "200"
check "raw data is not served" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/raw/youtube/2025/videos.json")" "404"

echo "all checks passed"
