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
