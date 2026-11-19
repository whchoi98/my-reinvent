#!/usr/bin/env bash
# Entrypoint of the refresh image: reads the one secret, exports its three values and runs
# `reinvent refresh`. Extra arguments go to `refresh`. It never prints a value of the secret.
set -euo pipefail
set +x

: "${PIPELINE_SECRET:?PIPELINE_SECRET is not set}"

# The AWS CLI in the image (v1) takes its region from AWS_DEFAULT_REGION only.
if [ -z "${AWS_DEFAULT_REGION:-}" ] && [ -n "${AWS_REGION:-}" ]; then
  export AWS_DEFAULT_REGION="$AWS_REGION"
fi

secret=""
status=0
errfile="$(mktemp)"
secret="$(aws secretsmanager get-secret-value --secret-id "$PIPELINE_SECRET" \
  --query SecretString --output text 2>"$errfile")" || status=$?
if [ "$status" -ne 0 ] || [ -z "$secret" ]; then
  # The kind of failure helps; account numbers and ARNs stay out of the log. The CLI does not echo the value.
  reason="$(head -n 1 "$errfile" | sed -E 's/arn:[^[:space:]]*/arn:***/g; s/[0-9]{12}/***/g' | cut -c1-200)"
  rm -f "$errfile"
  echo "cannot read the pipeline secret (aws exit $status): ${reason:-no message}; check the Pod Identity association and the secret value" >&2
  exit 1
fi
rm -f "$errfile"

# Prints one field of the secret's JSON; the reason for a failure names the field, never its value.
field() {
  printf '%s' "$secret" | python3 -c '
import json, sys
try:
    value = json.load(sys.stdin)[sys.argv[1]]
except Exception:
    sys.exit("the pipeline secret has no readable field " + sys.argv[1])
if not isinstance(value, str) or not value.strip():
    sys.exit("the pipeline secret field " + sys.argv[1] + " is empty")
sys.stdout.write(value)
' "$1"
}

YOUTUBE_API_KEY="$(field youtube_api_key)" || exit 1
CATALOG_API_PROFILE_ID="$(field catalog_api_profile_id)" || exit 1
CATALOG_WIDGET_ID="$(field catalog_widget_id)" || exit 1
export YOUTUBE_API_KEY CATALOG_API_PROFILE_ID CATALOG_WIDGET_ID
unset secret

exec python -m reinvent --data-dir "${DATA_DIR:-/data}" refresh --year "${REFRESH_YEAR:-2026}" "$@"
