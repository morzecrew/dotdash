#!/usr/bin/env bash
# No published listener takes Multipath TCP: Go 1.24+ listens with it by
# default, and on an unpatched kernel an IPv4 MPTCP listener is a remote root
# (October 2026). Caddy is told so (GODEBUG=multipathtcp=0); Xray, the gate,
# turned it off itself in 26.10.31.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

if [ ! -e /proc/sys/net/mptcp/enabled ] || ! ss -Mltn >/dev/null 2>&1; then
  echo "12-mptcp.sh: no MPTCP in this kernel or ss; nothing to check"
  exit 0
fi
for s in caddy gate; do
  pid=$(sudo docker inspect -f '{{.State.Pid}}' "$(service_container "${s}")")
  l=$(sudo nsenter -t "${pid}" -n ss -MltnH | grep '^mptcp' || true)
  [ -z "${l}" ] || die "${s} listens with MPTCP: ${l}"
done
echo "12-mptcp.sh: Caddy and the gate listen without MPTCP"
