#!/usr/bin/env bash
# xr=: the canary checks XHTTP with REALITY on its own port, against the
# stand-in server's 8443 (pre-apply/10-server.sh), on the xhttp= path, which
# also checks XHTTP over TLS. The stand-in serves no XHTTP over TLS: its 443
# hands that to www.gstatic.com, REALITY's borrowed site, which knows no
# such path, so xhttp reads down. Set on rig@s2 here and taken off again;
# the probe restarts on the change, and facts gives its first round.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
# shellcheck source=lib/facts.sh
. "${0%/*}/lib/facts.sh"
set -euo pipefail

restore() { sudo morzer secret set targets </rig/targets >/dev/null; }
trap restore EXIT
since=$(date +%s)
sed "2s/\$/ xhttp=$(cat /rig/xhttp-path) xr=8443/" /rig/targets | sudo morzer secret set targets >/dev/null ||
  die "could not add xhttp= and xr= to rig@s2"
got=$(fresh "${since}")
jq -e '.targets["rig@s2"] | .paths == {reality: true, xhttp: false, "xhttp-reality": true} and (.latency_ms["xhttp-reality"] > 0)
  and .udp["xhttp-reality"] == true' <<<"${got}" >/dev/null || die "facts with xr= on rig@s2: ${got}"
echo "30-xhttp-reality.sh: with xr=, the canary gets through XHTTP with REALITY too: $(jq -c '.targets["rig@s2"].paths' <<<"${got}")"
