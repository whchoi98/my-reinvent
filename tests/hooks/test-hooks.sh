#!/bin/bash
# Tests of .claude/hooks/*.sh and .claude/settings.json (sourced and run by tests/run-all.sh).
# The variables of this file start with HK_, so they cannot overwrite the runner's counters.

# --- there, executable, valid bash ---
for HK_NAME in check-doc-sync secret-scan session-context notify; do
    assert_file_exists "$HK_NAME.sh is there" ".claude/hooks/$HK_NAME.sh"
    assert_file_executable "$HK_NAME.sh is executable" ".claude/hooks/$HK_NAME.sh"
    assert_bash_syntax "$HK_NAME.sh is valid bash" ".claude/hooks/$HK_NAME.sh"
done

# --- the hooks are registered in settings.json ---
assert_file_exists "settings.json is there" ".claude/settings.json"
assert_json_valid "settings.json is JSON" ".claude/settings.json"

HK_SETTINGS=$(cat .claude/settings.json)
assert_contains "SessionStart runs session-context.sh" "$(jq -r '.hooks.SessionStart[0].hooks[0].command' .claude/settings.json)" "session-context.sh"
assert_contains "PreToolUse runs secret-scan.sh" "$(jq -r '.hooks.PreToolUse[0].hooks[0].command' .claude/settings.json)" "secret-scan.sh"
assert_contains "PostToolUse runs check-doc-sync.sh" "$(jq -r '.hooks.PostToolUse[0].hooks[0].command' .claude/settings.json)" "check-doc-sync.sh"
assert_contains "Notification runs notify.sh" "$(jq -r '.hooks.Notification[0].hooks[0].command' .claude/settings.json)" "notify.sh"
assert_eq "the PostToolUse matcher is Write|Edit" "Write|Edit" "$(jq -r '.hooks.PostToolUse[0].matcher' .claude/settings.json)"
assert_eq "the PreToolUse matcher is Bash" "Bash" "$(jq -r '.hooks.PreToolUse[0].matcher' .claude/settings.json)"

# A hook reads JSON on stdin. The template's made-up variables must not come back.
assert_not_contains "settings: no made-up environment variable as an argument" "$HK_SETTINGS" "TOOL_INPUT_PATH"
# PreToolUse blocks with exit 2 only. A command that swallows the exit code blocks nothing.
assert_not_contains "PreToolUse keeps the exit code of the scan" "$(jq -r '.hooks.PreToolUse[0].hooks[0].command' .claude/settings.json)" "|| true"

HK_DENY=$(jq -r '.permissions.deny[]' .claude/settings.json)
for HK_RULE in "Bash(rm -rf:*)" "Bash(git push --force:*)" "Bash(git push -f:*)" "Bash(git reset --hard:*)" "Bash(pkill -f:*)" \
               "Read(./.env)" "Read(./infra/terraform/*/terraform.tfstate)"; do
    assert_contains "deny: $HK_RULE" "$HK_DENY" "$HK_RULE"
done
# What changes the cluster, the bucket, the registry, the stacks or the public repository, and what costs
# money, needs the owner's approval every time: asked before it runs, never allowed in advance.
HK_ASK=$(jq -r '.permissions.ask[]' .claude/settings.json)
for HK_RULE in "Bash(scripts/publish-data.sh:*)" "Bash(scripts/push-captions.sh:*)" "Bash(scripts/build-web.sh:*)" \
               "Bash(scripts/build-pipeline.sh:*)" "Bash(k8s/web/install.sh apply:*)" "Bash(k8s/pipeline/install.sh apply:*)" \
               "Bash(k8s/pipeline/install.sh run-now:*)" "Bash(kubectl apply:*)" "Bash(kubectl delete:*)" \
               "Bash(terraform apply:*)" "Bash(terraform -chdir=* apply*)" "Bash(terraform -chdir=* destroy*)" \
               "Bash(uv run reinvent generate:*)" "Bash(uv run reinvent refresh:*)" "Bash(git push:*)"; do
    assert_contains "ask before $HK_RULE" "$HK_ASK" "$HK_RULE"
done
HK_ALLOW=$(jq -r '.permissions.allow[]' .claude/settings.json)
for HK_WORD in "publish" "push" "build-" "install.sh" "kubectl" "terraform" "aws " "reinvent"; do
    assert_not_contains "allow: nothing with '$HK_WORD'" "$HK_ALLOW" "$HK_WORD"
