#!/bin/bash
# Send a Claude Code event to a webhook.
# The Notification event calls it (JSON on stdin). By hand or from the tests: notify.sh <event> <message>.
# Nothing happens while the environment variable CLAUDE_NOTIFY_WEBHOOK is empty.
# The payload holds the event's text, the project's directory name and the branch: nothing of the AWS account.

WEBHOOK_URL="${CLAUDE_NOTIFY_WEBHOOK:-}"
[ -z "$WEBHOOK_URL" ] && exit 0

if [ "$#" -ge 1 ]; then
    EVENT="${1:-unknown}"
    MESSAGE="${2:-Claude Code event occurred}"
else
    INPUT=$(cat)
    EVENT=$(jq -r '.notification_type // .hook_event_name // "unknown"' <<<"$INPUT" 2>/dev/null)
    MESSAGE=$(jq -r '.message // "Claude Code event occurred"' <<<"$INPUT" 2>/dev/null)
fi

# jq builds the body, so quotes and line breaks in the message cannot break the JSON.
PAYLOAD=$(jq -n \
    --arg text "[$EVENT] $MESSAGE" \
    --arg project "$(basename "${CLAUDE_PROJECT_DIR:-$(pwd)}")" \
    --arg branch "$(git branch --show-current 2>/dev/null || echo unknown)" \
    --arg timestamp "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    '{text: $text, project: $project, branch: $branch, timestamp: $timestamp}')

# Sent without waiting.
curl -s -X POST "$WEBHOOK_URL" \
    -H "Content-Type: application/json" \
    -d "$PAYLOAD" > /dev/null 2>&1 &
