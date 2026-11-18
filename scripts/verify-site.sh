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

expected_csp="$(grep -v '^$' "$ROOT/infra/terraform/edge/content-security-policy.txt" | paste -sd ';' - | sed 's/;/; /g')"

# Every kind of response (page, data, image, build asset) carries the full header set.
check_headers() {
  local name="$1" url="$2" raw header value
  raw="$(curl -s -o /dev/null -D - "$url" | tr -d '\r')"
  value="$(printf '%s\n' "$raw" | awk 'tolower($1)=="content-security-policy:" {sub(/^[^:]*: */, ""); print}')"
  check "csp of $name" "$value" "$expected_csp"
  raw="$(printf '%s\n' "$raw" | tr 'A-Z' 'a-z')"
  for header in "strict-transport-security: max-age=31536000" "x-content-type-options: nosniff" \
    "x-frame-options: deny" "referrer-policy: strict-origin-when-cross-origin"; do
    if printf '%s\n' "$raw" | grep -q -F "$header"; then
      echo "ok    $name header $header"
    else
      echo "FAIL  $name header missing: $header"
      exit 1
    fi
  done
}

check_headers "page" "$BASE/ko"
check_headers "data" "$BASE/data/2026/index.ko.json"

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
check_headers "thumbnail" "$BASE/img/2025/$thumb.jpg"
asset="$(curl -s "$BASE/ko" | grep -o '/_next/static/[^"]*\.\(css\|js\)' | head -1 || true)"
if [ -z "$asset" ]; then
  echo "FAIL  no /_next/static asset found in the HTML of /ko"
  exit 1
fi
check_headers "build asset" "$BASE$asset"

echo "all checks passed"
