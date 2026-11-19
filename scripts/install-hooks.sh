#!/bin/bash
# Install git hooks. Usage: bash scripts/install-hooks.sh
set -e
HOOKS_DIR="$(git rev-parse --git-path hooks)"

cat > "$HOOKS_DIR/commit-msg" << 'HOOK'
#!/bin/bash
# Remove the lines that credit an AI assistant, so none appears as a contributor: Co-Authored-By and
# Claude-Session trailers (any case, also indented) and a line that is only a link to an assistant's session.
sed -i -E '/^[[:space:]]*(co-authored-by|claude-session):/Id; /^[[:space:]]*https:\/\/claude\.ai\/code\/session_[A-Za-z0-9_-]+[[:space:]]*$/d' "$1"
sed -i -e :a -e '/^\n*$/{$d;N;ba' -e '}' "$1"
HOOK
chmod +x "$HOOKS_DIR/commit-msg"

cat > "$HOOKS_DIR/pre-commit" << 'HOOK'
#!/bin/bash
exec bash "$(git rev-parse --show-toplevel)/scripts/secret-scan.sh"
HOOK
chmod +x "$HOOKS_DIR/pre-commit"

# Remember the values of this AWS environment that have no shape a pattern could find (the account id,
# the bucket names, the site address, the distribution id) in the local git config, never in the
# repository, so the secret scan can block them wherever they appear in a diff. Nothing is printed.
ROOT="$(git rev-parse --show-toplevel)"
remember() { # $1 = value
  [ -n "$1" ] || return 0
  git config --local --get-all myreinvent.blocked 2>/dev/null | grep -qxF -- "$1" && return 0
  git config --local --add myreinvent.blocked "$1"
}
account=""
if command -v aws >/dev/null 2>&1; then
  account="$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)"
fi
if [[ "$account" =~ ^[0-9]{12}$ ]]; then
  remember "$account"
elif ! git config --local --get-all myreinvent.blocked 2>/dev/null | grep -qE '^[0-9]{12}$'; then
  # What STS answered is not printed: it may be the id in a shape the check above did not expect.
  echo "the AWS account id is not recorded: the secret scan will not block it until this script is run again with credentials" >&2
fi
if command -v terraform >/dev/null 2>&1; then
  for output in base:content_bucket base:alb_security_group_id edge:site_domain edge:distribution_id edge:log_bucket; do
    stack="${output%%:*}"
    [ -f "$ROOT/infra/terraform/$stack/terraform.tfstate" ] || continue
    value="$(terraform -chdir="$ROOT/infra/terraform/$stack" output -raw "${output##*:}" 2>/dev/null || true)"
    # A value with white space is an error text of terraform, not an output.
    [[ "$value" =~ ^[A-Za-z0-9._-]{8,}$ ]] && remember "$value"
  done
fi
echo "git hooks installed"
