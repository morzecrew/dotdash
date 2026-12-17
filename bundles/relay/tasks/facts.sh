#!/bin/sh
# This relay's facts, as JSON: relay-entry's line, by its fields and whole,
# its name and nonce, and each server group's state as the gateway's agent
# last found it, for an authority managing several machines. morzer publishes
# them to it after every change when sync.recipient is set (manifest
# `published`). Besides public halves they carry the short id, the XHTTP
# path and the CDNs', and under mkcp the seed
# (and under hysteria2 its port and the key devices' passwords derive under):
# credentials, but the ones every device's link through this relay carries
# or its servers derive it from, so the authority hands them on to devices.
set -eu
# shellcheck source=entry.sh
. /task/entry.sh

# A JSON string: backslashes and quotes escaped. Every value here is a name, a
# number or base64, so a control character means something is wrong.
str() {
  case $1 in *[[:cntrl:]]*) echo "facts: a value holds a control character" >&2; exit 1 ;; esac
  printf '"%s"' "$(printf '%s' "$1" | sed 's/[\\"]/\\&/g')"
}

printf '{"entry_host": %s, "site": %s, "public_key": %s, "short_id": %s, "encryption": %s' \
  "$(str "$host")" "$(str "$SITE")" "$(str "$pbk")" "$(str "$sid")" "$(str "$enc")"
# Where its certificate comes from: under acme-dns, the authority following
# the acme-dns server sends acme_dns, its parent's registration.
printf ', "cert_issuer": %s' "$(str "${CERT_ISSUER:-acme}")"
# What its site serves past its own files: pages, the bundled page, or a cover
# app's URL, so the authority shows each site's face.
printf ', "cover": %s' "$(str "${COVER:-pages}")"
# Under own_site, where relays before 0.29 reported it with the own-site
# profile alone, so an authority that reads it there still finds it.
printf ', "own_site": {"xhttp_path": %s}' "$(str "$path")"
[ -z "$kcp_seed" ] ||
  printf ', "kcp": {"port": %s, "header": %s, "open": %s, "seed": %s}' \
    "$KCP_PORT" "$(str "${KCP_HEADER:-dtls}")" "$(str "${KCP_OPEN:-none}")" "$(str "$kcp_seed")"
# With the key the line carries, from which the authority derives a canary's
# password, and under hysteria2_cert=own the pin, which the canary checks with.
[ -z "$hy2_pin" ] || hy2_pin=", \"pin\": $(str "$hy2_pin")"
[ -z "$hy2_port" ] || printf ', "hysteria2": {"port": %s, "key": %s%s}' "$hy2_port" "$(str "$hy2_key")" "$hy2_pin"
[ -z "$cdn" ] || printf ', "cdn_hosts": [%s]' "$(printf '%s' "$cdn" | sed 's/[^,]*/"&"/g; s/,/, /g')"
# The CDN path whether or not a CDN or the door is set yet, so the authority
# has it for the CDN's form and its canaries' checks; the line names it only
# once one is.
printf ', "cdn_path": %s' "$(str "$(cat /run/secrets/cdn_xhttp_path)")"
[ -z "$origin" ] || printf ', "origin_host": %s' "$(str "$origin")"
[ -z "$only" ] || printf ', "cdn_only": true'
# Under http-origin, the door: its port (http_origin_port) and whom it
# answers (http_origin_from), "any" or a list of addresses, empty for none.
[ -z "${HTTP_ORIGIN_PORT:-}" ] || printf ', "door": {"port": %s, "from": %s}' "$HTTP_ORIGIN_PORT" \
  "$(printf '%s' "${HTTP_ORIGIN_FROM:-none}" | /jq/jq -Rc 'gsub("\\s"; "") | if . == "any" then . else [splits(",") | select(test("^[0-9A-Fa-f.:/]+$"))] end')"
