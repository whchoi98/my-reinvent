#!/bin/bash
# The structure of the project and of its documents (sourced and run by tests/run-all.sh).
# The variables and functions of this file start with ST_ and st_.

# One language section of a bilingual document. $1 file, $2 english|korean
st_section() {
    if [ "$2" = english ]; then
        sed -n '/<a id="english"><\/a>/,/<a id="korean"><\/a>/p' "$1" | sed '$d'
    else
        sed -n '/<a id="korean"><\/a>/,$p' "$1"
    fi
}
# Without the lines inside code blocks (a # in a code comment is no heading).
st_outside_code() { awk '/^```/{inside=!inside; next} !inside'; }
st_count() { grep -cE -- "$1" || true; }
ST_HANGUL='[\x{AC00}-\x{D7A3}]'

# --- files at the root ---
for ST_FILE in CLAUDE.md README.md CHANGELOG.md .gitignore .dockerignore .env.example .editorconfig .mcp.json pyproject.toml \
               Dockerfile.pipeline web/Dockerfile web/package.json; do
    assert_file_exists "root: $ST_FILE" "$ST_FILE"
done
assert_json_valid ".mcp.json is JSON" ".mcp.json"
assert_eq ".mcp.json has the key mcpServers" "object" "$(jq -r '.mcpServers | type' .mcp.json 2>/dev/null || true)"

# --- CLAUDE.md has its sections ---
for ST_HEAD in "Overview" "Tech Stack" "Project Structure" "Conventions" "Key Commands" "Auto-Sync Rules" "Implementation References"; do
    grep -qx "## $ST_HEAD" CLAUDE.md && pass "CLAUDE.md: section '$ST_HEAD'" || fail "CLAUDE.md: section '$ST_HEAD'" "no such heading"
done
# The rules a session must not lose, looked for in the Conventions section only: the same words elsewhere
# (the model names in Tech Stack) must not stand in for a rule that was taken out.
ST_RULES=$(sed -n '/^## Conventions/,/^## Key Commands/p' CLAUDE.md)
for ST_WORD in "명시적인 승인" "--no-verify" "ap-northeast-2" "123456789012" "pkill -f" "Haiku 5.5만 쓴다" "글 생성은 Sonnet 5.6이다" \
               "번역하지 않는다" "scripts/pull-data.sh --cluster" "reinvent\` 네임스페이스" "공개 저장소" "강제 푸시는 하지 않는다" \
               "봇 확인을 우회하지 않는다"; do
    printf '%s\n' "$ST_RULES" | grep -qF -- "$ST_WORD" && pass "CLAUDE.md: the rule about '$ST_WORD' is there" \
        || fail "CLAUDE.md: the rule about '$ST_WORD' is there" "not found in Conventions"
done

# --- module documents: the hook's SOURCE_ROOTS and the directories agree ---
ST_ROOTS=$(sed -n 's/^SOURCE_ROOTS="\(.*\)"/\1/p' .claude/hooks/check-doc-sync.sh)
[ -n "$ST_ROOTS" ] && pass "check-doc-sync: SOURCE_ROOTS is read ($ST_ROOTS)" || fail "check-doc-sync: SOURCE_ROOTS is read" "empty"
for ST_ROOT in $ST_ROOTS; do
    assert_file_exists "module document: $ST_ROOT/CLAUDE.md" "$ST_ROOT/CLAUDE.md"
    for ST_HEAD in "Role" "Key Files" "Rules"; do
        grep -qx "## $ST_HEAD" "$ST_ROOT/CLAUDE.md" 2>/dev/null && pass "$ST_ROOT/CLAUDE.md: section '$ST_HEAD'" \
            || fail "$ST_ROOT/CLAUDE.md: section '$ST_HEAD'" "no such heading"
    done
    grep -qF "\`$ST_ROOT\`" CLAUDE.md && pass "CLAUDE.md names the module $ST_ROOT" || fail "CLAUDE.md names the module $ST_ROOT" "not in the list of modules"
done
# A new top-level directory has to be put on one of the two lists. data and dist are local folders git does not track.
ST_NON_SOURCE="docs data dist"
ST_UNKNOWN=""
for ST_DIR in */; do
    ST_DIR="${ST_DIR%/}"
    case " $ST_ROOTS $ST_NON_SOURCE " in *" $ST_DIR "*) ;; *) ST_UNKNOWN="$ST_UNKNOWN $ST_DIR" ;; esac