done

# --- check-doc-sync: what it says for which file ---
HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "" 2>&1 || true)
assert_eq "check-doc-sync: an empty path prints nothing" "" "$HK_OUT"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "README.md" 2>&1 || true)
assert_eq "check-doc-sync: a file that is no source is quiet" "" "$HK_OUT"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "web/app/api/chat/route.ts" 2>&1 || true)
assert_contains "check-doc-sync: chat code points at the API reference" "$HK_OUT" "docs/api-reference.md"
assert_contains "check-doc-sync: chat code names the model" "$HK_OUT" "Haiku 5.5"
assert_not_contains "check-doc-sync: finds web/CLAUDE.md" "$HK_OUT" "CLAUDE.md is missing"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "web/app/api/chat/route.test.ts" 2>&1 || true)
assert_eq "check-doc-sync: a test of the site is quiet" "" "$HK_OUT"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "web/components/whatsnew/news-detail.tsx" 2>&1 || true)
assert_contains "check-doc-sync: screen code points at the tokens" "$HK_OUT" "web/app/globals.css"
assert_contains "check-doc-sync: screen code says to look in a browser" "$HK_OUT" "browser"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "web/lib/text/ko.ts" 2>&1 || true)
assert_contains "check-doc-sync: screen text names the rules of Korean text" "$HK_OUT" "em dash"
assert_contains "check-doc-sync: screen text names the rule of session titles" "$HK_OUT" "never translated"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "src/reinvent/generate/insights.py" 2>&1 || true)
assert_contains "check-doc-sync: generation code names the model" "$HK_OUT" "Sonnet 5.5"
assert_contains "check-doc-sync: generation code names the version constant" "$HK_OUT" "version constant"
assert_contains "check-doc-sync: generation code names the approval" "$HK_OUT" "approval"
assert_not_contains "check-doc-sync: finds src/CLAUDE.md" "$HK_OUT" "CLAUDE.md is missing"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "src/reinvent/collectors/whatsnew.py" 2>&1 || true)
assert_contains "check-doc-sync: a collector names the bot check" "$HK_OUT" "not worked around"
assert_contains "check-doc-sync: a collector names the double walk" "$HK_OUT" "twice"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "src/reinvent/normalize/publish.py" 2>&1 || true)
assert_contains "check-doc-sync: the public files point at the readers of the site" "$HK_OUT" "web/lib"
assert_contains "check-doc-sync: the public files point at the API reference" "$HK_OUT" "docs/api-reference.md"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "src/reinvent/refresh.py" 2>&1 || true)
assert_contains "check-doc-sync: the refresh job names the approval" "$HK_OUT" "approval"
assert_contains "check-doc-sync: the refresh job names its secret" "$HK_OUT" "secret"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "src/reinvent/cli.py" 2>&1 || true)
assert_contains "check-doc-sync: other pipeline code says to run the tests" "$HK_OUT" "uv run pytest -q"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "infra/terraform/edge/main.tf" 2>&1 || true)
assert_contains "check-doc-sync: a Terraform file names the approval" "$HK_OUT" "approval"
assert_contains "check-doc-sync: a Terraform file points at its reference" "$HK_OUT" "docs/reference/iac.md"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "infra/terraform/edge/content-security-policy.txt" 2>&1 || true)
assert_contains "check-doc-sync: the policy names who else reads it" "$HK_OUT" "scripts/preview-site.mjs"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "k8s/web/web.yaml" 2>&1 || true)
assert_contains "check-doc-sync: a manifest names the shared cluster" "$HK_OUT" "shared"
assert_contains "check-doc-sync: a manifest names the approval" "$HK_OUT" "approval"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "k8s/pipeline/pipeline.yaml" 2>&1 || true)
assert_contains "check-doc-sync: the job's manifest names the approval" "$HK_OUT" "approval"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "scripts/publish-data.sh" 2>&1 || true)
assert_contains "check-doc-sync: a publish script names the approval" "$HK_OUT" "approval"
assert_contains "check-doc-sync: a publish script names the pull before it" "$HK_OUT" "scripts/pull-data.sh --cluster"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "scripts/secret-scan.sh" 2>&1 || true)
assert_contains "check-doc-sync: the secret scan points at the harness" "$HK_OUT" "bash tests/run-all.sh"
assert_contains "check-doc-sync: the secret scan points at its reference" "$HK_OUT" "docs/reference/security.md"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "tools/pc-captions/collect.sh" 2>&1 || true)
assert_contains "check-doc-sync: the caption kit has to be handed over again" "$HK_OUT" "handed over again"

