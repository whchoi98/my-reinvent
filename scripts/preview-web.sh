#!/usr/bin/env bash
# Builds the web app and serves the production build on this machine, with the local data mirror
# behind the same paths and response headers as the deployed site.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3210}"
UPSTREAM_PORT="$((PORT + 1))"
STANDALONE="$ROOT/web/.next/standalone"

if [ ! -s "$ROOT/data/public/data/2026/index.ko.json" ]; then
  echo "data/public is missing: run the build commands first" >&2
  exit 1
fi

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  (cd "$ROOT/web" && npm run build)
fi
if [ ! -f "$STANDALONE/server.js" ]; then
  echo "no build found at web/.next/standalone: run without SKIP_BUILD=1" >&2
  exit 1
fi
rm -rf "$STANDALONE/.next/static" "$STANDALONE/public"
cp -r "$ROOT/web/.next/static" "$STANDALONE/.next/static"
cp -r "$ROOT/web/public" "$STANDALONE/public"

WEB_PID=""
SITE_PID=""
trap 'kill $WEB_PID $SITE_PID 2>/dev/null || true' EXIT INT TERM

PORT="$UPSTREAM_PORT" HOSTNAME=127.0.0.1 node "$STANDALONE/server.js" &
WEB_PID=$!

ready=0
for _ in $(seq 1 60); do
  if curl -s -o /dev/null "http://127.0.0.1:$UPSTREAM_PORT/healthz"; then ready=1; break; fi
  sleep 0.5
done
if [ "$ready" != "1" ]; then
  echo "the web server did not answer on port $UPSTREAM_PORT within 30 seconds" >&2
  exit 1
fi

PORT="$PORT" UPSTREAM_PORT="$UPSTREAM_PORT" node "$ROOT/scripts/preview-site.mjs" &
SITE_PID=$!
wait "$SITE_PID" "$WEB_PID"
