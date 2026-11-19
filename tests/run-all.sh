#!/bin/bash
# Runner of the harness tests: the Claude Code hooks and settings, the secret scan, the shape of the documents.
# Usage: bash tests/run-all.sh [part of a test file's name]
#   bash tests/run-all.sh             all of them
#   bash tests/run-all.sh hooks       the hooks and the settings
#   bash tests/run-all.sh secret      the secret scan
#   bash tests/run-all.sh structure   the structure and the documents
#
# The test files are sourced and run in this shell. -e is left out on purpose: a grep that finds nothing
# must not end the run. Every check reports through pass, fail or skip.
# The Python tests are not run from here: uv run pytest -q.

set -uo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
NC='\033[0m'

TOTAL=0
PASSED=0
FAILED=0
SKIPPED=0
FAILURES=()

export TEST_RUNNER_ACTIVE=1

pass() {
    TOTAL=$((TOTAL + 1))
    PASSED=$((PASSED + 1))
    echo -e "  ${GREEN}✓${NC} $1"
}

fail() {
    TOTAL=$((TOTAL + 1))
    FAILED=$((FAILED + 1))
    FAILURES+=("$1: $2")
    echo -e "  ${RED}✗${NC} $1"
    echo -e "    ${RED}why: $2${NC}"
}

skip() {
    TOTAL=$((TOTAL + 1))
    SKIPPED=$((SKIPPED + 1))
    echo -e "  ${YELLOW}○${NC} $1 (skipped: $2)"
}

assert_eq() {
    local desc="$1" expected="$2" actual="$3"
    [ "$expected" = "$actual" ] && pass "$desc" || fail "$desc" "expected '$expected', got '$actual'"
}

assert_contains() {
    local desc="$1" haystack="$2" needle="$3"
    printf '%s\n' "$haystack" | grep -qF -- "$needle" && pass "$desc" || fail "$desc" "'$needle' is not in the output"
}

assert_not_contains() {
    local desc="$1" haystack="$2" needle="$3"
    printf '%s\n' "$haystack" | grep -qF -- "$needle" && fail "$desc" "'$needle' must not be in the output" || pass "$desc"
}

assert_file_exists() {
    local desc="$1" filepath="$2"
    [ -f "$filepath" ] && pass "$desc" || fail "$desc" "no such file: $filepath"
}

assert_file_executable() {
    local desc="$1" filepath="$2"
    [ -x "$filepath" ] && pass "$desc" || fail "$desc" "not executable: $filepath"
}

assert_json_valid() {
    local desc="$1" filepath="$2"
    python3 -m json.tool "$filepath" > /dev/null 2>&1 && pass "$desc" || fail "$desc" "not JSON: $filepath"
}

assert_bash_syntax() {
    local desc="$1" filepath="$2"
    bash -n "$filepath" 2>/dev/null && pass "$desc" || fail "$desc" "bash syntax error: $filepath"
}

FILTER="${1:-}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"
export CLAUDE_PROJECT_DIR="$PROJECT_ROOT"

# Where temporary files and temporary git repositories go.
TEST_TMP="$(mktemp -d "${TMPDIR:-/tmp}/harness-tests.XXXXXX")"
trap 'case "$TEST_TMP" in */harness-tests.*) rm -rf -- "$TEST_TMP" ;; esac' EXIT

echo -e "${CYAN}=== Harness tests ===${NC}"
echo ""

TEST_FILES=$(find "$SCRIPT_DIR" -name "test-*.sh" | sort)

for test_file in $TEST_FILES; do
    test_name=$(basename "$test_file" .sh)
    if [ -n "$FILTER" ] && ! echo "$test_name" | grep -q -- "$FILTER"; then
        continue
    fi
    echo -e "${CYAN}▸ $test_name${NC}"
    # shellcheck source=/dev/null
    source "$test_file"
    echo ""
done

echo -e "${CYAN}=== Result ===${NC}"
echo -e "  total:   $TOTAL"
echo -e "  ${GREEN}passed:  $PASSED${NC}"
[ "$FAILED" -gt 0 ] && echo -e "  ${RED}failed:  $FAILED${NC}" || echo -e "  failed:  0"
[ "$SKIPPED" -gt 0 ] && echo -e "  ${YELLOW}skipped: $SKIPPED${NC}" || echo -e "  skipped: 0"

if [ "${#FAILURES[@]}" -gt 0 ]; then
    echo ""
    echo -e "${RED}=== Failed ===${NC}"
    for f in "${FAILURES[@]}"; do
        echo -e "  ${RED}✗${NC} $f"
    done
    exit 1
fi

if [ "$TOTAL" -eq 0 ] || [ "$TOTAL" -ne $((PASSED + FAILED + SKIPPED)) ]; then
    echo -e "${RED}The counters do not add up, or no test ran (filter: '$FILTER'). A test file may have overwritten a variable of the runner.${NC}"
    exit 1
fi

echo ""
echo -e "${GREEN}All harness tests passed.${NC}"