for HK_ROOT in $(sed -n 's/^SOURCE_ROOTS="\(.*\)"/\1/p' .claude/hooks/check-doc-sync.sh); do
    HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "$HK_ROOT/CLAUDE.md" 2>&1 || true)
    assert_eq "check-doc-sync: the document of $HK_ROOT is quiet about itself" "" "$HK_OUT"
done

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "tests/test_cli.py" 2>&1 || true)
assert_eq "check-doc-sync: a Python test is quiet" "" "$HK_OUT"

HK_OUT=$(bash .claude/hooks/check-doc-sync.sh "tests/hooks/test-hooks.sh" 2>&1 || true)
assert_contains "check-doc-sync: a harness test says to run the harness" "$HK_OUT" "bash tests/run-all.sh"
assert_not_contains "check-doc-sync: finds tests/CLAUDE.md" "$HK_OUT" "CLAUDE.md is missing"

# As a hook it reads JSON on stdin and answers with PostToolUse JSON. Plain text would not reach Claude.
HK_OUT=$(echo "{\"tool_input\":{\"file_path\":\"$PROJECT_ROOT/infra/terraform/edge/main.tf\"}}" \
    | bash .claude/hooks/check-doc-sync.sh 2>&1 || true)
assert_eq "check-doc-sync: as a hook it answers with PostToolUse JSON" "PostToolUse" \
    "$(echo "$HK_OUT" | jq -r '.hookSpecificOutput.hookEventName // empty' 2>/dev/null || true)"
assert_contains "check-doc-sync: as a hook the context carries the message" \
    "$(echo "$HK_OUT" | jq -r '.hookSpecificOutput.additionalContext // empty' 2>/dev/null || true)" "approval"

# The missing module document and the ADR reminder depend on the repository, so they are tried in a temporary one.
HK_SYNC="$TEST_TMP/sync-project"
mkdir -p "$HK_SYNC/src/reinvent" "$HK_SYNC/docs/decisions"
echo "x = 1" > "$HK_SYNC/src/reinvent/a.py"
HK_OUT=$(CLAUDE_PROJECT_DIR="$HK_SYNC" bash .claude/hooks/check-doc-sync.sh "src/reinvent/a.py" 2>&1 || true)
assert_contains "check-doc-sync: says when a module has no document" "$HK_OUT" "src/CLAUDE.md is missing"
echo "# src" > "$HK_SYNC/src/CLAUDE.md"
HK_OUT=$(CLAUDE_PROJECT_DIR="$HK_SYNC" bash .claude/hooks/check-doc-sync.sh "src/reinvent/a.py" 2>&1 || true)
assert_not_contains "check-doc-sync: finds the document at the root of the module" "$HK_OUT" "CLAUDE.md is missing"

HK_OUT=$(CLAUDE_PROJECT_DIR="$HK_SYNC" bash .claude/hooks/check-doc-sync.sh "docs/architecture.md" 2>&1 || true)
assert_contains "check-doc-sync: an architecture change without an ADR says where decisions go" "$HK_OUT" "no ADR yet"
echo "# ADR" > "$HK_SYNC/docs/decisions/ADR-001-x.md"
HK_OUT=$(CLAUDE_PROJECT_DIR="$HK_SYNC" bash .claude/hooks/check-doc-sync.sh "docs/architecture.md" 2>&1 || true)
assert_not_contains "check-doc-sync: quiet about ADRs once there is one" "$HK_OUT" "no ADR yet"

# --- secret-scan as a PreToolUse hook, in a repository of its own ---
HK_OUT=$(echo '{"tool_input":{"command":"ls -la"}}' | bash .claude/hooks/secret-scan.sh 2>&1; echo "exit=$?")
assert_eq "secret-scan: a command that is no commit passes quietly" "exit=0" "$HK_OUT"

