import json
import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "verify-site.sh"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None or shutil.which("python3") is None, reason="needs bash and python3")

# A fake curl that answers from a folder per path (see `write_site`): code, type, body and headers. It
# knows the options verify-site.sh uses (-s, -o, -w, -D, -X, -H, --data, --max-time, --compressed). It is
# a shell script because the site check calls curl about a hundred times.
FAKE_CURL = r'''#!/usr/bin/env bash
out="" write="" dump="" method="" data=0 url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2;;
    -w) write="$2"; shift 2;;
    -D) dump="$2"; shift 2;;
    -X) method="$2"; shift 2;;
    -H|--max-time) shift 2;;
    --data) data=1; shift 2;;
    http://*|https://*) url="$1"; shift;;
    *) shift;;
  esac
done
rest="${url#*://}"
path="/${rest#*/}"
[[ "$rest" == */* ]] || path="/"
key="$path"
if [ "$method" = POST ]; then
  key="POST $path"
  [ "$data" -eq 1 ] && key="$key with data"
elif [ "$path" = /api/chat ]; then
  key="GET /api/chat"
fi
name="${key//\//_}"
dir="$FAKE_SITE/${name// /_}"
headers="$FAKE_SITE/headers"
if [ "${url%%://*}" = http ]; then
  code=301 kind=text/plain body=/dev/null
elif [ -d "$dir" ]; then
  read -r code <"$dir/code"
  read -r kind <"$dir/type"
  body="$dir/body"
  headers="$dir/headers"
else
  code=404 kind=text/plain body=/dev/null
fi
if [ "$dump" = - ]; then
  printf 'HTTP/2 %s\r\n' "$code"
  cat "$headers"
  printf '\r\n'
fi
if [ -z "$out" ]; then
  cat "$body"
elif [ "$out" != /dev/null ]; then
  cat "$body" >"$out"
fi
if [ -n "$write" ]; then
  write="${write//"%{http_code}"/$code}"
  printf '%s' "${write//"%{content_type}"/$kind}"
fi
'''


def write_site(folder: Path, table: dict) -> None:
    """One folder per path of the table, named as the fake curl names it."""
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir()
    (folder / "headers").write_text("".join(f"{name}: {value}\r\n" for name, value in table["headers"].items()))
    for key, entry in table["paths"].items():
        place = folder / key.replace("/", "_").replace(" ", "_")
        place.mkdir()
        (place / "code").write_text(f"{entry.get('code', 200)}\n")
        (place / "type").write_text(f"{entry.get('type', 'application/json')}\n")
        (place / "body").write_text(entry.get("body", ""), encoding="utf-8")
        headers = {**table["headers"], **entry.get("headers", {})}
        (place / "headers").write_text("".join(f"{name}: {value}\r\n" for name, value in headers.items()))


def csp() -> str:
    lines = [line.strip() for line in (ROOT / "infra/terraform/edge/content-security-policy.txt").read_text().splitlines()]
    return ";".join(line for line in lines if line).replace(";", "; ")


def news_files(year: str) -> dict:
    return {
        f"/data/whatsnew/{year}/index.json": {"body": json.dumps({"months": [{"id": f"{year}-11"}], "latest": [{"id": "launch-a"}]})},
        f"/data/whatsnew/{year}/months/{year}-11.json": {},
        f"/data/whatsnew/{year}/items/launch-a.json": {"body": json.dumps({"id": "launch-a", "insight": {"ko": {}, "en": {}}})},
        f"/ko/{year}/whats-new/launch-a": {"type": "text/html"},
    }


