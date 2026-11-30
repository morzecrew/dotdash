#!/bin/sh
# Checks each of this relay's entries as a device of each server group
# reaches it, end to end, and prints a line per entry per group,
# <entry>@<group>: ok, or FAIL and why. An Xray client in Xray's own
# namespace dials each inbound on loopback, with the relay's own keys and the
# id of the group's checker (#check@<group>, which the gateway's agent adds
# with a random id, so no device's id is needed), and fetches probe_url
# through it, on to that group's servers: REALITY; under own-site, XHTTP
# through the site, its TLS pinned to the site's certificate; under mkcp,
# mKCP; under hysteria2, Hysteria2, pinned to the site's certificate or under
# hysteria2_cert=own to its own, with the checker's password under the
# relay's key, as a device's. First, each group's state, as the agent
# last found it: a group that is not live has its entries left unchecked, as
# every one of them fails with it. Under http-origin, the door's own log
# (caddy/Caddyfile) says what reached it in the last hour: nothing (a
# firewall), all refused from Docker's own address (docker-proxy hides the
# CDN's), all refused from others (http_origin_from), or some passed.
#
# What it can't see is the way from devices' networks to this machine: its
# address, ports and firewall. Only a canary on such a network sees that.
set -eu
# Any address: entry.sh needs one, and nothing here dials it.
set -- 127.0.0.1
# shellcheck source=entry.sh
. /task/entry.sh

status=/run/gateway/status.json
[ -r "$status" ] || { echo "entry-check: no gateway status: is Xray running? (doctor)" >&2; exit 1; }
# A line per group: its name, state and checker's id, then its servers as
# the agent found them.
groups=$(/jq/jq -r '.groups[]? | "\(.name) \(.state) \(.check) \([.legs[]? | .host + " " + .state + (if .error then " (" + .error + ")" else "" end)] | join(", "))"' "$status")
[ -n "$groups" ] || { echo "entry-check: no server group yet, so none to check as: add one's servers line (the servers task says how)" >&2; exit 1; }
failed=0
say() { printf '%-16s %s\n' "$1" "$2"; case $2 in FAIL*) failed=1 ;; esac; }

# The site's certificate as Xray pins it, the leaf's SHA-256 as openssl
# prints it, so a check through the site needs no CA, Caddy's own included.
pin=
if [ -n "$cert_file" ] && [ -s "$cert_file" ]; then
  pin=$(awk '/-----END/ { exit } f; /-----BEGIN/ { f = 1 }' "$cert_file" | base64 -d | sha256sum | cut -c1-64 |
    tr a-f A-F | sed 's/../&:/g; s/:$//')
fi

fetch() { # <proxy port>: nothing when probe_url came back through it, in two tries; else why not
  for try in 1 2; do
    if out=$(XRAY_HEALTHCHECK_PROXY="http://127.0.0.1:$1" XRAY_HEALTHCHECK_URL="$PROBE_URL" XRAY_HEALTHCHECK_TIMEOUT=10s \
      /opt/xray/xray-entrypoint healthcheck 2>&1); then
      return 0
    fi
    [ "$try" = 2 ] || sleep 1
  done
  why=$(printf '%s\n' "$out" | sed -n 's/^healthcheck: GET .* through [^ ]*: //p' | tail -n1)
  printf '%s' "${why:-no answer}"
}
# check <outbound>: fetch through an Xray client of one entry, a device's,
# on 127.0.0.1:20801; when that fails, Xray's own last word on why.
check() {
  printf '{"log": {"loglevel": "warning", "access": "none"}, "inbounds": [{"listen": "127.0.0.1", "port": 20801, "protocol": "http"}], "outbounds": [{%s}]}\n' \
    "$1" >/tmp/check.json
  /opt/xray/xray run -c /tmp/check.json >/tmp/xray.log 2>&1 &
  client=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    ! nc -z 127.0.0.1 20801 2>/dev/null || break
    sleep 1
  done
  why=$(fetch 20801)
  kill "$client" 2>/dev/null || true
  wait "$client" 2>/dev/null || true
  [ -n "$why" ] || return 0
  xray=$(grep -E '\[(Warning|Error)\]' /tmp/xray.log | grep -v '\] core: ' | tail -n1 |
    sed 's/^[^]]*\] \(\[[0-9]*\] \)\{0,1\}//' | cut -c1-300)
  printf '%s' "${xray:-$why}"
}
trap 'kill "${client:-}" 2>/dev/null || true' EXIT
vless() { # <port> <stream settings> [flow]: a VLESS outbound as a device's link has it
  printf '"protocol": "vless", "settings": {"address": "127.0.0.1", "port": %s, "id": "%s", "encryption": "%s"%s}, "streamSettings": {%s}' \
    "$1" "$id" "$enc" "${3:+, \"flow\": \"$3\"}" "$2"
}
tls() { # <alpn> [pin]: the site's TLS, pinned to its certificate, or to that one
  printf '"security": "tls", "tlsSettings": {"serverName": "%s", "alpn": ["%s"], "fingerprint": "chrome", "pinnedPeerCertSha256": "%s"}' \
    "$SITE" "$1" "${2:-$pin}"
}
entry() { # <entry> <what works when it does> <outbound> [where to look when it doesn't]
  why=$(check "$3")
  if [ -z "$why" ]; then say "$1" "ok: $2"; else say "$1" "FAIL: $why${4:+ ($4)}"; fi
}

