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

# /ko/2025/map is the notice page that points to the 2026 map.
for page in /ko/2025 /ko/2026/sessions /en/2025/sessions /ko/2026/sessions/2026-KEY002 /ko/2026/agenda /ko/2025/agenda /ko/2026/whats-new \
  /ko/2026/map /en/2026/map /ko/2025/map; do
  check "page $page" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$page")" "200"
done
# Install and offline files. Content types are compared by their first characters (a charset may follow).
type_of() { curl -s -o /dev/null -w '%{content_type}' "$BASE$1" | cut -c1-"$2"; }
check "status of /manifest.webmanifest" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/manifest.webmanifest")" "200"
check "type of /manifest.webmanifest" "$(type_of /manifest.webmanifest 25)" "application/manifest+json"
check "status of /sw.js" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/sw.js")" "200"
if type_of /sw.js 100 | grep -q 'javascript'; then
  echo "ok    type of /sw.js"
else
  echo "FAIL  type of /sw.js is not javascript"
  exit 1
fi
check "status of /icons/icon-512.png" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/icons/icon-512.png")" "200"
check "type of /icons/icon-512.png" "$(type_of /icons/icon-512.png 9)" "image/png"
check "status of /offline.html" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/offline.html")" "200"
# The assistant: wrong calls are refused, one real question streams an answer.
check "chat with an empty body" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/chat" || true)" "400"
check "chat with GET" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/chat" || true)" "405"
chat_out="$(mktemp)"
trap 'rm -f "$chat_out"' EXIT
chat_meta="$(curl -s -o "$chat_out" -w '%{http_code} %{content_type}' --max-time 90 -X POST "$BASE/api/chat" \
  -H 'Content-Type: application/json' \
  --data '{"lang":"ko","messages":[{"role":"user","content":"re:Invent 2026은 언제 열리나요?"}]}' || true)"
check "chat answer status" "${chat_meta%% *}" "200"
check "chat answer type" "$(printf '%s' "${chat_meta#* }" | cut -c1-17)" "text/event-stream"
if grep -q '"type":"done"' "$chat_out"; then
  echo "ok    chat answer ends with a done event"
else
  echo "FAIL  chat answer has no done event"
  exit 1
fi
check "unknown year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2027/sessions")" "404"
check "session key of another year" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/2026/sessions/2025-CMP307")" "404"

# Same reading as Terraform and the preview: trim each line, drop empty lines, join with "; ".
expected_csp="$(tr -d '\r' < "$ROOT/infra/terraform/edge/content-security-policy.txt" \
  | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$' | paste -sd ';' - | sed 's/;/; /g')"

# Every kind of response (page, data, image, build asset) carries the full header set.
check_headers() {
  local name="$1" url="$2" raw header value
  raw="$(curl -s -o /dev/null -D - "$url" | tr -d '\r')"
  check "status of $name" "$(printf '%s\n' "$raw" | awk 'NR==1 {print $2}')" "200"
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

index_2026="$(curl -s --compressed "$BASE/data/2026/index.ko.json")"
read -r korean total <<<"$(printf '%s' "$index_2026" | python3 -c '
import json, re, sys
sessions = json.load(sys.stdin)["sessions"]
print(sum(1 for s in sessions if re.search("[가-힣]", s["oneLine"])), len(sessions))')"
if [ "$total" -gt 0 ] && [ $((korean * 4)) -ge $((total * 3)) ]; then
  echo "ok    $korean of $total sessions of 2026 have a Korean one-liner"
else
  echo "FAIL  only $korean of $total sessions of 2026 have a Korean one-liner (need 75%)"
  exit 1
fi

# Private folders must not be readable through the site.
for private in /raw/youtube/2025/videos.json /work/abstract/2026/2026-KEY002.json; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE$private")"
  if [ "$code" = "403" ] || [ "$code" = "404" ]; then
    echo "ok    $private is not served ($code)"
  else
    echo "FAIL  $private answered $code"
    exit 1
  fi
done

for path in /data/2026/index.ko.json /data/2026/index.en.json /data/2025/index.ko.json /data/2025/index.en.json \
  /data/2026/labels.ko.json /data/2026/labels.en.json /data/2025/labels.ko.json /data/2025/labels.en.json \
  /data/whatsnew/2026.json /data/whatsnew/2025.json; do
  check "status of $path" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$path")" "200"
  check "type of $path" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE$path")" "application/json"
done

# Written by the refresh job, so absent until it has run once: 403 or 404 is skipped, anything but 200 fails.
status_code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/status.json")"
# The site shows the time only for a full timestamp (date, time and offset), so the check asks for the same shape.
if [ "$status_code" = "200" ]; then
  check "refresh time in /data/status.json" "$(curl -s --compressed "$BASE/data/status.json" | python3 -c '
import json, re, sys
value = json.load(sys.stdin).get("updatedAt")
shape = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})"
print("a full timestamp" if isinstance(value, str) and re.fullmatch(shape, value, re.ASCII) else "not a full timestamp")' 2>/dev/null || echo "not json")" "a full timestamp"
elif [ "$status_code" = "403" ] || [ "$status_code" = "404" ]; then
  echo "skip  /data/status.json is not there yet ($status_code)"