done
assert_eq "every top-level directory is a source or on the list of the others" "" "$ST_UNKNOWN"

# --- skills: frontmatter and name ---
for ST_DIR in .claude/skills/*/; do
    ST_SKILL=$(basename "$ST_DIR")
    assert_file_exists "skill $ST_SKILL: SKILL.md" "$ST_DIR/SKILL.md"
    head -1 "$ST_DIR/SKILL.md" | grep -qx -- '---' && pass "skill $ST_SKILL: frontmatter starts" \
        || fail "skill $ST_SKILL: frontmatter starts" "the first line is not ---"
    assert_eq "skill $ST_SKILL: name equals the directory" "$ST_SKILL" \
        "$(sed -n '2,/^---$/s/^name: //p' "$ST_DIR/SKILL.md" | head -1)"
    ST_DESC=$(sed -n '2,/^---$/s/^description: //p' "$ST_DIR/SKILL.md" | head -1)
    [ "${#ST_DESC}" -ge 30 ] && pass "skill $ST_SKILL: has a description (${#ST_DESC} characters)" \
        || fail "skill $ST_SKILL: has a description" "missing or too short"
done
for ST_SKILL in project-review refactor release sync-docs; do
    assert_file_exists "skill: $ST_SKILL" ".claude/skills/$ST_SKILL/SKILL.md"
done
[ -d .claude/skills/code-review ] && fail "skills: the built-in /code-review is not shadowed" ".claude/skills/code-review exists" \
    || pass "skills: the built-in /code-review is not shadowed"

# --- agents: .md with frontmatter (.yml files are not loaded) ---
assert_eq "agents: no .yml file" "0" "$(find .claude/agents -name '*.yml' -o -name '*.yaml' | wc -l | tr -d ' ')"
for ST_FILE in .claude/agents/*.md; do
    ST_AGENT=$(basename "$ST_FILE" .md)
    assert_eq "agent $ST_AGENT: name equals the file" "$ST_AGENT" "$(sed -n '2,/^---$/s/^name: //p' "$ST_FILE" | head -1)"
    for ST_KEY in description tools; do
        sed -n '2,/^---$/p' "$ST_FILE" | grep -q "^$ST_KEY: " && pass "agent $ST_AGENT: $ST_KEY" \
            || fail "agent $ST_AGENT: $ST_KEY" "not in the frontmatter"
    done
    # A reviewer reads. It gets no tool that writes, deploys or calls AWS.
    ST_TOOLS=$(sed -n '2,/^---$/s/^tools: //p' "$ST_FILE")
    for ST_WORD in "Write" "Edit" "publish" "install.sh" "kubectl" "terraform" "aws" "uv run"; do
        assert_not_contains "agent $ST_AGENT: no tool '$ST_WORD'" "$ST_TOOLS" "$ST_WORD"
    done
done
assert_file_exists "agent: code-reviewer" ".claude/agents/code-reviewer.md"
assert_file_exists "agent: security-auditor" ".claude/agents/security-auditor.md"

# --- commands ---
for ST_CMD in review test-all deploy; do
    assert_file_exists "command /$ST_CMD" ".claude/commands/$ST_CMD.md"
    sed -n '2,/^---$/p' ".claude/commands/$ST_CMD.md" 2>/dev/null | grep -q "^description: " && pass "command /$ST_CMD: description" \
        || fail "command /$ST_CMD: description" "not in the frontmatter"
done
# The deploy command allows nothing that deploys in advance: the approval of each command would be gone.
ST_ALLOWED=$(sed -n '2,/^---$/s/^allowed-tools: //p' .claude/commands/deploy.md)
for ST_WORD in "scripts/publish" "scripts/build" "scripts/push" "install.sh" "kubectl" "terraform" "aws " "docker"; do
    assert_not_contains "command /deploy: '$ST_WORD' is not allowed in advance" "$ST_ALLOWED" "$ST_WORD"
done
grep -qF "명시적인 승인" .claude/commands/deploy.md && pass "command /deploy: names the approval" || fail "command /deploy: names the approval" "not found"
ST_ALLOWED=$(sed -n '2,/^---$/s/^allowed-tools: //p' .claude/commands/test-all.md)
for ST_WORD in "publish" "build-" "install.sh" "kubectl" "terraform" "aws "; do
    assert_not_contains "command /test-all: nothing with '$ST_WORD' in its tools" "$ST_ALLOWED" "$ST_WORD"
done

# --- the documents are there ---
for ST_FILE in docs/architecture.md docs/onboarding.md docs/api-reference.md docs/decisions/.template.md \
               docs/runbooks/.template.md docs/runbooks/deploy.md docs/reference/INDEX.md web/app/fonts/OFL-D2Coding.txt; do
    assert_file_exists "document: $ST_FILE" "$ST_FILE"
done

# --- bilingual documents: both sections have the same structure ---
for ST_FILE in README.md CHANGELOG.md docs/architecture.md docs/decisions/.template.md docs/runbooks/.template.md docs/reference/*.md; do
    [ -f "$ST_FILE" ] || continue
    ST_EN_LINE=$(grep -n -m1 -x '<a id="english"></a>' "$ST_FILE" | cut -d: -f1)
    ST_KO_LINE=$(grep -n -m1 -x '<a id="korean"></a>' "$ST_FILE" | cut -d: -f1)
    if [ -n "$ST_EN_LINE" ] && [ -n "$ST_KO_LINE" ] && [ "$ST_EN_LINE" -lt "$ST_KO_LINE" ]; then
        pass "$ST_FILE: the english and korean markers are there, in that order"
    else
        fail "$ST_FILE: the english and korean markers are there, in that order" "a marker is missing or the order is wrong"
        continue
    fi
    ST_EN=$(st_section "$ST_FILE" english)
    ST_KO=$(st_section "$ST_FILE" korean)
    assert_eq "$ST_FILE: headings in both sections" \
        "$(printf '%s\n' "$ST_EN" | st_outside_code | st_count '^#{1,4} ')" "$(printf '%s\n' "$ST_KO" | st_outside_code | st_count '^#{1,4} ')"
    assert_eq "$ST_FILE: code fences in both sections" \
        "$(printf '%s\n' "$ST_EN" | st_count '^```')" "$(printf '%s\n' "$ST_KO" | st_count '^```')"
    assert_eq "$ST_FILE: table lines in both sections" \
        "$(printf '%s\n' "$ST_EN" | st_count '^\|')" "$(printf '%s\n' "$ST_KO" | st_count '^\|')"
    assert_eq "$ST_FILE: list items in both sections" \
        "$(printf '%s\n' "$ST_EN" | st_outside_code | st_count '^- ')" "$(printf '%s\n' "$ST_KO" | st_outside_code | st_count '^- ')"
    if printf '%s\n' "$ST_EN" | grep -qP "$ST_HANGUL"; then
        fail "$ST_FILE: no Hangul in the English section" "$(printf '%s\n' "$ST_EN" | grep -m1 -P "$ST_HANGUL" | cut -c1-60)"
    else
        pass "$ST_FILE: no Hangul in the English section"
    fi
    printf '%s\n' "$ST_KO" | grep -qP "$ST_HANGUL" && pass "$ST_FILE: Hangul in the Korean section" \
        || fail "$ST_FILE: Hangul in the Korean section" "none"
done
# The diagrams are the same in both sections.
assert_eq "docs/architecture.md: the Mermaid diagrams of both sections are the same" \
    "$(st_section docs/architecture.md english | sed -n '/^```mermaid/,/^```$/p' | md5sum | cut -d' ' -f1)" \
    "$(st_section docs/architecture.md korean | sed -n '/^```mermaid/,/^```$/p' | md5sum | cut -d' ' -f1)"
[ "$(st_section docs/architecture.md english | st_count '^```mermaid')" -ge 2 ] && pass "docs/architecture.md: two Mermaid diagrams or more" \
    || fail "docs/architecture.md: two Mermaid diagrams or more" "the whole picture and the flow are both needed"

# --- README: its sections, in order ---
assert_eq "README: the sections of the English part" \
    "Overview|Features|Prerequisites|Installation|Usage|Configuration|Project Structure|Testing|API Documentation|Contributing|License|Contact|" \
    "$(st_section README.md english | st_outside_code | sed -n 's/^## //p' | tr '\n' '|')"
assert_eq "README: the sections of the Korean part" \
    "개요|주요 기능|사전 요구 사항|설치 방법|사용법|환경 설정|프로젝트 구조|테스트|API 문서|기여 방법|라이선스|연락처|" \
    "$(st_section README.md korean | st_outside_code | sed -n 's/^## //p' | tr '\n' '|')"
# A license is not claimed while there is no LICENSE file.
if [ -f LICENSE ]; then
    pass "README: the license matches the LICENSE file (a LICENSE file exists)"
else
    st_section README.md english | sed -n '/^## License/,/^## /p' | grep -qi "no license has been chosen" \
        && pass "README: says that no license has been chosen (there is no LICENSE file)" \
        || fail "README: says that no license has been chosen (there is no LICENSE file)" "the License section claims something else"
fi

# --- CHANGELOG: the same versions in both sections, category headings in English ---
ST_EN=$(st_section CHANGELOG.md english)
ST_KO=$(st_section CHANGELOG.md korean)
assert_eq "CHANGELOG: the title" "# Changelog" "$(head -1 CHANGELOG.md)"
assert_contains "CHANGELOG: [Unreleased] in the English section" "$ST_EN" "## [Unreleased]"
assert_contains "CHANGELOG: [Unreleased] in the Korean section" "$ST_KO" "## [Unreleased]"
assert_eq "CHANGELOG: the same versions in both sections" \
    "$(printf '%s\n' "$ST_EN" | grep -oP '^## \[\K[^]]+' | tr '\n' ' ')" "$(printf '%s\n' "$ST_KO" | grep -oP '^## \[\K[^]]+' | tr '\n' ' ')"
assert_eq "CHANGELOG: the category headings of the Korean section are English too" "" \
    "$(printf '%s\n' "$ST_KO" | grep -E '^### ' | grep -vE '^### (Added|Changed|Deprecated|Removed|Fixed|Security)$' | tr '\n' ' ')"
# A version heading needs a tag. Without a remote there is no link to compare with.
ST_TAGGED=$(printf '%s\n' "$ST_EN" | grep -oP '^## \[\K[0-9][^]]*' | tr '\n' ' ')
for ST_VERSION in $ST_TAGGED; do
    git rev-parse -q --verify "refs/tags/v$ST_VERSION" >/dev/null 2>&1 && pass "CHANGELOG: version $ST_VERSION has its tag" \
        || fail "CHANGELOG: version $ST_VERSION has its tag" "no tag v$ST_VERSION"
done
# The link of [Unreleased] points at the repository the remote names (or is absent when there is no remote).
ST_REMOTE=$(git remote get-url origin 2>/dev/null | sed -E 's#^git@github\.com:#https://github.com/#; s#\.git$##')
if [ -z "$ST_REMOTE" ]; then
    grep -qE '^\[[^]]+\]: https?://' CHANGELOG.md && fail "CHANGELOG: no link to a repository that has no remote" "a link definition is there" \
        || pass "CHANGELOG: no link to a repository that has no remote"
else
    for ST_LANG in english korean; do
        st_section CHANGELOG.md "$ST_LANG" | grep -qF "[Unreleased]: $ST_REMOTE/" && pass "CHANGELOG: the link of [Unreleased] in the $ST_LANG section" \
            || fail "CHANGELOG: the link of [Unreleased] in the $ST_LANG section" "no link to $ST_REMOTE"
    done
fi

# --- reference documents: the index and the list in CLAUDE.md agree with the files ---
for ST_FILE in docs/reference/*.md; do
    ST_LAYER=$(basename "$ST_FILE" .md)
    [ "$ST_LAYER" = INDEX ] && continue
    grep -qF "($ST_LAYER.md)" docs/reference/INDEX.md && pass "INDEX.md points at $ST_LAYER.md" \
        || fail "INDEX.md points at $ST_LAYER.md" "not in the index"
    sed -n '/<!-- AUTO-MANAGED:references -->/,/<!-- \/AUTO-MANAGED -->/p' CLAUDE.md | grep -qF "(docs/reference/$ST_LAYER.md)" \
        && pass "CLAUDE.md points at docs/reference/$ST_LAYER.md" || fail "CLAUDE.md points at docs/reference/$ST_LAYER.md" "not in the AUTO-MANAGED block"
done
ST_MISSING=""
while IFS= read -r ST_LINK; do
    [ -f "$ST_LINK" ] || ST_MISSING="$ST_MISSING $ST_LINK"
done < <(sed -n '/<!-- AUTO-MANAGED:references -->/,/<!-- \/AUTO-MANAGED -->/p' CLAUDE.md | grep -oP '\]\(\K[^)]+(?=\))' | sort -u)
assert_eq "CLAUDE.md: every reference it lists is there" "" "$ST_MISSING"
ST_MISSING=""
while IFS= read -r ST_LINK; do
    [ -f "docs/reference/$ST_LINK" ] || ST_MISSING="$ST_MISSING $ST_LINK"
done < <(grep -oP '\]\(\K[a-z-]+\.md(?=\))' docs/reference/INDEX.md | sort -u)
assert_eq "INDEX.md: every file it points at is there" "" "$ST_MISSING"

# --- the paths the documents name exist ---
# Of what stands in backticks only the shape of a path is looked at: a directory separator and no placeholder.
# Left out: object keys of the bucket, MIME types, placeholders, branch names, and local files git does not track.
st_paths() { grep -oP '`[^`]+`' "$1" | tr -d '`' | grep -P '^\.?[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+/?$|^[A-Za-z0-9_-]+/$' \
    | grep -vE '^(raw|work|public|inbox)/|^(application|text|image|font)/|^\.env|^\.venv|node_modules|^web/public/(data|img)|^web/\.next|^data/|^dist/|^\.superpowers/|^\.terraform/|\.tfstate|/\.image$|ADR-NNN|settings\.local\.json|^(feat|fix|test|docs|chore)/[a-z0-9-]+$' | sort -u; }
for ST_FILE in CLAUDE.md README.md docs/architecture.md docs/reference/*.md docs/onboarding.md docs/api-reference.md \
               .claude/commands/*.md .claude/skills/*/SKILL.md .claude/agents/*.md; do
    [ -f "$ST_FILE" ] || continue
    ST_MISSING=""
    while IFS= read -r ST_PATH; do
        [ -e "$ST_PATH" ] || ST_MISSING="$ST_MISSING $ST_PATH"
    done < <(st_paths "$ST_FILE")
    assert_eq "$ST_FILE: every path it names is there" "" "$ST_MISSING"
done
# A module's document names paths from the module or from the root.
for ST_ROOT in $ST_ROOTS; do
    ST_MISSING=""
    while IFS= read -r ST_PATH; do
        [ -e "$ST_ROOT/$ST_PATH" ] || [ -e "$ST_PATH" ] || ST_MISSING="$ST_MISSING $ST_PATH"
    done < <(st_paths "$ST_ROOT/CLAUDE.md")
    assert_eq "$ST_ROOT/CLAUDE.md: every path it names is there" "" "$ST_MISSING"
    # The first column of Key Files: file names without a separator are looked for in the module.
    ST_MISSING=""
    while IFS= read -r ST_PATH; do
        [ -e "$ST_ROOT/$ST_PATH" ] || [ -e "$ST_PATH" ] || ST_MISSING="$ST_MISSING $ST_PATH"
    done < <(sed -n '/^## Key Files/,/^## Rules/p' "$ST_ROOT/CLAUDE.md" | grep -E '^\| `' | cut -d'|' -f2 | grep -oP '`[^`]+`' | tr -d '`' | sort -u)
    assert_eq "$ST_ROOT/CLAUDE.md: every file of Key Files is there" "" "$ST_MISSING"
done
# In the architecture document a list item that starts in bold is a component, named by its path.
ST_MISSING=""
while IFS= read -r ST_PATH; do
    [ -e "$ST_PATH" ] || ST_MISSING="$ST_MISSING $ST_PATH"
done < <(grep -oP '^- \*\*\K[^*]+(?=\*\*)' docs/architecture.md | sort -u)
assert_eq "docs/architecture.md: every component's path is there" "" "$ST_MISSING"
# The commands CLAUDE.md gives name scripts that exist.
ST_MISSING=""
while IFS= read -r ST_PATH; do
    [ -e "$ST_PATH" ] || ST_MISSING="$ST_MISSING $ST_PATH"
done < <(sed -n '/^## Key Commands/,/^## Auto-Sync Rules/p' CLAUDE.md | grep -oE '(scripts|tests)/[A-Za-z0-9_./-]+\.(py|sh)' | sort -u)
assert_eq "CLAUDE.md: every script of Key Commands is there" "" "$ST_MISSING"

# --- nothing that identifies the account or its owner in the documents and tools made here ---
ST_LEAK=""
for ST_FILE in CLAUDE.md README.md CHANGELOG.md .env.example docs/architecture.md docs/onboarding.md docs/api-reference.md \
               docs/reference/*.md docs/decisions/.template.md docs/runbooks/.template.md \
               src/CLAUDE.md web/CLAUDE.md infra/CLAUDE.md k8s/CLAUDE.md scripts/CLAUDE.md tools/CLAUDE.md tests/CLAUDE.md \
               .claude/settings.json .claude/commands/*.md .claude/skills/*/SKILL.md .claude/agents/*.md .claude/hooks/*.sh scripts/*.sh \
               web/app/fonts/README.md web/app/fonts/OFL-D2Coding.txt; do
    [ -f "$ST_FILE" ] || continue
    # The documentation account and the documentation domain are the two values the scan allows by name.
    sed 's/123456789012//g; s/000000000000//g; s/d111111abcdef8\.cloudfront\.net//g' "$ST_FILE" \
        | grep -qE '(^|[^0-9])[0-9]{12}([^0-9]|$)|[a-z0-9]{6,}\.cloudfront\.net|\.elb\.amazonaws\.com|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|net|kr|org)' \
        && ST_LEAK="$ST_LEAK $ST_FILE"
done
assert_eq "no account id, deployed domain or e-mail address in the documents and tools" "" "$ST_LEAK"

# --- .gitignore and .env.example ---
ST_IGNORE=$(cat .gitignore)
for ST_RULE in ".env" ".env.*" "!.env.example" ".claude/settings.local.json" "node_modules/" ".venv/" "data/" "dist/" \
               "*.tfstate" "*.tfvars" ".kubeconfig" "k8s/web/.image" "k8s/pipeline/.image"; do
    printf '%s\n' "$ST_IGNORE" | grep -qxF -- "$ST_RULE" && pass ".gitignore: $ST_RULE" || fail ".gitignore: $ST_RULE" "no such rule"
done
assert_eq ".env.example: no variable has a value" "" "$(grep -E '^[A-Za-z_]+=.+' .env.example | cut -d= -f1 | tr '\n' ' ')"
# Every variable the pipeline and the site read from the environment is named in the example.
ST_MISSING=""
while IFS= read -r ST_NAME; do
    grep -q "^$ST_NAME=" .env.example || ST_MISSING="$ST_MISSING $ST_NAME"
done < <({ grep -rhoE 'environ(\.get)?[(\[]"[A-Z_]+"' src | grep -oE '[A-Z_]{3,}'
           grep -rhoE '(process\.env|env)\.[A-Z][A-Z_]+' web/app web/lib --include='*.ts' --include='*.tsx' | grep -oE '[A-Z][A-Z_]+$'
         } | grep -vx 'NODE_ENV' | sort -u)
assert_eq ".env.example: names every variable the code reads" "" "$ST_MISSING"
# The images do not carry the documents of the modules.
grep -qxF '**/CLAUDE.md' .dockerignore && pass ".dockerignore: the module documents stay out of the refresh image" \
    || fail ".dockerignore: the module documents stay out of the refresh image" "no rule **/CLAUDE.md"
