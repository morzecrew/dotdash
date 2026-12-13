#!/usr/bin/env bash
# Measures REALITY, XHTTP, XHTTP with REALITY and mKCP through the installed
# dotdash under added latency and packet loss, and prints JSON. Runs inside a bundle-ci rig after the
# bundle is installed, with .github/smoke.d/pre-apply's upstream and target;
# the benchmark workflow sets that up. Never on a real machine: it changes
# qdiscs, though only on its own clients' links.
#
# Each transport gets a client container on the rig's bridge. The same netem
# goes on both ends of its link, the container's eth0 and the rig's end of
# that veth pair, so it delays and drops what the client sends and what the
# server sends back, and nothing else: curl runs in the client's network
# namespace (nsenter) and reaches its SOCKS inbound over loopback, which netem
# leaves alone. Per scenario and transport: N small fetches (time to first byte,
# total time), M transfers of 1 MiB and M uploads of 1 MiB (throughput too),
# and 10 small fetches during 8 MiB downloads (under load). Every fetch is a raw
# record with its outcome (stats.jq beside this script), and each figure comes
# from the ok ones, only with enough of them. Then, unimpaired, how long each
# client takes to get through again once `morzer restart xray` has brought
# Xray back. With several passes the matrix runs that many times, and each
# figure is the median of the passes' (stats.jq's combine).
#
#   BENCH_REQUESTS   small fetches per scenario and transport (default 20)
#   BENCH_TRANSFERS  1 MiB transfers, and as many uploads, per scenario and transport (default 5)
#   BENCH_DELAYS     added delays, <ms>[:<jitter ms>] (default "0 100:30 250:50")
#   BENCH_LOSSES     added loss in percent (default "0 2 5")
#   BENCH_PASSES     passes of the whole matrix (default 1)
#   BENCH_RAW        where the raw records go, one JSON line a fetch (default /dev/null)
#   BENCH_COMMIT     the commit measured, and BENCH_BUNDLE_CI the bundle-ci
#                    one that built the rig, both recorded as given
set -euo pipefail

requests=${BENCH_REQUESTS:-20}
transfers=${BENCH_TRANSFERS:-5}
delays=${BENCH_DELAYS:-0 100:30 250:50}
losses=${BENCH_LOSSES:-0 2 5}
passes=${BENCH_PASSES:-1}
raw=${BENCH_RAW:-/dev/null}
target=http://11.99.0.10:8000
here=$(dirname "$0")
log() { echo "bench: $*" >&2; }
die() { log "$*"; exit 1; }

command -v tc >/dev/null || apk add --no-cache --quiet iproute2-tc >&2
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
# The gate's image, the server's Xray, for the clients too: after an update
# the rig holds the published :main's as well, when the pins differ.
gate=$(docker ps -q --filter label=com.docker.compose.project=dotdash --filter label=com.docker.compose.service=gate | sed -n 1p)
xray=$(docker inspect -f '{{.Config.Image}}' "${gate}" 2>/dev/null) || true
[ -n "${host}" ] && [ -n "${xray}" ] || die "no docker0 address or no gate in the rig"
# The congestion control the gate, which sends every download, runs in its own
# namespace: provenance only, so an unreadable one is left empty.
congestion=$(nsenter -t "$(docker inspect -f '{{.State.Pid}}' "${gate}")" -n cat /proc/sys/net/ipv4/tcp_congestion_control) || true
work=$(mktemp -d)

# XHTTP with REALITY and mKCP are opt-in: the rig installs the xdns profile, so
# this adds theirs. A release without them measures the first two.
transports="reality xhttp"
if grep -qF 'combinable:' /opt/dotdash/current/manifest.yaml; then
  profile=xdns,xhttp-reality
  transports="${transports} xhttp-reality"
  if grep -qF 'mkcp: [compose/mkcp.yaml]' /opt/dotdash/current/manifest.yaml; then
    profile="${profile},mkcp"
    transports="${transports} mkcp"
  fi
  morzer config set "installation.profile=${profile}" >/dev/null || die "could not switch to ${profile}"
fi

