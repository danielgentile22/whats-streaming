#!/usr/bin/env bash
# The one entry point for checks, used by the pre-push hook and by CI.
#
#   scripts/check.sh          full checks
#   scripts/check.sh --fast   same thing here; every check is already fast
#
# No network: tests run against fixtures in test/fixtures.
# Exits non-zero on any failure and ends with one PASS or FAIL line.

set -uo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  ""|--fast) ;;
  *) echo "usage: scripts/check.sh [--fast]" >&2; exit 2 ;;
esac

# Run on the Node version pinned in .node-version, the one CI uses, never on
# whatever `node` comes first on PATH. A check that passes on a newer Node can
# still fail in CI. If the node on PATH doesn't match, re-run this script
# once under mise with the pinned version. If that still doesn't give the
# pinned version, fail instead of running the checks on another one.
pinned="$(tr -d '[:space:]' < .node-version)"
pinned="${pinned#v}"
node_matches_pin() {
  local v
  v="$(node --version 2>/dev/null)" || return 1
  v="${v#v}"
  [[ "$v" == "$pinned" || "$v" == "$pinned".* ]]
}
if ! node_matches_pin; then
  if [[ -z "${CHECK_SH_PINNED_NODE:-}" ]] && command -v mise >/dev/null 2>&1; then
    CHECK_SH_PINNED_NODE=1 exec mise exec "node@$pinned" -- "$PWD/scripts/check.sh" "$@"
  fi
  found="$(node --version 2>/dev/null || echo none)"
  echo "FAIL: .node-version pins Node $pinned, but the node found is $found ($(command -v node || echo 'not on PATH'))." >&2
  echo "      Install the pinned version with: mise install node@$pinned" >&2
  exit 1
fi
echo "==> node $(node --version) ($(command -v node)), pinned $pinned in .node-version"

failed=()
step() {
  local name="$1"; shift
  echo "==> $name"
  if ! "$@"; then failed+=("$name"); fi
}

step "unit tests (fetch and transform, validator)" node --test 'test/**/*.test.mjs'
step "page sanity (site/index.html)" node scripts/check-html.mjs
# data.json is not committed. Validate it when a local fetch has made one.
if [[ -f site/data.json ]]; then
  step "data shape (site/data.json)" node scripts/validate-data.mjs site/data.json
else
  echo "==> data shape: skipped, no site/data.json (run npm run fetch to make one)"
fi

echo
if (( ${#failed[@]} )); then
  echo "FAIL: ${failed[*]}"
  exit 1
fi
echo "PASS: all checks"