printf ', "name": %s, "nonce": %s' "$(str "$name")" "$(str "$nonce")"
# The relay/1 line relay-entry prints, word by word: an authority joins the
# words with single spaces, and refuses any word holding whitespace.
printf ', "line": %s' "$(printf '%s' "$line" | /jq/jq -Rc 'split(" ")')"
# Each server group, by name: its state (starting, live, down or refused),
# whether each of its servers (or with via, each relay on the way) served
# its device list in the last round, and in how many milliseconds through
# the tunnel to it (ms, each leg that answered), which of them its devices
# go through now (picked, the leg's host, left out while Xray names none),
# how many devices it lets in, the digest of that list as served and its age
# in seconds. Empty while Xray has written no status.
groups='{}'
if [ -r /run/gateway/status.json ]; then
  groups=$(/jq/jq -c --argjson now "$(date +%s)" '
    def epoch: sub("\\.[0-9]+"; "") | fromdateiso8601;
    [.groups[]? | {key: .name, value: ({state, servers: ([.legs[]? | {key: .host, value: (.state == "ok")}] | from_entries),
      ms: ([.legs[]? | select(.ms | type == "number") | {key: .host, value: (.ms | floor)}] | from_entries),
      picked, devices, digest, list_age: (try ($now - (.listed | epoch) | floor) catch null)} | with_entries(select(.value != null)))}]
    | from_entries' /run/gateway/status.json) || { echo "facts: the gateway's status did not read: no groups this time" >&2; groups='{}'; }
fi
printf ', "groups": %s' "$groups"
# The whole days left on the certificate the site serves
# (entry.sh's cert_file): the leaf's notAfter, the second UTCTime
# (YYMMDDHHMMSSZ) in its DER. Left out while Caddy has none, so the authority
# can warn before it runs out.
if [ -n "$cert_file" ]; then
  end=$(awk '/-----END/ { exit } f; /-----BEGIN/ { f = 1 }' "$cert_file" 2>/dev/null |
    base64 -d 2>/dev/null | tr -c '0-9Z' '\n' | sed -n 's/^\([0-9]\{12\}\)Z.*/\1/p' | sed -n 2p)
  [ -z "$end" ] || end=$(date -u -D %y%m%d%H%M%S -d "$end" +%s 2>/dev/null) || end=
  [ -z "$end" ] || printf ', "cert_days": %s' $(((end - $(date +%s)) / 86400))
fi
# With the device-traffic profile, in Xray's namespace: the bytes each device
# has moved through Xray, both ways, since it started, by the name the
# gateway gives it, <pseudonym>@<group> (its servers' lists hold no device's
# own name), and when that was, from its StatsService on loopback. Left out,
# with a word on stderr, when Xray does not answer within 5 s, so the rest
# still goes out. A name that would need escaping in JSON is left out, as is
# the gateway's #<hash> for a device listed with none.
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
# With the device-addresses profile, in Xray's namespace: how many distinct
# addresses each device is connected from right now, by <pseudonym>@<group>,
# and when that was (addresses.jq). Xray keeps each device's addresses in memory while it
# has a connection open (statsUserOnline, on for the gateway's agent anyway);
# they go from its API on loopback through this pipe to jq, which keeps the
# counts alone: nothing here prints or writes an address. Left out, with a
# word on stderr, when Xray does not answer within 5 s.
if [ "${DEVICE_ADDRESSES:-false}" = true ]; then
  counts=
  for _ in 1 2 3 4 5; do
    counts=$(/opt/xray/xray api statsonlineiplist --server=127.0.0.1:10085 -all 2>/dev/null |
      /jq/jq -c --argjson at "$(date +%s)" -f /task/addresses.jq 2>/dev/null) || counts=
    [ -z "$counts" ] || break
    sleep 1
  done
  if [ -n "$counts" ]; then
    printf ', "addresses": %s' "$counts"
  else
    echo "facts: Xray's online addresses did not answer: no addresses this time" >&2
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
