#!/bin/bash
# Say where the project stands when a session starts.
# What SessionStart prints goes into Claude's context, so it is short and holds facts only.
# It calls neither AWS nor the cluster (slow, needs credentials) and prints nothing that identifies the account:
# only what the local files show.

cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" 2>/dev/null || exit 0

echo "=== Project context ==="
echo "Project: my-reinvent (re:Invent session hub: Python content pipeline, Next.js site on EKS behind CloudFront, ap-northeast-2)"
echo "Rules: CLAUDE.md. No deployment, publish or push without the owner's approval; no key, account id, ARN, bucket name or deployed address in the repository or in output. The repository is public."

if git rev-parse --git-dir >/dev/null 2>&1; then
    BRANCH=$(git branch --show-current 2>/dev/null)
    [ -n "$BRANCH" ] && echo "Branch: $BRANCH"
    LAST_COMMIT=$(git log -1 --format="%h %s (%cr)" 2>/dev/null)
    [ -n "$LAST_COMMIT" ] && echo "Last commit: ${LAST_COMMIT:0:160}"
    CHANGES=$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')
    [ "${CHANGES:-0}" -gt 0 ] && echo "Uncommitted changes: $CHANGES"
    [ -x "$(git rev-parse --git-path hooks 2>/dev/null)/pre-commit" ] \
        || echo "Warning: the git hooks are not installed. Run bash scripts/install-hooks.sh"
else
    echo "Not a git repository."
fi

# Ready to work?
[ -d .venv ] || echo "Warning: .venv is missing. Run bash scripts/setup.sh (uv sync)."
[ -d web/node_modules ] || echo "Warning: web/node_modules is missing. Run bash scripts/setup.sh (npm ci --prefix web)."

# Documents
CLAUDE_COUNT=$(find . -name "CLAUDE.md" -not -path "./.git/*" -not -path "*/node_modules/*" -not -path "./.venv/*" 2>/dev/null | wc -l | tr -d ' ')
ADR_COUNT=$(find docs/decisions -name 'ADR-*.md' 2>/dev/null | wc -l | tr -d ' ')
PLAN_COUNT=$(find docs/superpowers/plans -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
echo "CLAUDE.md files: $CLAUDE_COUNT, ADRs: $ADR_COUNT, plans with their results: $PLAN_COUNT (docs/superpowers/plans/)"

echo "======================="
