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

for page in /ko/2025 /ko/2026/sessions /en/2025/sessions /ko/2026/sessions/2026-KEY002 /ko/2026/agenda /ko/2025/agenda /ko/2026/whats-new; do
  check "page $page" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$page")" "200"
done
check "unknown year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2027/sessions")" "404"
check "session key of another year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2026/sessions/2025-CMP307")" "404"

headers="$(curl -s -o /dev/null -D - "$BASE/ko" | tr -d '\r' | tr 'A-Z' 'a-z')"
for header in "content-security-policy: default-src 'self'" "strict-transport-security: max-age=31536000" \
  "x-content-type-options: nosniff" "x-frame-options: deny" "referrer-policy: strict-origin-when-cross-origin"; do
  if printf '%s\n' "$headers" | grep -q -F "$header"; then
    echo "ok    header $header"
  else
    echo "FAIL  header missing: $header"
    exit 1
  fi
done
check "data carries the headers too" \
  "$(curl -s -o /dev/null -D - "$BASE/data/2026/index.ko.json" | tr -d '\r' | tr 'A-Z' 'a-z' | grep -c '^x-content-type-options: nosniff')" "1"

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

korean="$(curl -s --compressed "$BASE/data/2026/index.ko.json" | python3 -c '
import json, re, sys
sessions = json.load(sys.stdin)["sessions"]
print(sum(1 for s in sessions if re.search("[가-힣]", s["oneLine"])))')"
if [ "$korean" -gt 1500 ]; then
  echo "ok    $korean sessions of 2026 have a Korean one-liner"
else
  echo "FAIL  only $korean sessions of 2026 have a Korean one-liner"
  exit 1
fi
thumb="$(curl -s --compressed "$BASE/data/2025/index.ko.json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sessions"][0]["key"])')"
check "thumbnail type" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE/img/2025/$thumb.jpg")" "image/jpeg"

echo "all checks passed"
