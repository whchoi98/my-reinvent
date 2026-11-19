#!/bin/bash
# After a file was written or edited, say which documents and generated files go with it.
# PostToolUse (Write|Edit) calls it; Claude Code hands the event over as JSON on stdin.
# By hand or from the tests, give the path as the argument.
# A module's CLAUDE.md is looked for from the directory of the file up to the root of the module.

if [ "$#" -ge 1 ]; then
    FILE_PATH="$1"
    FROM_HOOK=false
else
    FILE_PATH=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
    FROM_HOOK=true
fi
[ -z "$FILE_PATH" ] && exit 0

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$PROJECT_DIR" 2>/dev/null || exit 0
FILE_PATH="${FILE_PATH#"$PROJECT_DIR"/}"
FILE_PATH="${FILE_PATH#./}"

# The source directories of this project. Each is a module with a CLAUDE.md of its own.
# docs is not a source; data and dist are local folders git does not track.
SOURCE_ROOTS="infra k8s scripts src tests tools web"

MESSAGES=()

for ROOT in $SOURCE_ROOTS; do
    if [[ "$FILE_PATH" == ${ROOT}/* ]]; then
        DIR=$(dirname "$FILE_PATH")
        FOUND_CLAUDE=false
        CHECK_DIR="$DIR"
        while [ "$CHECK_DIR" != "." ] && [ -n "$CHECK_DIR" ]; do
            if [ -f "$CHECK_DIR/CLAUDE.md" ]; then
                FOUND_CLAUDE=true
                break
            fi
            [ "$CHECK_DIR" = "$ROOT" ] && break
            CHECK_DIR=$(dirname "$CHECK_DIR")
        done
        if ! $FOUND_CLAUDE; then
            MESSAGES+=("[doc-sync] $ROOT/CLAUDE.md is missing. Write the module's document (Role, Key Files, Rules).")
        fi
        break
    fi
done

# What goes with the file that changed. The rules themselves are in CLAUDE.md.
case "$FILE_PATH" in
    */CLAUDE.md) ;;   # the module's document itself
    tests/hooks/*|tests/structure/*|tests/fixtures/*|tests/run-all.sh)
        MESSAGES+=("[doc-sync] The harness tests changed. Run bash tests/run-all.sh, and break what a new check guards once to see it fail.")
        ;;
    tests/*) ;;
    web/*.test.ts|web/*.test.tsx) ;;
    src/reinvent/generate/*.py)
        MESSAGES+=("[doc-sync] Generation code changed. Every generation job uses Sonnet 5.5 (src/reinvent/config.py) and session titles are never translated. A changed prompt takes effect on stored records only when the version constant of its generator changes, and a regeneration is paid: only with the owner's approval. Bring docs/reference/agent-llm.md in line.")
        ;;
    src/reinvent/collectors/*.py)
        MESSAGES+=("[doc-sync] A collector changed. It reads only the sources the design names, and the bot check of YouTube is not worked around (captions come from a PC). The What's New walk stays unfiltered and is done twice with two page sizes. The refresh job uses the change only after a new image, which needs the owner's approval. Bring docs/reference/data.md in line.")
        ;;
    src/reinvent/normalize/*.py|src/reinvent/store.py)
        MESSAGES+=("[doc-sync] The model or the public files changed. The loaders under web/lib read the same files: a changed path or field is changed on both sides, and in docs/api-reference.md and docs/reference/data.md.")
        ;;
    src/reinvent/refresh.py|src/reinvent/mirror.py|scripts/refresh-entrypoint.sh|Dockerfile.pipeline|k8s/pipeline/*)
        MESSAGES+=("[doc-sync] The refresh job changed. It runs four times a day in the cluster and publishes what it makes: its guards and limits stay, it never prints a value of its secret, and a new image or an applied manifest needs the owner's approval. Bring docs/runbooks/deploy.md and docs/reference/infrastructure.md in line.")
        ;;
    src/*.py)
        MESSAGES+=("[doc-sync] Pipeline code changed. Run uv run pytest -q. A new command of the CLI goes into README.md (Usage) and docs/api-reference.md.")
        ;;
    infra/terraform/edge/content-security-policy.txt)
        MESSAGES+=("[doc-sync] The content security policy changed. Terraform, scripts/preview-site.mjs and scripts/verify-site.sh all read this file; the deployed site has the new policy only after an apply of the edge stack, which needs the owner's approval. Bring docs/reference/security.md in line.")
        ;;
    infra/*)
        MESSAGES+=("[doc-sync] A Terraform file changed. No apply without the owner's approval, no plan output in a file or a report, and no account id, ARN, bucket name or address in the files. Bring the Infrastructure tables of docs/architecture.md and docs/reference/iac.md in line.")
        ;;
    k8s/*)
        MESSAGES+=("[doc-sync] A manifest changed. The cluster is shared: only the namespace reinvent, the NodePool reinvent and its EC2NodeClass are ours. An apply needs the owner's approval, and image references stay in the .image files git does not track. Bring docs/runbooks/deploy.md and docs/reference/infrastructure.md in line.")
        ;;
    scripts/secret-scan.sh|scripts/install-hooks.sh)
        MESSAGES+=("[doc-sync] The secret scan or the git hooks changed. Run bash tests/run-all.sh, then bash scripts/install-hooks.sh to install them here, and bring docs/reference/security.md in line.")
        ;;
    scripts/publish-data.sh|scripts/pull-data.sh|scripts/push-captions.sh|scripts/build-web.sh|scripts/build-pipeline.sh)
        MESSAGES+=("[doc-sync] A script that changes the bucket or the registry changed. Running it needs the owner's approval; before a publish the cluster's files are pulled (scripts/pull-data.sh --cluster) and no refresh job is running. Run uv run pytest -q (the scripts have tests) and bring docs/runbooks/deploy.md and .claude/commands/deploy.md in line.")
        ;;
    scripts/*)
        MESSAGES+=("[doc-sync] A script changed. If its steps or flags changed, bring docs/onboarding.md, the Usage section of README.md and docs/runbooks/deploy.md in line.")
        ;;
    tools/pc-captions/*)
        MESSAGES+=("[doc-sync] The PC caption kit changed. The owner runs it on a PC, so the kit has to be handed over again, and tools/pc-captions/README.md (Korean) follows the scripts.")
        ;;
    tools/*) ;;
    web/lib/text/*)
        MESSAGES+=("[doc-sync] Screen text changed. web/lib/text/ko.ts and web/lib/text/en.ts hold the same keys; session titles are never translated; Korean text has no em dash, middle dot, arrow or emoji. Run npm test --prefix web.")
        ;;
    web/lib/chat/*|web/app/api/*)
        MESSAGES+=("[doc-sync] Chat code changed. The chatbot uses Haiku 5.5 and nothing else, and the limits per visitor stay. If a route, a status code or a field changed, bring docs/api-reference.md, docs/reference/api.md and docs/reference/agent-llm.md in line. Run npm test --prefix web.")
        ;;
    web/app/globals.css|web/components/*|web/app/*)
        MESSAGES+=("[doc-sync] Screen code changed. Colours and sizes come from the tokens of web/app/globals.css, texts from web/lib/text. Run npm test --prefix web, and look at the page in a browser before calling it done (scripts/preview-web.sh). Bring docs/reference/frontend.md and docs/reference/ui.md in line when a view or a token changed.")
        ;;
    web/*)
        MESSAGES+=("[doc-sync] Web code changed. Run npm test --prefix web. The site reads its content from files the pipeline publishes: a changed path or field is changed on both sides.")
        ;;
esac

# An architecture change without any ADR: say where decisions go.
if [[ "$FILE_PATH" == docs/architecture.md ]]; then
    ADR_COUNT=$(find docs/decisions -name 'ADR-*.md' 2>/dev/null | wc -l)
    if [ "$ADR_COUNT" -eq 0 ]; then
        MESSAGES+=("[doc-sync] There is no ADR yet. A decision made by weighing alternatives goes into docs/decisions/ (/project-init:add-adr).")
    fi
fi

[ "${#MESSAGES[@]}" -eq 0 ] && exit 0

if $FROM_HOOK; then
    # additionalContext reaches Claude without blocking the finished tool call. Plain text on stdout would not.
    printf '%s\n' "${MESSAGES[@]}" | jq -Rs '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: .}}'
else
    printf '%s\n' "${MESSAGES[@]}"
fi
exit 0
