#!/usr/bin/env bash
# xr=: the canary checks XHTTP with REALITY on its own port, against the
# stand-in server's 8443 (pre-apply/10-server.sh), on the xhttp= path, which
# also checks XHTTP over TLS. The stand-in serves no XHTTP over TLS: its 443
# hands that to www.gstatic.com, REALITY's borrowed site, which knows no
# such path, so xhttp reads down. Set on rig@s2 here and taken off again.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

restore() { sudo morzer secret set targets </rig/targets >/dev/null; }
trap restore EXIT
sed "2s/\$/ xhttp=$(cat /rig/xhttp-path) xr=8443/" /rig/targets | sudo morzer secret set targets >/dev/null ||
  die "could not add xhttp= and xr= to rig@s2"
out=$(sudo morzer task run facts --output 2>&1) || die "facts failed: ${out}"
got=$(grep -m1 '^{' <<<"${out}")
jq -e '.targets["rig@s2"] | .paths == {reality: true, xhttp: false, "xhttp-reality": true} and (.latency_ms["xhttp-reality"] > 0)
  and .udp["xhttp-reality"] == true' <<<"${got}" >/dev/null || die "facts with xr= on rig@s2: ${got}"
echo "30-xhttp-reality.sh: with xr=, the canary gets through XHTTP with REALITY too: $(jq -c '.targets["rig@s2"].paths' <<<"${got}")"