HK_SCAN="$TEST_TMP/scan-repo"
mkdir -p "$HK_SCAN"
git -C "$HK_SCAN" init -q
echo '# notes' > "$HK_SCAN/clean.md"
git -C "$HK_SCAN" add clean.md
HK_STATUS=$(echo '{"tool_input":{"command":"git commit -m test"}}' \
    | CLAUDE_PROJECT_DIR="$HK_SCAN" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: a clean file may be committed" "0" "$HK_STATUS"

HK_STATUS=$(echo '{"tool_input":{"command":"git commit --no-verify -m test"}}' \
    | CLAUDE_PROJECT_DIR="$HK_SCAN" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: a commit that skips the hooks is blocked with exit 2" "2" "$HK_STATUS"

# The whole key is put together at run time, so it is in no file of this repository.
HK_KEY_PREFIX="AKIA"
HK_KEY_BODY="IOSFODNN7EXAMPLE"
echo "key: ${HK_KEY_PREFIX}${HK_KEY_BODY}" > "$HK_SCAN/leak.md"
HK_ERR=$(echo '{"tool_input":{"command":"git add -A && git commit -m test"}}' \
    | CLAUDE_PROJECT_DIR="$HK_SCAN" bash .claude/hooks/secret-scan.sh 2>&1 >/dev/null; echo "exit=$?")
assert_contains "secret-scan: a secret not staged yet is blocked on 'git add && commit' with exit 2" "$HK_ERR" "exit=2"
assert_contains "secret-scan: names the file" "$HK_ERR" "leak.md"
assert_contains "secret-scan: names the check" "$HK_ERR" "AWS access key id"
assert_not_contains "secret-scan: does not print what it found" "$HK_ERR" "$HK_KEY_BODY"

HK_STATUS=$(echo '{"tool_input":{"command":"git commit -m test"}}' \
    | CLAUDE_PROJECT_DIR="$HK_SCAN" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: an untracked file is not read by a plain commit" "0" "$HK_STATUS"

git -C "$HK_SCAN" add leak.md
HK_STATUS=$(echo '{"tool_input":{"command":"git commit -m test"}}' \
    | CLAUDE_PROJECT_DIR="$HK_SCAN" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: a staged secret is blocked with exit 2" "2" "$HK_STATUS"
HK_STATUS=$(bash -c "cd '$HK_SCAN' && bash '$PROJECT_ROOT/scripts/secret-scan.sh'" >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: the git pre-commit script blocks the same commit with exit 1" "1" "$HK_STATUS"

# `commit -a` stages a tracked file after the hook has run.
HK_ALL="$TEST_TMP/all-repo"
mkdir -p "$HK_ALL"
git -C "$HK_ALL" init -q
echo 'first' > "$HK_ALL/notes.md"
git -C "$HK_ALL" add notes.md
git -C "$HK_ALL" -c user.name=t -c user.email=t@example.invalid commit -q -m first
echo "key: ${HK_KEY_PREFIX}${HK_KEY_BODY}" >> "$HK_ALL/notes.md"
HK_STATUS=$(echo '{"tool_input":{"command":"git commit -am second"}}' \
    | CLAUDE_PROJECT_DIR="$HK_ALL" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
assert_eq "secret-scan: a secret in a modified file is blocked on 'commit -am' with exit 2" "2" "$HK_STATUS"

# Files that are never committed are blocked whatever they hold, by the hook and by the pre-commit script.
HK_ENV="$TEST_TMP/env-repo"
mkdir -p "$HK_ENV"
git -C "$HK_ENV" init -q
for HK_FILE in ".env.local" ".kubeconfig" "infra/terraform/base/terraform.tfstate" "infra/terraform/edge/terraform.tfstate.backup" \
               "infra/terraform/base/local.tfvars" "k8s/web/.image"; do
    mkdir -p "$HK_ENV/$(dirname "$HK_FILE")"
    echo 'x=1' > "$HK_ENV/$HK_FILE"
    git -C "$HK_ENV" add -f "$HK_FILE"
    HK_STATUS=$(echo '{"tool_input":{"command":"git commit -m x"}}' \
        | CLAUDE_PROJECT_DIR="$HK_ENV" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
    assert_eq "secret-scan: a staged $HK_FILE is blocked by the hook with exit 2" "2" "$HK_STATUS"
    HK_STATUS=$(bash -c "cd '$HK_ENV' && bash '$PROJECT_ROOT/scripts/secret-scan.sh'" >/dev/null 2>&1; echo $?)
    assert_eq "secret-scan: a staged $HK_FILE is blocked by the pre-commit script with exit 1" "1" "$HK_STATUS"
    git -C "$HK_ENV" rm -q --cached -f "$HK_FILE"
done
# The examples without values are committed.
for HK_FILE in ".env.example" "infra/terraform/base/terraform.tfvars.example"; do
    mkdir -p "$HK_ENV/$(dirname "$HK_FILE")"
    echo 'NAME=' > "$HK_ENV/$HK_FILE"
    git -C "$HK_ENV" add -f "$HK_FILE"
    HK_STATUS=$(echo '{"tool_input":{"command":"git commit -m x"}}' \
        | CLAUDE_PROJECT_DIR="$HK_ENV" bash .claude/hooks/secret-scan.sh >/dev/null 2>&1; echo $?)
    assert_eq "secret-scan: a staged $HK_FILE may be committed (hook)" "0" "$HK_STATUS"
    HK_STATUS=$(bash -c "cd '$HK_ENV' && bash '$PROJECT_ROOT/scripts/secret-scan.sh'" >/dev/null 2>&1; echo $?)
    assert_eq "secret-scan: a staged $HK_FILE may be committed (pre-commit script)" "0" "$HK_STATUS"
    git -C "$HK_ENV" rm -q --cached -f "$HK_FILE"
done

# --- session-context ---
HK_OUT=$(bash .claude/hooks/session-context.sh 2>&1 || true)
assert_contains "session-context: the heading" "$HK_OUT" "Project context"
assert_contains "session-context: says where the rules are" "$HK_OUT" "Rules: CLAUDE.md"
assert_contains "session-context: names the approval" "$HK_OUT" "approval"
assert_contains "session-context: counts the documents" "$HK_OUT" "CLAUDE.md files:"
# Nothing that identifies the account may get into the context.
if printf '%s\n' "$HK_OUT" | grep -qE '[0-9]{12}|cloudfront\.net|arn:aws|amazonaws\.com'; then
    fail "session-context: prints no account id, ARN or deployed address" "an identifier is in the output"
else
    pass "session-context: prints no account id, ARN or deployed address"
fi
if grep -vE '^[[:space:]]*#' .claude/hooks/session-context.sh | grep -qE '(^|[^A-Za-z_.-])(aws|curl|wget) '; then
    fail "session-context: calls neither AWS nor the network" "a call is in the script"
else
    pass "session-context: calls neither AWS nor the network"
fi

# --- no assistant among the contributors ---
assert_eq "settings: no attribution on commits" "" "$(jq -r '.attribution.commit' .claude/settings.json)"
assert_eq "settings: no attribution on pull requests" "" "$(jq -r '.attribution.pr' .claude/settings.json)"

# install-hooks.sh asks AWS for the account id when the AWS CLI is there. A PATH without it keeps the test offline.
HK_BIN="$TEST_TMP/bin"
mkdir -p "$HK_BIN"
for HK_TOOL in git cat chmod grep; do
    ln -s "$(command -v "$HK_TOOL")" "$HK_BIN/$HK_TOOL"
done
HK_BASH="$(command -v bash)"
HK_MSG="$TEST_TMP/msg-repo"
mkdir -p "$HK_MSG"
git -C "$HK_MSG" init -q
(cd "$HK_MSG" && PATH="$HK_BIN" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" >/dev/null 2>&1)
assert_file_executable "install-hooks: installs pre-commit" "$HK_MSG/.git/hooks/pre-commit"
assert_file_executable "install-hooks: installs commit-msg" "$HK_MSG/.git/hooks/commit-msg"
assert_contains "install-hooks: pre-commit runs the secret scan" "$(cat "$HK_MSG/.git/hooks/pre-commit" 2>/dev/null)" "scripts/secret-scan.sh"
printf 'feat: sample\n\nBody line.\n\nCo-Authored-By: An Assistant <a@example.invalid>\n  co-authored-by: Bot <b@example.invalid>\nClaude-Session: https://claude.ai/code/session_x1\n\n' \
    > "$HK_MSG/msg.txt"
bash "$HK_MSG/.git/hooks/commit-msg" "$HK_MSG/msg.txt" 2>/dev/null
HK_MSG_OUT=$(cat "$HK_MSG/msg.txt")
assert_not_contains "commit-msg: removes Co-Authored-By in any case" "$(echo "$HK_MSG_OUT" | tr '[:upper:]' '[:lower:]')" "co-authored-by"
assert_not_contains "commit-msg: removes the session trailer" "$HK_MSG_OUT" "Claude-Session"
assert_contains "commit-msg: keeps the subject and the body" "$HK_MSG_OUT" "Body line."
assert_eq "commit-msg: no blank line is left at the end" "Body line." "$(tail -n 1 "$HK_MSG/msg.txt")"

HK_NOGIT="$TEST_TMP/no-git"
mkdir -p "$HK_NOGIT"
HK_STATUS=$(cd "$HK_NOGIT" && GIT_CEILING_DIRECTORIES="$TEST_TMP" PATH="$HK_BIN" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" >/dev/null 2>&1; echo $?)
[ "$HK_STATUS" -ne 0 ] && pass "install-hooks: fails outside a git repository" || fail "install-hooks: fails outside a git repository" "exit 0"

# Without the AWS CLI nothing of the environment is remembered, and the script says so.
assert_eq "install-hooks: remembers nothing without the AWS CLI" "" "$(git -C "$HK_MSG" config --local --get-all myreinvent.blocked 2>/dev/null || true)"
HK_ERR=$(cd "$HK_MSG" && PATH="$HK_BIN" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" 2>&1 >/dev/null)
assert_contains "install-hooks: says that the account id is not recorded" "$HK_ERR" "not recorded"

# With an AWS CLI (a stand-in that answers a made-up id) the id goes into the local git config, once,
# and the scan blocks it wherever it is added. The id is put together at run time.
HK_ACCOUNT="1111$(printf '2222')3333"
HK_AWS="$TEST_TMP/bin-aws"
mkdir -p "$HK_AWS"
for HK_TOOL in git cat chmod grep; do
    ln -s "$(command -v "$HK_TOOL")" "$HK_AWS/$HK_TOOL"
done
printf '#!%s\necho %s\n' "$HK_BASH" "$HK_ACCOUNT" > "$HK_AWS/aws"
chmod +x "$HK_AWS/aws"
(cd "$HK_MSG" && PATH="$HK_AWS" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" >/dev/null 2>&1)
(cd "$HK_MSG" && PATH="$HK_AWS" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" >/dev/null 2>&1)
assert_eq "install-hooks: remembers the account id once" "$HK_ACCOUNT" "$(git -C "$HK_MSG" config --local --get-all myreinvent.blocked 2>/dev/null || true)"
HK_OUT=$(cd "$HK_MSG" && PATH="$HK_AWS" "$HK_BASH" "$PROJECT_ROOT/scripts/install-hooks.sh" 2>&1)
assert_not_contains "install-hooks: does not print the account id" "$HK_OUT" "$HK_ACCOUNT"
echo "the account is $HK_ACCOUNT" > "$HK_MSG/note.md"
git -C "$HK_MSG" add note.md
HK_ERR=$(bash -c "cd '$HK_MSG' && bash '$PROJECT_ROOT/scripts/secret-scan.sh'" 2>&1 >/dev/null; echo "exit=$?")
assert_contains "secret-scan: a remembered value of the environment is blocked" "$HK_ERR" "exit=1"
assert_contains "secret-scan: names the check of the remembered values" "$HK_ERR" "a value of this AWS environment"
assert_not_contains "secret-scan: does not print the remembered value" "$HK_ERR" "$HK_ACCOUNT"

# The hooks of this checkout. A fresh clone has none until scripts/setup.sh ran.
if [ -x "$(git rev-parse --git-path hooks 2>/dev/null)/pre-commit" ]; then
    assert_contains "this checkout: pre-commit runs the secret scan" "$(cat "$(git rev-parse --git-path hooks)/pre-commit")" "scripts/secret-scan.sh"
else
    skip "this checkout: pre-commit runs the secret scan" "the git hooks are not installed (bash scripts/install-hooks.sh)"
fi

# --- notify ---
HK_OUT=$(CLAUDE_NOTIFY_WEBHOOK="" bash .claude/hooks/notify.sh "test" "msg" 2>&1 || true)
assert_eq "notify: nothing happens without a webhook address" "" "$HK_OUT"
