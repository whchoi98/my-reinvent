#!/bin/bash
# Block commits that add secrets, identifiers of the AWS account or deployed addresses.
# The repository is public: what a commit publishes cannot be taken back.
#
#   bash scripts/secret-scan.sh           the git pre-commit hook: scans the lines the staged diff adds
#   bash scripts/secret-scan.sh --stdin   scans the text on standard input with the same checks
#                                         (.claude/hooks/secret-scan.sh hands it what a commit is about to add)
#
# What it finds is never printed, only the name of the check. Allowed, so tests and examples can use them:
# the documentation account ids 123456789012 and 000000000000 and the documentation domain
# d111111abcdef8.cloudfront.net.
set -u
allowed='s/123456789012//g; s/000000000000//g; s/d111111abcdef8\.cloudfront\.net//g'
if [ "${1:-}" = "--stdin" ]; then
  added=$(sed "$allowed")
  names=""
else
  added=$(git diff --cached --no-color -U0 | grep -E '^\+' | grep -vE '^\+\+\+ ' | sed "$allowed" || true)
  names=$(git diff --cached --name-only --diff-filter=ACMR || true)
fi
fail=0
check() { # $1 = label, $2 = extended regex
  printf '%s\n' "$added" | grep -Eq -- "$2"
  case $? in
    0) echo "secret-scan: blocked ($1)" >&2; fail=1 ;;
    1) ;;
    # grep answers 2 for an expression it cannot compile: without this branch such a check would pass everything.
    *) echo "secret-scan: blocked (the check \"$1\" could not run)" >&2; fail=1 ;;
  esac
}

# Keys.
check "AWS access key id" 'A[KS]IA[0-9A-Z]{16}'
check "private key block" 'BEGIN [A-Z ]*PRIVATE KEY'
check "Google API key" 'AIza[0-9A-Za-z_-]{35}'
check "GitHub token" '(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})'
# A name, closing quotes or brackets, `=` or `:`, then the value after at most one character of any kind
# (a quote, a backtick, `(` or `<`). In a bracket expression `]` must come first to be a member.
# The names alone pass, and so do the short stand-ins the tests use.
check "YouTube API key" "YOUTUBE_API_KEY[]\"']*[[:space:]]*[=:][[:space:]]*.?[0-9A-Za-z_-]{20,}"
check "catalog access value" "(CATALOG_API_PROFILE_ID|CATALOG_WIDGET_ID|rfapiprofileid|rfwidgetid|api_profile_id|widget_id)[]\"']*[[:space:]]*[=:][[:space:]]*.?[0-9A-Za-z]{16,}"
check "chat hash secret" "CHAT_HASH_SECRET[]\"']*[[:space:]]*[=:][[:space:]]*.?[0-9A-Za-z+/=]{20,}"

# The account.
check "AWS account id inside an ARN" 'arn:aws[a-z-]*:[a-z0-9-]*:[a-z0-9-]*:[0-9]{12}:'
check "AWS account id inside a URL-encoded ARN" '%3A[0-9]{12}%3A'
check "AWS account id in an ECR registry name" '[0-9]{12}\.dkr\.ecr\.'

# Where the site is deployed is not part of the repository either.
check "CloudFront domain" '[a-z0-9]{12,16}\.cloudfront\.net'
check "load balancer address" '[A-Za-z0-9-]+\.[a-z0-9-]+\.elb\.amazonaws\.com'
check "EKS endpoint" '[0-9A-Fa-f]{32}\.[a-z0-9-]+\.[a-z0-9-]+\.eks\.amazonaws\.com'
check "AWS resource id" '(^|[^A-Za-z0-9_-])(sg|vpc|subnet|eni|rtb|igw|nat|vpce|eipalloc|i)-[0-9a-f]{8,17}([^A-Za-z0-9]|$)'

# Values of this environment that have no shape of their own (the account id, the bucket names, the
# distribution id). scripts/install-hooks.sh stores them in the local git config, never in the repository.
while IFS= read -r value; do
  [ -n "$value" ] || continue
  if printf '%s\n' "$added" | grep -Fq -- "$value"; then
    echo "secret-scan: blocked (a value of this AWS environment)" >&2
    fail=1
  fi
done < <(git config --get-all myreinvent.blocked 2>/dev/null || true)

# Files that are never committed, whatever they hold: dotenv files, local settings, the kubeconfig,
# Terraform state and variable files, and the image references the build scripts write.
# Only the dotenv example without values is committed.
if printf '%s\n' "$names" \
  | grep -E '(^|/)(\.env(\.[^/]+)?|\.claude/settings\.local\.json|\.kubeconfig|[^/]*\.tfstate(\.[^/]+)?|[^/]*\.tfvars|k8s/[^/]+/\.image)$' \
  | grep -vE '(^|/)\.env\.example$' | grep -q .; then
  echo "secret-scan: blocked (a file that is never committed: dotenv, local settings, kubeconfig, Terraform state or variables, image reference)" >&2
  fail=1
fi
exit $fail
