#!/bin/sh
# This server's facts, as JSON, for an authority managing several machines:
# morzer publishes them to it after every change when sync.recipient is set
# (manifest `published`). Public halves and addresses only: the REALITY public
# key and the VLESS encryption string are what every device's link carries,
# and the certificate's days left are on it for anyone to read. The CDN path
# is what every device's CDN link to it carries. upstream_mode says how its
# upstreams lines share the traffic, so the authority knows which one carried
# a reading. The shared keys themselves come from the authority, which made
# them.
set -eu
# shellcheck source=common.sh
. /task/common.sh
# A JSON string: backslashes and quotes escaped. Every value here is a name, a
# number or base64, so a control character means something is wrong.
str() {
  case $1 in *[[:cntrl:]]*) echo "facts: a value holds a control character" >&2; exit 1 ;; esac
  printf '"%s"' "$(printf '%s' "$1" | sed 's/[\\"]/\\&/g')"
}

printf '{"domain": %s, "https_port": %s' "$(str "$DOMAIN")" "$HTTPS_PORT"
# Where its certificate comes from: under acme-dns, the authority following
# the acme-dns server sends acme_dns, its parent's registration.
printf ', "cert_issuer": %s' "$(str "${CERT_ISSUER:-acme}")"
# What its site serves past its own files: pages, the bundled page, or a cover
# app's URL, so the authority shows each site's face.
printf ', "cover": %s' "$(str "${COVER:-pages}")"
# This server group's name, which relays know it by, once it has one.
[ "$group" = none ] || printf ', "name": %s' "$(str "$group")"
printf ', "public_key": %s' "$(str "$(/opt/xray/xray-entrypoint reality-password /run/secrets/reality_key)")"
printf ', "encryption": %s' "$(str "$(/opt/xray/xray-entrypoint vless-encryption /run/secrets/vless_seed)")"
printf ', "subscription": %s' "$([ "${SUBSCRIPTION:-false}" = true ] && echo true || echo false)"
# The pin of subscription_signing_key, which a client takes only configs
# signed under (subscription_pin), or empty while nothing is signed (no key,
# or subscriptions off), as client-config prints none then: the authority
# pins its client machines once every server of their group reports the same
# one. A key that gives no pin fails this task, as it stops the subscription
# service: never an empty pin for configs that are signed.
pin=
if [ "${SUBSCRIPTION:-false}" = true ] && [ -s /run/secrets/subscription_signing_key ]; then
  pin=$(/opt/xray/xray-entrypoint subscription-pin /run/secrets/subscription_signing_key)
fi
printf ', "subscription_pin": %s' "$(str "$pin")"
# The relays' lists name each device by its id at relays (at_relay,
# relays.sh), never its own: the authority checks a relay by the canary's id
# there once every server of the group says so.
printf ', "ids_at_relays": true'
# The path CDNs in front of this server fetch XHTTP by (cdn_xhttp_path), which
# every device's CDN link to it carries: a canary checks the CDNs by it. This
# server's own, so the authority can't derive it.
printf ', "cdn_path": %s' "$(str "$(cat /run/secrets/cdn_xhttp_path)")"
# Set under their profiles only, as for client-config.
[ -z "${XHTTP_REALITY_PORT:-}" ] || printf ', "xhttp_reality_port": %s' "$XHTTP_REALITY_PORT"
[ -z "${KCP_PORT:-}" ] ||
  printf ', "kcp": {"port": %s, "header": %s, "open": %s}' "$KCP_PORT" "$(str "${KCP_HEADER:-dtls}")" "$(str "${KCP_OPEN:-none}")"
[ -z "${HYSTERIA2_PORT:-}" ] || printf ', "hysteria2_port": %s' "$HYSTERIA2_PORT"
# Under hysteria2_cert=own, the pin devices' Hysteria2 links to this server
# carry (common.sh), which a canary checks with. Its password the authority
# derives itself, from the key it made.
[ -z "${HYSTERIA2_PORT:-}" ] || [ "${HYSTERIA2_CERT:-site}" != own ] ||
  printf ', "hysteria2_pin": %s' "$(str "$(hy2_pin "$DOMAIN")")"
