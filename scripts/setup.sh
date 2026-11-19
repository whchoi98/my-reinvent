#!/bin/bash
# Run once when you start working in this repository: bash scripts/setup.sh
# It creates or changes nothing in AWS or in the cluster. It checks the local tools, installs the
# Python and Node dependencies from their lock files and installs the git hooks.

set -e

cd "$(dirname "$0")/.."

echo "=== Setting up the working environment ==="

# What the code, the tests and the hooks need.
command -v uv >/dev/null 2>&1 || { echo "ERROR: uv is needed (it runs every Python command of this repository)"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js 24 or newer is needed"; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "ERROR: npm is needed"; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "ERROR: jq is needed (the Claude Code hooks read their event with it)"; exit 1; }
[ "${BASH_VERSINFO[0]}" -ge 4 ] || { echo "ERROR: Bash 4 or newer is needed (found $BASH_VERSION)"; exit 1; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 24 ] || { echo "ERROR: Node.js 24 or newer is needed (found $(node --version))"; exit 1; }

# Only a deployment needs these. Everything else works without them.
for tool in docker kubectl terraform aws; do
    command -v "$tool" >/dev/null 2>&1 || echo "WARNING: $tool is missing (needed only to deploy)"
done

# Dependencies, exactly as the lock files say.
uv sync
if [ ! -d web/node_modules ]; then
    npm ci --prefix web
fi

chmod +x .claude/hooks/*.sh scripts/*.sh tests/run-all.sh tests/hooks/*.sh tests/structure/*.sh
echo "hooks and scripts are executable"

# git hooks: the secret scan before a commit, and no assistant among the contributors.
if git rev-parse --git-dir >/dev/null 2>&1; then
    bash scripts/install-hooks.sh
else
    echo "not a git repository: the git hooks were not installed (after git init: bash scripts/install-hooks.sh)"
fi

echo "=== Ready ==="
echo "Next:"
echo "  1. Read CLAUDE.md and docs/onboarding.md"
echo "  2. uv run pytest -q"
echo "  3. npm test --prefix web"
echo "  4. bash tests/run-all.sh"
echo "  A local preview of the site needs the data mirror: docs/onboarding.md"