else
  echo "FAIL  /data/status.json answered $status_code"
  exit 1
fi
captions_code="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/2026/captions-needed.txt")"
if [ "$captions_code" = "200" ]; then
  check "lines of /data/2026/captions-needed.txt that are not video addresses" "$(curl -s --compressed "$BASE/data/2026/captions-needed.txt" | tr -d '\r' \
    | grep -v '^$' | grep -v -c -E '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$' || true)" "0"
elif [ "$captions_code" = "403" ] || [ "$captions_code" = "404" ]; then
  echo "skip  /data/2026/captions-needed.txt is not there yet ($captions_code)"
else
  echo "FAIL  /data/2026/captions-needed.txt answered $captions_code"
  exit 1
fi

# What's New: for each year the index, the first month file, the detail file of the first latest item with
# its write-up, and its page. The month and the id go into addresses, so anything else than their own
# shapes counts as missing.
for year in 2025 2026; do
  index_news="$(curl -s --compressed "$BASE/data/whatsnew/$year/index.json")"
  check "status of /data/whatsnew/$year/index.json" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/whatsnew/$year/index.json")" "200"
  read -r month news_id <<<"$(printf '%s' "$index_news" | python3 -c '
import json, re, sys
index = json.load(sys.stdin)
month = ((index.get("months") or [{}])[0] or {}).get("id")
news_id = ((index.get("latest") or [{}])[0] or {}).get("id")
safe = (isinstance(month, str) and re.fullmatch("[0-9]{4}-[0-9]{2}", month)
        and isinstance(news_id, str) and re.fullmatch("[a-z0-9-]{1,160}", news_id))
print(f"{month} {news_id}" if safe else "- -")' 2>/dev/null || echo "- -")"
  if [ "$month" = "-" ] || [ "$news_id" = "-" ]; then
    echo "FAIL  /data/whatsnew/$year/index.json has no months or no latest items, or their ids are not usable in an address"
    exit 1
  fi
  echo "ok    /data/whatsnew/$year/index.json has months"
  check "status of /data/whatsnew/$year/months/$month.json" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/data/whatsnew/$year/months/$month.json")" "200"
  item_path="/data/whatsnew/$year/items/$news_id.json"
  check "status of $item_path" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$item_path")" "200"
  item_news="$(curl -s --compressed "$BASE$item_path")"
  check "id in $item_path" "$(printf '%s' "$item_news" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])' 2>/dev/null || true)" "$news_id"
  # Fails until the full generation has run, which is intended: the site is deployed after it.
  check "write-up in $item_path" "$(printf '%s' "$item_news" | python3 -c '
import json, sys
insight = json.load(sys.stdin).get("insight")
print("ko and en" if isinstance(insight, dict) and isinstance(insight.get("ko"), dict) and isinstance(insight.get("en"), dict) else "none")' 2>/dev/null || true)" "ko and en"
  check "page /ko/$year/whats-new/$news_id" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/ko/$year/whats-new/$news_id")" "200"
done

first_key="$(printf '%s' "$index_2026" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sessions"][0]["key"])')"
detail="/data/2026/sessions/$first_key.json"
check "status of $detail" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$detail")" "200"
check "type of $detail" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE$detail")" "application/json"

# A 2025 session whose detail file names a thumbnail.
index_2025="$(curl -s --compressed "$BASE/data/2025/index.ko.json")"
thumb=""
for key in $(printf '%s' "$index_2025" | python3 -c 'import json,sys; print(" ".join(s["key"] for s in json.load(sys.stdin)["sessions"][:20]))'); do
  thumb="$(curl -s --compressed "$BASE/data/2025/sessions/$key.json" \
    | python3 -c 'import json,sys; print(((json.load(sys.stdin).get("video") or {}).get("thumb")) or "")' 2>/dev/null || true)"
  [ -n "$thumb" ] && break
done
if [ -z "$thumb" ]; then
  echo "FAIL  none of the first 20 sessions of 2025 has a thumbnail in its detail file"
  exit 1
fi
check "thumbnail status" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$thumb")" "200"
check "thumbnail type" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE$thumb")" "image/jpeg"
check_headers "thumbnail" "$BASE$thumb"
asset="$(curl -s "$BASE/ko" | grep -o '/_next/static/[^"]*\.\(css\|js\)' | head -1 || true)"
if [ -z "$asset" ]; then
  echo "FAIL  no /_next/static asset found in the HTML of /ko"
  exit 1
fi
check_headers "build asset" "$BASE$asset"

echo "all checks passed"