# The upstream's exit, its IPv4 and its country's flag, from the subscriptions'
# title ("<flag> 203.0.113.7", or the address alone) as the exit-title service
# last found it through the upstream: left out until it has, and with the
# subscription parameter off, under which it asks nothing. Apart, as an
# authority refuses a value holding whitespace.
# With it, the exit's score as exit-title last asked exit_score_url for it,
# while it is this exit's: {"risk": 0-100, "type": "<word>", "proxy", "vpn",
# "hosting": true or false}, each there when known, and nothing else, as an
# authority refuses a string holding a quote or a brace.
# direct: true while a line of the upstream group, which carries IPv4, is
# direct, wherever it stands, as which line carried the ask isn't known: the
# exit may be this server's own address, which an authority never looks up.
# Read from the upstreams secret as the gate's image parses it (tags before a
# | or after the URL), | and every byte outside printable ASCII a space, as
# the gate splits on every Unicode space; nothing of it printed but that.
# true too while the exit was found less than 60 s after the secret last
# changed (exit-title dates /exit/title by its ask), as it may be the old
# lines', which the gate takes within the change's apply. false otherwise, so
# its absence means a release before it.
if [ -s /exit/title ]; then
  title=$(cat /exit/title)
  printf ', "exit": {"ipv4": %s' "$(str "${title##* }")"
  [ "${title##* }" = "$title" ] || printf ', "flag": %s' "$(str "${title% *}")"
  lines=/run/secrets/upstreams
  if [ -r "$lines" ]; then
    direct=$(awk '
      { gsub(/[^!-{}~]/, " ") }
      $1 !~ /^#/ {
        url = 0; groups = "upstream"
        for (i = 1; i <= NF; i++) if ($i == "direct") url = 1; else if ($i ~ /^group=/) groups = substr($i, 7)
        if (url && index("," groups ",", ",upstream,")) d = 1
      }
      END { print d ? "true" : "false" }' "$lines")
    [ "$(stat -c %Y /exit/title)" -ge $(($(stat -c %Y "$lines") + 60)) ] || direct=true
    printf ', "direct": %s' "$direct"
  fi
  of=$(cut -d' ' -f1 /exit/score.at 2>/dev/null || true)
  score=$(cat /exit/score.json 2>/dev/null || true)
  field='"(risk":[0-9]{1,3}|type":"[A-Za-z]{1,32}"|(proxy|vpn|hosting)":(true|false))'
  if [ "$of" = "${title##* }" ] && printf '%s' "$score" | grep -Eqx "\\{${field}(,${field})*\\}"; then
    printf ', "score": %s' "$score"
  fi
  printf '}'
fi
# Each upstreams line as the gate's observatory last probed it, by the tag
# the gate gives it: upstream-0 the first, after upstream_pin, upstream-b<n>
# the rest in order, ipv6-0 and ipv6-b<n> under ipv6=separate. A tag is a
# group's name and a place, never a line's address or login. delay_ms is the
# last probe's time while the line answers, null while it doesn't; a line
# not probed since the gate started is left out. As the observatory service
# last read them from the gate (observatory.sh), every minute, never from
# before the lines last changed; left out, with a word on stderr, until it
# has read them since, when it has not for 5 minutes, or what it wrote is not
# that shape, so the rest still goes out.
# How the lines share the traffic (upstream_mode): failover, fastest or
# balance, for every group, as the gate's balancers have it.
printf ', "upstream_mode": %s' "$(str "${UPSTREAM_MODE:-failover}")"
ups=/observatory/upstreams.json
line='"[a-z][a-z0-9]{0,15}-(0|b[0-9]{1,3})":\{"alive":(true|false),"delay_ms":([0-9]{1,9}|null)\}'
if [ -s "$ups" ] && [ $(($(date +%s) - $(stat -c %Y "$ups"))) -lt 300 ] &&
  grep -Eqx "\\{${line}(,${line})*\\}" "$ups"; then
  printf ', "upstreams": %s' "$(cat "$ups")"
else
  echo "facts: no fresh word from the gate on its upstreams: none this time" >&2
fi
# Whole days left on the certificate Caddy serves for the domain, so the
# authority sees a renewal failing before XHTTP, Hysteria2 and the CDN paths
# break: the one Caddy wrote last for the domain, or the wildcard over its
# parent, in its data (read-only). The image has no openssl: notAfter is the
# second UTCTime in the leaf's DER, the first two being its validity. Left
# out when there is no such file or date.
# shellcheck disable=SC2012 # by time, of names Caddy gives them
crt=$(ls -t /caddy-data/caddy/certificates/*/"$DOMAIN"/"$DOMAIN".crt \
  /caddy-data/caddy/certificates/*/"wildcard_.${DOMAIN#*.}"/"wildcard_.${DOMAIN#*.}".crt 2>/dev/null | sed -n 1p)
if [ -n "$crt" ]; then
  after=$(awk '/-----BEGIN/ { n++; next } /-----END/ && n == 1 { exit } n == 1' "$crt" | base64 -d 2>/dev/null |
    tr -c '0-9Z' '\n' | grep -oE '[0-9]{12}Z' | sed -n 2p |
    sed 's/^\(..\)\(..\)\(..\)\(..\)\(..\)\(..\)Z$/20\1-\2-\3 \4:\5:\6/')
  [ -z "$after" ] || ! end=$(date -u -d "$after" +%s 2>/dev/null) ||
    printf ', "cert_days": %s' "$(((end - $(date +%s)) / 86400))"
fi
# With the device-traffic profile, in Xray's namespace: the bytes each device
# has moved through Xray, both ways, since it started, by name, and when that
# was, from its StatsService on loopback. Left out, with a word on stderr, when
# Xray does not answer within 5 s, so the rest still goes out. A device with
# no name in vless_clients is not counted (Xray counts by name), and a name
# that would need escaping in JSON is left out.
if [ "${DEVICE_TRAFFIC:-false}" = true ]; then
  up=
  for _ in 1 2 3 4 5; do
    up=$(/opt/xray/xray api statssys --server=127.0.0.1:10085 2>/dev/null | sed -n 's/^ *"Uptime": *\([0-9]*\).*/\1/p')
    [ -z "$up" ] || break
    sleep 1
  done
  if [ -n "$up" ]; then
    /opt/xray/xray api statsquery --server=127.0.0.1:10085 -pattern 'user>>>' 2>/dev/null |
      awk -F'"' -v "started=$(($(date +%s) - up))" '
        $2 == "name" { split($4, p, ">>>"); n = p[2] }
        $2 == "value" && n ~ /^[A-Za-z0-9._@+-]+$/ { v = $3; gsub(/[^0-9]/, "", v); t[n] += v }
        END {
          printf ", \"traffic\": {\"started\": %.0f, \"devices\": {", started
          s = ""; for (n in t) { printf "%s\"%s\": %.0f", s, n, t[n]; s = ", " }
          printf "}}"
        }'
  else
    echo "facts: Xray's stats did not answer: no traffic this time" >&2
  fi
fi
# The host's CPU and memory, as counters, for the authority to chart: from
# /proc/stat's first line, in ticks since boot, total (user through steal),
# idle (with iowait), si (softirq) and steal, and cores, its cpuN lines; from
# /proc/meminfo, MemTotal and MemAvailable, in kB. Neither file is namespaced,
# so under Docker they are the host's. Left out, with a word on stderr, when a
# file or a value is missing.
load=$(awk '
  $1 == "cpu" { for (i = 2; i <= 9; i++) c[i - 1] = $i }
  $1 ~ /^cpu[0-9]+$/ { n++ }
  $1 == "MemTotal:" { mt = $2 }
  $1 == "MemAvailable:" { ma = $2 }
  END {
    for (i = 1; i <= 8; i++) { if (c[i] !~ /^[0-9]+$/) exit; t += c[i] }
    if (!n || mt !~ /^[0-9]+$/ || ma !~ /^[0-9]+$/) exit
    printf "{\"cores\": %d, \"cpu\": {\"total\": %.0f, \"idle\": %.0f, \"si\": %.0f, \"steal\": %.0f}, \"mem\": {\"total\": %.0f, \"available\": %.0f}}",
      n, t, c[4] + c[5], c[7], c[8], mt, ma
  }' /proc/stat /proc/meminfo 2>/dev/null) || load=
if [ -n "$load" ]; then printf ', "load": %s' "$load"; else echo "facts: no load this time" >&2; fi
printf '}\n'
