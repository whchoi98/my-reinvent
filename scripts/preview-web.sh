#!/usr/bin/env bash
# Builds the web app and serves the production build on this machine, with the local data mirror
# behind the same paths and response headers as the deployed site.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3210}"
STANDALONE="$ROOT/web/.next/standalone"

if [ ! -s "$ROOT/data/public/data/2026/index.ko.json" ]; then
  echo "data/public is missing: run the build commands first" >&2
  exit 1
fi

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  (cd "$ROOT/web" && npm run build)
fi
rm -rf "$STANDALONE/.next/static" "$STANDALONE/public"
cp -r "$ROOT/web/.next/static" "$STANDALONE/.next/static"
cp -r "$ROOT/web/public" "$STANDALONE/public"

PORT="$((PORT + 1))" HOSTNAME=127.0.0.1 node "$STANDALONE/server.js" &
WEB_PID=$!
trap 'kill "$WEB_PID" 2>/dev/null || true' EXIT
PORT="$PORT" node "$ROOT/scripts/preview-site.mjs"
