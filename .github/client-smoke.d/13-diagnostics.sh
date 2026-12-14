#!/usr/bin/env bash
# By default Xray logs no destination. diagnostics=on logs each connection
# and, by the rules' ruleTag, names the rule that took it: here direct_rules'
# second line (direct-2), and the last rule's, which sends the rest through
# dotdash (default).
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

fetch() { # <url>: the status through the proxy port
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 "$1" || true
}
until_204() { # <url> <what>
  for _ in $(seq 30); do [ "$(fetch "$1")" = 204 ] && return; sleep 2; done
  die "$2"
}
xray_log() { sudo docker logs --since "$1" "$(service_container xray)" 2>&1; }
seen='accepted |Hit route rule|taking detour'

since=$(date -u +%FT%TZ)
until_204 https://www.gstatic.com/generate_204 "by default the proxy port does not get out"
logs=$(xray_log "${since}")
! grep -qE "${seen}" <<<"${logs}" \
  || die "by default Xray logged a destination: $(grep -E "${seen}" <<<"${logs}" | head -3)"
echo "13-diagnostics.sh: by default Xray logs no destination"

# As 10-rules.sh: the health check probes a host the direct rule leaves alone.
sudo morzer config set diagnostics=on probe_url=https://www.google.com/generate_204 >/dev/null \
  || die "could not turn diagnostics on"
printf '# a comment counts as a line\nDOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null
since=$(date -u +%FT%TZ)
until_204 https://www.gstatic.com/generate_204 "with diagnostics on, a direct rule's host does not get out"
until_204 https://www.google.com/generate_204 "with diagnostics on, the proxy port does not get out through dotdash"
logs=$(xray_log "${since}")
missing=()
for want in 'Hit route rule: \[direct-2\] so taking detour \[direct\] for \[tcp:www\.gstatic\.com:443\]' \
  'Hit route rule: \[default\] so taking detour \[dotdash-[^]]+\] for \[tcp:www\.google\.com:443\]'; do
  grep -qE "${want}" <<<"${logs}" || missing+=("${want}")
done
[ "${#missing[@]}" = 0 ] \
  || die "with diagnostics on, the log does not name the rule group: no ${missing[*]} in: $(grep -E "${seen}" <<<"${logs}" | tail -5)"

sudo morzer config unset direct_rules diagnostics probe_url >/dev/null || die "could not put the parameters back"
until_204 https://www.gstatic.com/generate_204 "with diagnostics off again the proxy port does not get out"
echo "13-diagnostics.sh: with diagnostics on, Xray names each connection's rule group, direct and default"
