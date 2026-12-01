#!/usr/bin/env bash
# A fresh install's service answers its status on localhost:8470, the one
# host it serves, in setup, and has printed its one-time setup code to the log
# `morzer logs` reads, where the docs send an operator for it. The code itself
# is never printed here.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

status=$(curl --noproxy '*' -fsS --max-time 10 --retry 10 --retry-delay 3 --retry-all-errors \
  http://localhost:8470/api/status) || die "http://localhost:8470/api/status did not answer"
jq -e '.state == "setup"' <<<"${status}" >/dev/null || die "not in setup on a fresh install: ${status}"
logs=$(sudo morzer logs manager 2>&1) || die "morzer logs manager failed"
grep -q 'one-time code: ' <<<"${logs}" || die "no setup code in morzer logs manager"
echo "10-status.sh: ${status}, its setup code in morzer logs"