def site_table(status_body: str | None, captions_body: str | None) -> dict:
    html = "text/html; charset=utf-8"
    paths = {
        "/healthz": {"type": "text/plain", "body": "ok"},
        "/": {"code": 307, "headers": {"location": "/ko"}},
        "/ko": {"type": html, "body": '<title>re:Invent 세션 안내</title><script src="/_next/static/chunks/main.js"></script>'},
        "/en": {"type": html, "body": "<title>re:Invent Session Guide</title>"},
        "/manifest.webmanifest": {"type": "application/manifest+json"},
        "/sw.js": {"type": "application/javascript"},
        "/icons/icon-512.png": {"type": "image/png"},
        "/offline.html": {"type": html},
        "POST /api/chat": {"code": 400},
        "GET /api/chat": {"code": 405},
        "POST /api/chat with data": {"type": "text/event-stream", "body": 'data: {"type":"done"}\n\n'},
        "/data/2026/index.ko.json": {"body": json.dumps({"sessions": [{"key": "2026-KEY002", "oneLine": "한국어 한 줄"}]})},
        "/data/2025/index.ko.json": {"body": json.dumps({"sessions": [{"key": "2025-CMP307", "oneLine": "한 줄"}]})},
        "/data/2026/sessions/2026-KEY002.json": {},
        "/data/2025/sessions/2025-CMP307.json": {"body": json.dumps({"video": {"thumb": "/img/2025/CMP307.jpg"}})},
        "/img/2025/CMP307.jpg": {"type": "image/jpeg"},
        "/_next/static/chunks/main.js": {"type": "application/javascript"},
        **news_files("2025"), **news_files("2026"),
    }
    for page in ("/ko/2025", "/ko/2026/sessions", "/en/2025/sessions", "/ko/2026/sessions/2026-KEY002", "/ko/2026/agenda",
                 "/ko/2025/agenda", "/ko/2026/whats-new", "/ko/2026/map", "/en/2026/map", "/ko/2025/map"):
        paths[page] = {"type": html}
    for year in ("2025", "2026"):
        for name in ("index.en.json", "labels.ko.json", "labels.en.json"):
            paths.setdefault(f"/data/{year}/{name}", {})
        paths[f"/data/whatsnew/{year}.json"] = {}
    if status_body is not None:
        paths["/data/status.json"] = {"body": status_body}
    if captions_body is not None:
        paths["/data/2026/captions-needed.txt"] = {"type": "text/plain", "body": captions_body}
    headers = {
        "content-security-policy": csp(), "strict-transport-security": "max-age=31536000; includeSubDomains",
        "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin",
    }
    return {"paths": paths, "headers": headers}


@pytest.fixture
def verify(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    curl = bin_dir / "curl"
    curl.write_text(FAKE_CURL)
    curl.chmod(curl.stat().st_mode | stat.S_IEXEC)
    site = tmp_path / "site"

    def run(status_body: str | None = '{"updatedAt": "2026-11-19T00:05:41+00:00", "steps": {}}',
            captions_body: str | None = "https://www.youtube.com/watch?v=AAAAAAAAAA1\n"):
        write_site(site, site_table(status_body, captions_body))
        env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "FAKE_SITE": str(site),
               "SITE_DOMAIN": "site.example", "TMPDIR": str(tmp_path)}
        return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True, encoding="utf-8")

    return run


def test_a_site_with_valid_refresh_files_passes_every_check(verify):
    result = verify()
    assert result.returncode == 0, result.stdout + result.stderr
    assert "ok    refresh time in /data/status.json" in result.stdout
    assert "ok    lines of /data/2026/captions-needed.txt that are not video addresses" in result.stdout
    assert result.stdout.rstrip().endswith("all checks passed")


@pytest.mark.parametrize("updated", ["2026-11-19T00:05Z", "2026-11-19T00:05:41.123456-0800"])
def test_a_full_timestamp_passes(verify, updated):
    result = verify(status_body=json.dumps({"updatedAt": updated}))
    assert "ok    refresh time in /data/status.json" in result.stdout, result.stdout


@pytest.mark.parametrize("updated", [
    "2026-11-19",  # a date without a time
    "2026-11-19T10:00",  # no offset
    "2026-11-19T10:00:00+0",
    "42",
    1763510741,
])
def test_a_refresh_time_that_is_not_a_full_timestamp_fails(verify, updated):
    result = verify(status_body=json.dumps({"updatedAt": updated}))
    assert result.returncode == 1
    assert "FAIL  refresh time in /data/status.json" in result.stdout


def test_a_missing_status_file_is_skipped(verify):
    result = verify(status_body=None)
    assert "skip  /data/status.json is not there yet (404)" in result.stdout


def test_an_empty_list_and_blank_or_crlf_lines_pass(verify):
    result = verify(captions_body="\r\nhttps://www.youtube.com/watch?v=a-_B0cdEF12\r\n\n")
    assert "ok    lines of /data/2026/captions-needed.txt that are not video addresses" in result.stdout, result.stdout


@pytest.mark.parametrize("line", [
    "https://www.youtube.com/watch?v=short",  # not eleven characters
    "https://www.youtube.com/watch?v=AAAAAAAAAA12",
    "https://www.youtube.com/watch?v=AAAAAAAAAA1&list=PL1",  # more after the id
    "http://www.youtube.com/watch?v=AAAAAAAAAA1",
])
def test_a_line_that_is_not_exactly_a_video_address_fails(verify, line):
    result = verify(captions_body=f"https://www.youtube.com/watch?v=AAAAAAAAAA1\n{line}\n")
    assert result.returncode == 1
    assert "FAIL  lines of /data/2026/captions-needed.txt that are not video addresses: expected '0', got '1'" in result.stdout