# Each entry, as group $g's checker $id.
entries() {
  entry "reality@$g" "a device's REALITY link under ${SITE} gets through" \
    "$(vless 443 "\"network\": \"raw\", \"security\": \"reality\", \"realitySettings\": {\"serverName\": \"${SITE}\", \"fingerprint\": \"chrome\", \"password\": \"${pbk}\", \"shortId\": \"${sid}\"}" xtls-rprx-vision)" \
    "REALITY borrows the site's handshake, Caddy's under own-site: does it answer TLS 1.3?"
  if [ -n "$path$hy2_port" ] && [ -z "$pin" ]; then
    # Under hysteria2_cert=own, Hysteria2 needs none of Caddy's.
    works="neither XHTTP nor Hysteria2 through the site works"
    [ -z "$hy2_pin" ] || works="XHTTP through the site doesn't work"
    say "site@$g" "FAIL: Caddy has no certificate for ${SITE} yet, so ${works}: check its ACME"
  elif [ -n "$path" ]; then
    entry "xhttp@$g" "the site passes the XHTTP path on to Xray, under its own certificate" \
      "$(vless 443 "\"network\": \"xhttp\", $(tls h2), \"xhttpSettings\": {\"path\": \"/${path}\", \"host\": \"${SITE}\", \"mode\": \"auto\"}")" \
      "doctor's cover-site check says whether Caddy runs"
  fi
  if [ -n "$kcp_seed" ]; then
    mask="{\"type\": \"mkcp-legacy\", \"settings\": {\"value\": \"${kcp_seed}\"}}"
    [ "${KCP_HEADER:-dtls}" = none ] || mask="$mask, {\"type\": \"mkcp-legacy\", \"settings\": {\"header\": \"${KCP_HEADER:-dtls}\"}}"
    [ "${KCP_OPEN:-none}" != quic ] ||
      mask="$mask, {\"type\": \"noise\", \"settings\": {\"noise\": [{\"type\": \"hex\", \"packet\": \"c300000001088394c8f03e5157080000449e00000002\", \"delay\": \"0-0\"}]}}"
    entry "mkcp@$g" "mKCP answers on UDP ${KCP_PORT}" "$(vless 8447 "\"network\": \"kcp\", \"finalmask\": {\"udp\": [${mask}]}")"
  fi
  [ -z "$hy2_port" ] || [ -z "${hy2_pin:-$pin}" ] ||
    entry "hy2@$g" "Hysteria2 answers on UDP ${hy2_port}, under $([ -n "$hy2_pin" ] && echo "its own certificate" || echo "the site's certificate")" \
      "\"protocol\": \"hysteria\", \"settings\": {\"version\": 2, \"address\": \"127.0.0.1\", \"port\": 8448}, \"streamSettings\": {\"network\": \"hysteria\", $(tls h3 "$hy2_pin"), \"hysteriaSettings\": {\"version\": 2, \"auth\": \"$(printf '%s:hysteria2:%s' "$hy2_key" "$id" | sha256sum | cut -c1-32)\"}}"
}

while read -r g state id legs; do
  case $state in
    live)
      say "servers@$g" "ok: ${legs}"
      entries </dev/null ;;
    *)
      say "servers@$g" "FAIL: $g is ${state}: ${legs:-not probed yet}; its entries are not checked, as every one fails with it (the servers task says more)" ;;
  esac
done <<GROUPS
$groups
GROUPS
[ -z "$cdn" ] || say cdn "not checked here: a CDN's half takes a fetch through it, which cdn-check on a server makes"


# The door's log, the last hour of it: how many requests, how many passed
# (Xray's answer, not the door's 404), and from how many addresses it
# refused them, the first three named.
if [ -n "${HTTP_ORIGIN_PORT:-}" ]; then
  if [ "${HTTP_ORIGIN_FROM:-none}" = none ]; then
    say door "FAIL: http_origin_from is none, so the door answers no one: set the CDN's gateways, or any"
  elif [ ! -f /door-log/door.log ]; then
    say door "FAIL: no door log: is Caddy running? (doctor)"
  else
    # shellcheck disable=SC2046 # four words
    set -- $(awk -v since=$(($(date +%s) - 3600)) '
      match($0, /"ts":[0-9.]+/) { ts = substr($0, RSTART + 5, RLENGTH - 5) + 0 }
      ts < since { next }
      match($0, /"remote_ip":"[^"]*"/) { ip = substr($0, RSTART + 13, RLENGTH - 14) }
      match($0, /"status":[0-9]+/) { st = substr($0, RSTART + 9, RLENGTH - 9) + 0 }
      { n++ }
      st != 404 { ok++; next }
      !(ip in seen) { seen[ip] = 1; k++; if (k <= 3) list = list (k > 1 ? "," : "") ip }
      END { print n + 0, ok + 0, k + 0, (list == "" ? "-" : list) }' /door-log/door.log)
    if [ "$1" = 0 ]; then
      say door "FAIL: no request reached the door in the last hour: the CDN doesn't reach port ${HTTP_ORIGIN_PORT} (a firewall, or another port given to the CDN)"
    elif [ "$2" != 0 ]; then
      say door "ok: $2 of $1 requests in the last hour went on to Xray"
    else
      case $3:$4 in
        1:10.* | 1:192.168.* | 1:172.1[6-9].* | 1:172.2[0-9].* | 1:172.3[01].*)
          say door "FAIL: all $1 requests in the last hour refused, all from $4, Docker's own address: docker-proxy hides the CDN's (over IPv6, or with its userland proxy). Set http_origin_from=any, or listen=0.0.0.0 to publish the door on IPv4 alone" ;;
        *)
          say door "FAIL: all $1 requests in the last hour refused, from $3 address(es) ($4): if they are the CDN's, add its ranges to http_origin_from; if they are in it, the CDN asks for a path other than the one relay-entry printed" ;;
      esac
    fi
  fi
  [ -n "$origin" ] || say door "(http_origin_host is none: devices get no link through the door yet)"
fi
echo "Checked inside the relay: whether devices' networks reach its address and ports, only a canary there sees."
exit "$failed"
