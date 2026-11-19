#!/bin/bash
# Claude Code hook: stop a `git commit` that would add a secret, an identifier of the AWS account, a deployed
# address or a file that is never committed. The checks themselves are in scripts/secret-scan.sh, which the git pre-commit hook
# runs too, so there is one list of them.
#
# Ways to run it:
#   (no argument)    PreToolUse hook (matcher: Bash). Reads the event JSON on stdin and acts only on `git commit`.
#                    Exit 2 blocks the tool call and what is on stderr reaches Claude.
#   --files F [F..]  Scan the whole content of the given files (by hand, or from the tests). Exit 1 when blocked.
#
# What a check found is never printed, only the file and the name of the check.

HOOK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCAN="$HOOK_DIR/../../scripts/secret-scan.sh"

# Never committed, whatever they hold: dotenv files, local settings, the kubeconfig, Terraform state and
# variable files, the image references the build scripts write. The dotenv example without values is.
# The same list is in scripts/secret-scan.sh, which sees the names of what is staged.
FORBIDDEN='(^|/)(\.env(\.[^/]+)?|\.claude/settings\.local\.json|\.kubeconfig|[^/]*\.tfstate(\.[^/]+)?|[^/]*\.tfvars|k8s/[^/]+/\.image)$'
EXAMPLE='(^|/)\.env\.example$'

scan_files() {
    local found=0 file reason
    local -a readable=()
    for file in "$@"; do
        if [[ "$file" =~ $FORBIDDEN && ! "$file" =~ $EXAMPLE ]]; then
            echo "secret-scan: blocked ($file is never committed: dotenv, local settings, kubeconfig, Terraform state or variables, image reference)" >&2
            found=1
            continue
        fi
        [ -f "$file" ] && readable+=("$file")
    done
    [ "${#readable[@]}" -eq 0 ] && return $found

    # All files at once first (-I skips binary files, -h leaves the file names out). Only when that is blocked
    # is each file scanned on its own, to name the file.
    if ! grep -Ih -- '' "${readable[@]}" 2>/dev/null | bash "$SCAN" --stdin 2>/dev/null; then
        found=1
        for file in "${readable[@]}"; do
            reason=$(grep -Ih -- '' "$file" 2>/dev/null | bash "$SCAN" --stdin 2>&1 >/dev/null) \
                || echo "$file: ${reason//$'\n'/; }" >&2
        done
    fi
    return $found
}

explain() {
    echo "secret-scan: nothing was committed. Take the value out (keys stay under ~/.config/my-reinvent or in the job's secret, the account id, ARNs, bucket names and deployed addresses stay out of the repository), then commit again." >&2
}

if [ "${1:-}" = "--files" ]; then
    shift
    scan_files "$@" || { explain; exit 1; }
    exit 0
fi

# PreToolUse
COMMAND=$(jq -r '.tool_input.command // empty' 2>/dev/null)
[[ "$COMMAND" =~ git[[:space:]]+([^|;&]*[[:space:]])?commit ]] || exit 0

if [[ "$COMMAND" =~ commit[[:space:]]([^|;&]*[[:space:]])?--no-verify ]]; then
    echo "secret-scan: blocked (--no-verify skips the hooks of this repository; commit without it)" >&2
    exit 2
fi

cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" 2>/dev/null || exit 0
git rev-parse --git-dir >/dev/null 2>&1 || exit 0

mapfile -t FILES < <(git diff --cached --name-only --diff-filter=ACMR 2>/dev/null)
# `git add ... && git commit` and `commit -a` stage their files after this hook has run,
# so the modified and the untracked (not ignored) files are read too.
if [[ "$COMMAND" =~ git[[:space:]]+add || "$COMMAND" =~ commit[[:space:]]+(.*[[:space:]])?(-[a-zA-Z]*a[a-zA-Z]*|--all)([[:space:]]|$) ]]; then
    mapfile -t -O "${#FILES[@]}" FILES < <(git ls-files -m -o --exclude-standard 2>/dev/null)
fi
[ "${#FILES[@]}" -eq 0 ] && exit 0

mapfile -t FILES < <(printf '%s\n' "${FILES[@]}" | sort -u)
scan_files "${FILES[@]}" || { explain; exit 2; }
exit 0