# Clients from client-config's links, pointed at this rig's server.
links=$(morzer task run client-config --output)
reality=$(grep -m1 '^vless://.*security=reality.*type=tcp' <<<"${links}") || die "client-config printed no REALITY link"
xhttp=$(grep -m1 '^vless://.*security=tls.*type=xhttp' <<<"${links}") || die "client-config printed no XHTTP link"
xr=$(grep -m1 '^vless://.*security=reality.*type=xhttp' <<<"${links}") || true
kcp=$(grep -m1 '^vless://.*type=kcp' <<<"${links}") || true
param() { sed -n "s/.*[?&]$2=\([^&#]*\).*/\1/p" <<<"$1"; }
id() { local rest=${1#vless://}; echo "${rest%%@*}"; }
caddy=$(docker ps -q --filter label=com.docker.compose.project=dotdash --filter label=com.docker.compose.service=caddy | sed -n 1p)
docker exec "${caddy}" cat /data/caddy/pki/authorities/local/root.crt >"${work}/root.pem"
head -c 1048576 /dev/urandom >"${work}/upload"
mkdir -p "${work}/reality" "${work}/xhttp" "${work}/xhttp-reality" "${work}/mkcp"
jq -n --arg host "${host}" --arg id "$(id "${reality}")" --arg enc "$(param "${reality}" encryption)" \
  --arg sni "$(param "${reality}" sni)" --arg pbk "$(param "${reality}" pbk)" --arg sid "$(param "${reality}" sid)" '
  {inbounds: [{listen: "127.0.0.1", port: 1080, protocol: "socks"}],
   outbounds: [{protocol: "vless",
     settings: {address: $host, port: 443, id: $id, encryption: $enc, flow: "xtls-rprx-vision"},
     streamSettings: {network: "raw", security: "reality",
       realitySettings: {serverName: $sni, fingerprint: "chrome", password: $pbk, shortId: $sid}}}]}' \
  >"${work}/reality/client.json"
path=$(param "${xhttp}" path)
jq -n --arg host "${host}" --arg id "$(id "${xhttp}")" --arg enc "$(param "${xhttp}" encryption)" \
  --arg sni "$(param "${xhttp}" sni)" --arg path "/${path#%2F}" '
  {inbounds: [{listen: "127.0.0.1", port: 1080, protocol: "socks"}],
   outbounds: [{protocol: "vless",
     settings: {address: $host, port: 443, id: $id, encryption: $enc},
     streamSettings: {network: "xhttp", security: "tls",
       tlsSettings: {serverName: $sni, alpn: ["h2"], fingerprint: "chrome",
         certificates: [{usage: "verify", certificateFile: "/ca/root.pem"}]},
       xhttpSettings: {path: $path, host: $sni, mode: "auto"}}}]}' \
  >"${work}/xhttp/client.json"
if [ -n "${xr}" ]; then
  port=${xr#*@} port=${port%%\?*}
  path=$(param "${xr}" path)
  jq -n --arg host "${host}" --argjson port "${port##*:}" --arg id "$(id "${xr}")" \
    --arg enc "$(param "${xr}" encryption)" --arg sni "$(param "${xr}" sni)" --arg pbk "$(param "${xr}" pbk)" \
    --arg sid "$(param "${xr}" sid)" --arg path "/${path#%2F}" '
    {inbounds: [{listen: "127.0.0.1", port: 1080, protocol: "socks"}],
     outbounds: [{protocol: "vless",
       settings: {address: $host, port: $port, id: $id, encryption: $enc},
       streamSettings: {network: "xhttp", security: "reality",
         realitySettings: {serverName: $sni, fingerprint: "chrome", password: $pbk, shortId: $sid},
         xhttpSettings: {path: $path, mode: "auto"}}}]}' \
    >"${work}/xhttp-reality/client.json"
fi
if [ -n "${kcp}" ]; then
  port=${kcp#*@} port=${port%%\?*}
  jq -n --arg host "${host}" --argjson port "${port##*:}" --arg id "$(id "${kcp}")" \
    --arg enc "$(param "${kcp}" encryption)" --arg seed "$(param "${kcp}" seed)" --arg header "$(param "${kcp}" headerType)" '
    {inbounds: [{listen: "127.0.0.1", port: 1080, protocol: "socks"}],
     outbounds: [{protocol: "vless",
       settings: {address: $host, port: $port, id: $id, encryption: $enc},
       streamSettings: {network: "kcp", finalmask: {udp:
         ([{type: "mkcp-legacy", settings: {value: $seed}}]
          + (if $header == "none" then [] else [{type: "mkcp-legacy", settings: {header: $header}}] end))}}}]}' \
    >"${work}/mkcp/client.json"
fi
chmod -R a+rX "${work}"

declare -A pid peer
for t in ${transports}; do
  docker rm -f "bench-${t}" >/dev/null 2>&1 || true
  docker run -d --name "bench-${t}" -v "${work}/${t}:/etc/xray:ro" -v "${work}/root.pem:/ca/root.pem:ro" \
    "${xray}" >/dev/null
  pid[${t}]=$(docker inspect -f '{{.State.Pid}}' "bench-${t}")
  # The rig's end of the client's veth: the link whose index follows eth0@if
  # in the client's namespace (its /sys would still be the rig's).
  i=$(nsenter -t "${pid[${t}]}" -n ip -o link show eth0 | sed -n 's/^[0-9]*: eth0@if\([0-9]*\):.*/\1/p')
  peer[${t}]=$(ip -o link | awk -F': ' -v i="${i}" '$1 == i { sub("@.*", "", $2); print $2 }')
  [ -n "${peer[${t}]}" ] || die "no rig end for bench-${t}'s eth0"
done

in_client() { local t=$1; shift; nsenter -t "${pid[${t}]}" -n "$@"; }
# <transport> <url> <max seconds> [<answer file> [<curl args>]]:
# "<code> <ttfb s> <total s> <bytes> <curl exit>"
fetch() {
  local out
  out=$(in_client "$1" curl -s -o "${4:-/dev/null}" --max-time "$3" --socks5-hostname 127.0.0.1:1080 \
    -w '%{http_code} %{time_starttransfer} %{time_total} %{size_download} %{exitcode}' "${@:5}" "$2") || true
  # One line a fetch, even when curl never ran.
  echo "${out:-000 0 0 0 -1}"
}
# <transport> <max seconds>: a fetch line for a POST of 1 MiB, its <bytes>
# the count the target answers it read. No Expect: header, so no curl adds a
# round trip waiting for a 100 Continue.
upload() {
  local line n
  : >"${work}/read"
  line=$(fetch "$1" "${target}/upload" "$2" "${work}/read" -H 'Expect:' --data-binary "@${work}/upload")
  n=$(cat "${work}/read")
  [[ ${n} =~ ^[0-9]+$ ]] || n=0
  echo "${line% * *} ${n} ${line##* }"
}
# <transport>: 10 fetches of / while 8 MiB downloads of /blob8 run back to
# back, from the first fetch until the last has ended (one alone ends first);
# the downloads' lines go to ${work}/load.
under_load() {
  rm -f "${work}/loaded"
  while [ ! -e "${work}/loaded" ]; do fetch "$1" "${target}/blob8" 120; done >"${work}/load" &
  for _ in $(seq 10); do fetch "$1" "${target}/" 15; done
  touch "${work}/loaded"
  wait "$!"
}
impair() { # <transport> <delay ms> <jitter ms> <loss %>, in both directions
  local args=()
  in_client "$1" tc qdisc del dev eth0 root 2>/dev/null || true
  tc qdisc del dev "${peer[$1]}" root 2>/dev/null || true
  [ "$2" = 0 ] || args+=(delay "$2ms" "$3ms")
  [ "$4" = 0 ] || args+=(loss "$4%")
  [ ${#args[@]} -gt 0 ] || return 0
  # A rate keeps the order: netem then sends no packet before the one ahead of
  # it, where alone it sends each at its own drawn time and jitter reorders.
  args+=(rate 10gbit)
  in_client "$1" tc qdisc add dev eth0 root netem "${args[@]}"
  tc qdisc add dev "${peer[$1]}" root netem "${args[@]}"
}
for t in ${transports}; do
  for _ in $(seq 30); do
    [ "$(fetch "${t}" "${target}/" 5 | cut -d' ' -f1)" = 200 ] && continue 2
    sleep 1
  done
  die "the ${t} client never got through, unimpaired"
done

# Stdin's fetch lines, each a raw record appended to ${raw}; prints their
# aggregate. A fetch counts as ok with <bytes> bytes: the target answers /
# with "ok".
tally() { # <transport> <scenario> <kind> <bytes>, in pass ${pass}
  jq -cR -L "${here}" --arg t "$1" --arg s "$2" --arg k "$3" --argjson want "$4" --argjson pass "${pass}" \
    'include "stats"; record($s; $t; $k; $want) + {pass: $pass}' |
    tee -a "${raw}" | jq -cs -L "${here}" 'include "stats"; aggregate'
}
repeat() { # <count> <command...>
  for _ in $(seq "$1"); do "${@:2}"; done
}

: >"${work}/scenarios.jsonl"
: >"${raw}"
for pass in $(seq "${passes}"); do
  for d in ${delays}; do
    delay=${d%%:*} jitter=0
    [ "${d}" = "${delay}" ] || jitter=${d#*:}
    for loss in ${losses}; do
      log "pass ${pass}/${passes}: delay ${delay}ms±${jitter}ms, loss ${loss}% both ways"
      for t in ${transports}; do
        impair "${t}" "${delay}" "${jitter}" "${loss}"
        s=${d}/${loss}
        small=$(repeat "${requests}" fetch "${t}" "${target}/" 15 | tally "${t}" "${s}" request 2)
        big=$(repeat "${transfers}" fetch "${t}" "${target}/blob" 90 | tally "${t}" "${s}" transfer 1048576)
        up=$(repeat "${transfers}" upload "${t}" 90 | tally "${t}" "${s}" upload 1048576)
        loaded=$(under_load "${t}" | tally "${t}" "${s}" under_load 2)
        # The downloads themselves, to show the fetches overlapped them.
        load=$(tally "${t}" "${s}" load 8388608 <"${work}/load")
        jq -cn --arg t "${t}" --argjson d "${delay}" --argjson j "${jitter}" --argjson l "${loss}" \
          --argjson small "${small}" --argjson big "${big}" --argjson up "${up}" --argjson loaded "${loaded}" \
          --argjson load "${load}" \
          --argjson pass "${pass}" \
          '{pass: $pass, delay_ms: $d, jitter_ms: $j, loss_pct: $l, transport: $t, requests: $small, transfers: $big,
            uploads: $up, under_load: $loaded, load: $load}' \
          >>"${work}/scenarios.jsonl"
      done
    done
  done
done
for t in ${transports}; do impair "${t}" 0 0 0; done
# The clients' own congestion control, which sends every upload.
client_congestion=$(in_client "${transports%% *}" cat /proc/sys/net/ipv4/tcp_congestion_control) || true

# Unimpaired: once `morzer restart xray` returns, Xray is healthy again; how
# long until each client gets through, or null if not within 60 s.
declare -A reconnect
for t in ${transports}; do
  morzer restart xray >/dev/null
  start=${EPOCHREALTIME} reconnect[${t}]=null
  while awk -v s="${start}" -v n="${EPOCHREALTIME}" 'BEGIN { exit !(n - s <= 60) }'; do
    if [ "$(fetch "${t}" "${target}/" 5 | cut -d' ' -f1)" = 200 ]; then
      # A fetch takes up to 5 s: one that got through after the cap is still null.
      reconnect[${t}]=$(awk -v s="${start}" -v n="${EPOCHREALTIME}" 'BEGIN { d = n - s; if (d <= 60) printf "%.2f", d; else print "null" }')
      break
    fi
    sleep 0.2
  done
done

for t in ${transports}; do docker rm -f "bench-${t}" >/dev/null; done
reconnected=$(for t in ${transports}; do echo "${t} ${reconnect[${t}]}"; done |
  jq -Rn '[inputs | split(" ") | {(.[0]): (.[1] | fromjson)}] | add')
jq -s --arg xray "$(docker run --rm --entrypoint /usr/local/bin/xray "${xray}" version | sed -n 1p)" \
  --arg release "$(morzer status --json 2>/dev/null | jq -r '.data.current_release.version // empty' 2>/dev/null)" \
  --arg kernel "$(uname -r)" --arg commit "${BENCH_COMMIT:-}" --arg image "${xray}" \
  --arg bundle_ci "${BENCH_BUNDLE_CI:-}" --arg congestion "${congestion}" --arg client_congestion "${client_congestion}" \
  --arg cpu "$(sed -n 's/^model name[[:space:]]*: //p' /proc/cpuinfo | sed -n 1p)" \
  --argjson requests "${requests}" --argjson transfers "${transfers}" --argjson passes "${passes}" \
  --argjson reconnect "${reconnected}" -L "${here}" 'include "stats";
  {schema: 2, commit: $commit, xray_image: $image, bundle_ci: $bundle_ci, xray: $xray, release: $release,
   kernel: $kernel, tcp_congestion: $congestion, client_tcp_congestion: $client_congestion, cpu: $cpu, requests: $requests, transfers: $transfers,
   passes: $passes, netem: "on both ends of each client'"'"'s link, in order", netem_directions: "both",
   reconnect_after_restart_s: $reconnect,
   reconnect_timed_out: [$reconnect | to_entries[] | select(.value == null) | .key],
   scenarios: passes}' "${work}/scenarios.jsonl"
