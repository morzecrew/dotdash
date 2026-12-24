#!/usr/bin/env bash
# The client's promise: the proxy port gets out through dotdash (the stand-in,
# pre-apply/10-server.sh); a block rule refuses its destination; a direct rule
# reaches its destination with dotdash gone, unless a proxy rule matches it
# too; an AND rule matches only when all its conditions do; a rule for a program
# is refused; and unset, none does anything. A "#" line is a comment.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

fetch() { # the status of probe_url through the proxy port, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 \
    https://www.gstatic.com/generate_204 || true
}
until_status() { # <want|!want> <what>: poll for a minute, as morzer restarts Xray
  local code
  for _ in $(seq 30); do
    code=$(fetch)
    case $1 in '!'*) [ "${code}" != "${1#!}" ] && return 0 ;; *) [ "${code}" = "$1" ] && return 0 ;; esac
    sleep 2
  done
  die "$2 (last status ${code})"
}
unset_rules() { sudo morzer config unset "$1" >/dev/null; }

# morzer (0.16) health-checks every config change and undoes one that fails,
# and the health check fetches probe_url through Xray: so it probes a host
# these rules leave alone, and every change is made while dotdash is up.
sudo morzer config set probe_url=https://www.google.com/generate_204 >/dev/null \
  || die "could not move probe_url off the host the rules refuse"
until_status 204 "the proxy port does not get out through dotdash"

printf 'DOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file block_rules=- >/dev/null
until_status '!204' "a block rule does not refuse its destination"
unset_rules block_rules
until_status 204 "unset block rules still refuse"

printf '# through no proxy\nDOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null
sudo docker stop client-rig-server >/dev/null
until_status 204 "a direct rule's destination needs dotdash"
sudo docker start client-rig-server >/dev/null
unset_rules direct_rules
sudo docker stop client-rig-server >/dev/null
until_status '!204' "with direct rules unset, it got out with dotdash gone"
sudo docker start client-rig-server >/dev/null
until_status 204 "the proxy port does not get out once dotdash is back"
echo "10-rules.sh: out through dotdash, a block rule refuses, a direct rule needs no dotdash"

# A proxy rule wins over a direct rule that matches the same destination: with
# both, it needs dotdash.
printf 'DOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null
printf '# through dotdash\nDOMAIN,www.gstatic.com\n' | sudo morzer config set --set-file proxy_rules=- >/dev/null
until_status 204 "with a proxy and a direct rule the proxy port does not get out"
sudo docker stop client-rig-server >/dev/null
until_status '!204' "a proxy rule's destination got out with dotdash gone: the direct rule won"
sudo docker start client-rig-server >/dev/null
until_status 204 "the proxy port does not get out once dotdash is back"
unset_rules proxy_rules
unset_rules direct_rules
until_status 204 "with the rules unset the proxy port does not get out"
echo "10-rules.sh: a proxy rule sends through dotdash what a direct rule also matches"

# An AND rule is one Xray rule, whose conditions all have to match: the name on
# 443 goes directly, the name on any other port through dotdash.
direct_and() { printf 'AND,((DOMAIN-SUFFIX,gstatic.com),(DST-PORT,%s))\n' "$1" | sudo morzer config set --set-file direct_rules=- >/dev/null; }
direct_and 443
rule=$(sudo jq -c '.routing.rules[] | select(.outboundTag == "direct" and .port == "443") | del(.type)' /etc/dotdash-client/config.json)
[ "${rule}" = '{"ruleTag":"direct-1","domain":["domain:gstatic.com"],"port":"443","outboundTag":"direct"}' ] || die "an AND rule is not one Xray rule: ${rule}"
sudo docker stop client-rig-server >/dev/null
until_status 204 "an AND rule's destination needs dotdash"
sudo docker start client-rig-server >/dev/null
until_status 204 "the proxy port does not get out once dotdash is back"
direct_and 80
sudo docker stop client-rig-server >/dev/null
until_status '!204' "an AND rule matched a port it does not name"
sudo docker start client-rig-server >/dev/null
until_status 204 "the proxy port does not get out once dotdash is back"
# Two domain conditions can't be one Xray rule: refused, saying so.
if out=$(printf 'AND,((DOMAIN,a.example),(DOMAIN-SUFFIX,b.example))\n' | sudo morzer config set --set-file direct_rules=- 2>&1); then
  die "an AND rule with two domain conditions was taken"
fi
grep -qF "an AND rule holds at most one domain, one IP, one port and one app condition, as one Xray rule does: AND,((" <<<"${out}" \
  || die "the refusal does not say why: ${out}"
unset_rules direct_rules
until_status 204 "with the rules unset the proxy port does not get out"
echo "10-rules.sh: an AND rule matches only when all its conditions do"

# A rule for a program needs the tun and apps profiles (40-tun.sh): without them
# it is refused, saying so and naming the line, whatever its value or its place,
# and the parameter stays as it was.
for param in block_rules proxy_rules direct_rules; do
  was=$(sudo morzer config get "${param}")
  for line in PROCESS-NAME,curl PROCESS-PATH,/usr/bin/curl 'process-path,C:\Tools\curl.exe' 'AND,((DOMAIN,a.example),(PROCESS-NAME,curl))'; do
    ! out=$(printf '%s\n' "${line}" | sudo morzer config set --set-file "${param}=-" 2>&1) || die "${param} took ${line}"
    grep -qF "app rules need the tun and apps profiles on Linux: ${line}" <<<"${out}" || die "the refusal of ${line} does not say why: ${out}"
    [ "$(sudo morzer config get "${param}")" = "${was}" ] || die "the refused ${line} changed ${param}"
  done
done
until_status 204 "after refused app rules the proxy port does not get out"
echo "10-rules.sh: a rule for a program is refused, and changes nothing"

# ipv6=block: every IPv6 destination refused before any other rule, a direct
# rule's included; names still go out through dotdash.
first() { sudo jq -c '.routing.rules[0] | del(.type)' /etc/dotdash-client/config.json; }
sudo morzer config set ipv6=block >/dev/null || die "could not set ipv6=block"
[ "$(first)" = '{"ruleTag":"ipv6-block","ip":["::/0"],"outboundTag":"block"}' ] || { sudo morzer config set ipv6=allow >/dev/null 2>&1 || true
  die "ipv6=block does not refuse IPv6 first: $(first)"; }
until_status 204 "with ipv6=block the proxy port no longer gets out by name"
sudo morzer config set ipv6=allow >/dev/null || die "could not set ipv6=allow"
[ "$(first)" = '{"ruleTag":"probe","inboundTag":["probe"],"balancerTag":"dotdash"}' ] || die "back on ipv6=allow, the IPv6 rule remains: $(first)"
until_status 204 "back on ipv6=allow the proxy port does not get out"
echo "10-rules.sh: ipv6=block refuses IPv6 first, and names still get out"

sudo morzer config unset probe_url >/dev/null || die "could not put probe_url back"