grep -qxF 'CLAUDE.md' web/.dockerignore && pass "web/.dockerignore: the module document stays out of the web image" \
    || fail "web/.dockerignore: the module document stays out of the web image" "no rule CLAUDE.md"

# --- the scripts of the harness ---
for ST_FILE in scripts/setup.sh scripts/install-hooks.sh scripts/secret-scan.sh tests/run-all.sh; do
    assert_file_executable "$ST_FILE is executable" "$ST_FILE"
    assert_bash_syntax "$ST_FILE is valid bash" "$ST_FILE"
done
# Setting up changes nothing in AWS.
grep -vE '^[[:space:]]*#' scripts/setup.sh | grep -qE '(^|[^A-Za-z_.-])aws [a-z0-9-]+ [a-z-]+|(^|[^A-Za-z_.-])kubectl (apply|delete|create|patch|scale|set|rollout)|(^|[^A-Za-z_.-])terraform (-chdir=[^ ]+ )?(init|plan|apply|destroy)|(^|[^A-Za-z_.-])docker (build|push|run|login)|scripts/(publish|build|push)|install\.sh (apply|run-now|put-secret)' \
    && fail "scripts/setup.sh: calls neither AWS nor a deployment" "a call is in the script" || pass "scripts/setup.sh: calls neither AWS nor a deployment"

# --- the test files do not overwrite the runner's variables ---
assert_eq "no test file assigns a counter of the runner" "" \
    "$(grep -lE '^[[:space:]]*(TOTAL|PASSED|FAILED|SKIPPED|FAILURES|FILTER|PROJECT_ROOT|TEST_TMP)=' tests/*/test-*.sh | tr '\n' ' ')"
head -16 tests/run-all.sh | grep -q '^set -uo pipefail' && pass "run-all.sh: no set -e" \
    || fail "run-all.sh: no set -e" "with -e a grep that finds nothing ends the run"
