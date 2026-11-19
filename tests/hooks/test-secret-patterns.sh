#!/bin/bash
# What the secret scan blocks and what it lets through. The real scan is run: .claude/hooks/secret-scan.sh --files,
# which hands the files to scripts/secret-scan.sh (sourced and run by tests/run-all.sh).
# The samples are read from tests/fixtures/ and put together at run time. The variables of this file start with SP_.

SP_SCANNER=".claude/hooks/secret-scan.sh"

# --- blocked: every sample, in a .txt and in a .md file, and what was found is not printed ---
while IFS=$'\t' read -r SP_NAME SP_PREFIX SP_BODY; do
    [[ -z "$SP_NAME" || "$SP_NAME" == \#* ]] && continue
    for SP_EXT in txt md; do
        SP_SAMPLE="$TEST_TMP/blocked-sample.$SP_EXT"
        printf 'before %s%s after\n' "$SP_PREFIX" "$SP_BODY" > "$SP_SAMPLE"
        SP_ERR=$(bash "$SP_SCANNER" --files "$SP_SAMPLE" 2>&1 >/dev/null; echo "exit=$?")
        if printf '%s\n' "$SP_ERR" | grep -qx 'exit=1'; then
            pass "blocked ($SP_EXT): $SP_NAME"
        else
            fail "blocked ($SP_EXT): $SP_NAME" "the scan let the sample through"
        fi
    done
    assert_not_contains "the value is not printed: $SP_NAME" "$SP_ERR" "$SP_BODY"
    SP_SEEN="${SP_SEEN:-}$SP_ERR"$'\n'
done < tests/fixtures/secret-samples.txt
# Every check of the scan is set off by a sample: a check without one could stop working unnoticed.
while IFS= read -r SP_LABEL; do
    printf '%s\n' "${SP_SEEN:-}" | grep -qF "blocked ($SP_LABEL)" && pass "a sample sets off the check: $SP_LABEL" \
        || fail "a sample sets off the check: $SP_LABEL" "no sample in tests/fixtures/secret-samples.txt is blocked by it"
done < <(sed -n 's/^check "\([^"]*\)".*/\1/p' scripts/secret-scan.sh)

# --- let through: none of these lines may be blocked ---
while IFS= read -r SP_LINE; do
    [ -z "$SP_LINE" ] && continue
    SP_SAMPLE="$TEST_TMP/passing-sample.md"
    printf '%s\n' "$SP_LINE" > "$SP_SAMPLE"
    if bash "$SP_SCANNER" --files "$SP_SAMPLE" >/dev/null 2>&1; then
        pass "let through: ${SP_LINE:0:48}"
    else
        fail "let through: ${SP_LINE:0:48}" "a line that holds no secret was blocked"
    fi
done < tests/fixtures/false-positives.txt

# --- the repository itself passes: what git tracks and the new files that are not ignored ---
if git rev-parse --git-dir >/dev/null 2>&1; then
    mapfile -t SP_FILES < <(git ls-files 2>/dev/null; git ls-files -o --exclude-standard 2>/dev/null)
    if [ "${#SP_FILES[@]}" -gt 0 ] && bash "$SP_SCANNER" --files "${SP_FILES[@]}" >/dev/null 2>&1; then
        pass "the repository: ${#SP_FILES[@]} tracked and new files pass the scan"
    else
        fail "the repository: tracked and new files pass the scan" "$(bash "$SP_SCANNER" --files "${SP_FILES[@]}" 2>&1 | head -3 | tr '\n' ' ')"
    fi
else
    skip "the repository: tracked and new files pass the scan" "not a git repository"
fi

# --- names that are never committed, and the one example that is ---
for SP_PATH in .env .env.local web/.env.local .claude/settings.local.json .kubeconfig infra/terraform/edge/terraform.tfstate \
               infra/terraform/edge/terraform.tfstate.backup infra/terraform/base/local.tfvars k8s/web/.image k8s/pipeline/.image; do
    bash "$SP_SCANNER" --files "$SP_PATH" >/dev/null 2>&1 \
        && fail "never committed: $SP_PATH" "the scan let it through" \
        || pass "never committed: $SP_PATH"
done
for SP_PATH in .env.example infra/terraform/base/terraform.tfvars.example; do
    bash "$SP_SCANNER" --files "$SP_PATH" >/dev/null 2>&1 \
        && pass "the example without values passes: $SP_PATH" || fail "the example without values passes: $SP_PATH" "blocked"
done
# The names are judged without the files being read.
SP_ERR=$(bash "$SP_SCANNER" --files .env.local 2>&1 >/dev/null)
assert_contains "a dotenv file is blocked by its name" "$SP_ERR" "never committed"

# --- git agrees: the example is tracked, the files that are never committed are ignored ---
if git rev-parse --git-dir >/dev/null 2>&1; then
    git check-ignore -q .env.example && fail ".gitignore: .env.example is not ignored" "ignored" || pass ".gitignore: .env.example is not ignored"
    for SP_PATH in .env .env.local .claude/settings.local.json .kubeconfig infra/terraform/edge/terraform.tfstate \
                   infra/terraform/base/local.tfvars k8s/web/.image k8s/pipeline/.image; do
        git check-ignore -q "$SP_PATH" && pass ".gitignore: $SP_PATH is ignored" || fail ".gitignore: $SP_PATH is ignored" "not ignored"
    done
fi

# --- the checks themselves ---
# A check whose expression does not compile says so and blocks. On empty input every check must stay silent.
SP_ERR=$(printf '' | bash scripts/secret-scan.sh --stdin 2>&1; echo "exit=$?")
assert_eq "every check of the scan compiles and empty input passes" "exit=0" "$SP_ERR"
# A copy of the scan with one more check, whose expression is broken on purpose.
SP_BROKEN="$TEST_TMP/broken-scan.sh"
sed 's/^exit \$fail$/check "broken on purpose" "[a-"\nexit $fail/' scripts/secret-scan.sh > "$SP_BROKEN"
assert_eq "the copy of the scan has the broken check" "1" "$(grep -c '^check "broken on purpose"' "$SP_BROKEN" || true)"
SP_ERR=$(printf 'nothing to find\n' | bash "$SP_BROKEN" --stdin 2>&1; echo "exit=$?")
assert_contains "a check that cannot compile blocks" "$SP_ERR" "exit=1"
assert_contains "a check that cannot compile says so" "$SP_ERR" "could not run"
SP_COUNT=$(grep -cE '^check "' scripts/secret-scan.sh || true)
[ "$SP_COUNT" -ge 14 ] && pass "the scan has its checks ($SP_COUNT)" || fail "the scan has its checks" "$SP_COUNT found"
# One list of checks: the Claude Code hook has no expression of its own.
SP_OWN=$(grep -cE 'AKIA|AIza|PRIVATE KEY|cloudfront|dkr\.ecr|YOUTUBE_' "$SP_SCANNER" || true)
assert_eq "the hook holds no check of its own" "0" "$SP_OWN"
grep -q 'scripts/secret-scan.sh' "$SP_SCANNER" && pass "the hook runs scripts/secret-scan.sh" \
    || fail "the hook runs scripts/secret-scan.sh" "the script is not named in the hook"
# The scan reads Markdown too: most of what is written here is Markdown.
assert_not_contains "the hook skips no file by its ending" "$(grep -E 'SKIP|\*\.md' "$SP_SCANNER" || true)" ".md"
