#!/usr/bin/env bash
# The proxy port reads the name in the traffic for the rules alone: an app
# that resolves a name itself and hands the port an address (SOCKS5 without
# remote DNS) still matches a domain rule, by the name its TLS carries, and
# an IP rule still matches its address. Traffic with no name to read is
# matched by IP rules alone, and goes through dotdash when none does.
# Which way a request went shows as 10-rules.sh shows it: with the stand-in
# server stopped, only a direct request gets out.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

name=www.gstatic.com
addr=$(getent ahostsv4 "${name}" | awk 'NR == 1 { print $1 }')
[ -n "${addr}" ] || die "${name} has no IPv4 address"
by_address() { # the status of the name through the proxy port, given as an address, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --socks5 127.0.0.1:7890 \
    --resolve "${name}:443:${addr}" "https://${name}/generate_204" || true
}
nameless() { # the status of a plain request to the address, which names no host, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --socks5 127.0.0.1:7890 "http://${addr}/generate_204" || true
}
until_got() { # <fetch> <want|!want> <what>: poll for a minute, as morzer restarts Xray
  local code
  for _ in $(seq 30); do
    code=$("$1")
    case $2 in '!'*) [ "${code}" != "${2#!}" ] && return 0 ;; *) [ "${code}" = "$2" ] && return 0 ;; esac
    sleep 2
  done
  die "$3 (last status ${code})"
}
server() { sudo docker "$1" client-rig-server >/dev/null; }

# As 10-rules.sh: the health check probes a host these rules leave alone.
sudo morzer config set probe_url=https://www.google.com/generate_204 >/dev/null \
  || die "could not move probe_url off the host the rules name"
until_got by_address 204 "by address, the proxy port does not get out through dotdash"
until_got nameless '!000' "with no name to read, a request by address does not get out through dotdash"

printf 'DOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null
server stop
until_got by_address 204 "by address, a direct rule's name needs dotdash: the name in its TLS was not read"
until_got nameless 000 "with no name to read, a domain rule matched an address"
server start
until_got by_address 204 "the proxy port does not get out once dotdash is back"
echo "11-sniff.sh: by address, the name in the traffic matches a domain rule, and an address with no name does not"

printf 'IP-CIDR,%s/32\n' "${addr}" | sudo morzer config set --set-file direct_rules=- >/dev/null
server stop
until_got nameless '!000' "with no name to read, an IP rule for the address needs dotdash"
until_got by_address 204 "by address, with a name in the traffic, an IP rule for the address needs dotdash: the name took its place"
server start
sudo morzer config unset direct_rules >/dev/null
until_got by_address 204 "with the rules unset the proxy port does not get out"
echo "11-sniff.sh: an IP rule matches the address, with a name in the traffic or without"

sudo morzer config unset probe_url >/dev/null || die "could not put probe_url back"
