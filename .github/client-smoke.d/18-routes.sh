#!/usr/bin/env bash
# Each rule group sends a name where it says, and the order decides overlaps.
# A geosite.dat of five lists, one name each (the rig resolves them to its
# own Caddy, pre-apply/10-server.sh and rig_names), fetched through dotdash as
# 17-geodata.sh does, and rules naming them:
#   block_rules   BLOCKONLY, EVERYWHERE
#   proxy_rules   PROXYONLY, PROXYDIRECT, EVERYWHERE
#   direct_rules  DIRECTONLY, PROXYDIRECT, EVERYWHERE
# With diagnostics on, each request's Hit route rule line names the rule that
# took it, and its status says whether it got anywhere. Then, with the
# stand-in server stopped, the direct name still answers and the unmatched
# one doesn't.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

# The rig's names, for the client's Xray on its Compose network: Caddy's
# container joins it under each while this stage runs, and leaves it after,
# as a network with a stranger on it would not come down with the client.
rig_names() {
  local n aliases=()
  for n in smoke.test direct.smoke.test proxy.smoke.test block.smoke.test both.smoke.test all.smoke.test none.smoke.test; do
    aliases+=(--alias "${n}")
  done
  net=$(sudo docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$(service_container xray)" | awk '{ print $1 }')
  [ -n "${net}" ] && [ "${net}" != host ] || die "the client's Xray is on no Compose network"
  sudo docker network connect "${aliases[@]}" "${net}" client-rig-sub || die "Caddy's container could not join ${net}"
  trap 'sudo docker network disconnect "${net}" client-rig-sub >/dev/null 2>&1 || true' EXIT
}

get() { # <name>: the status of http://<name>:8088/ok through the proxy port
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 "http://$1:8088/ok" || true
}
xray_log() { sudo docker logs --since "$1" "$(service_container xray)" 2>&1; }

sub=$(sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' client-rig-sub)
[ -n "${sub}" ] || die "the stand-in subscription server has no address"
# GeoSiteList{GeoSite{code, Domain{Domain, name}}...}, as 17-geodata.sh's.
python3 -I - /rig/client/www/routes.dat <<'EOF'
import sys
def varint(n):
    out = b""
    while True:
        low, n = n & 0x7F, n >> 7
        out += bytes([low | 0x80 if n else low])
        if not n:
            return out
def field(number, data):
    return bytes([number << 3 | 2]) + varint(len(data)) + data
lists = {"DIRECTONLY": "direct", "PROXYONLY": "proxy", "BLOCKONLY": "block",
         "PROXYDIRECT": "both", "EVERYWHERE": "all"}
with open(sys.argv[1], "wb") as f:
    f.write(b"".join(field(1, field(1, code.encode()) + field(2, b"\x08\x02" + field(2, f"{name}.smoke.test".encode())))
                     for code, name in lists.items()))
EOF
sudo chmod a+r /rig/client/www/routes.dat
rig_names
sum=$(sha256sum /rig/client/www/routes.dat | cut -d' ' -f1)
since=$(date -u +%FT%TZ)
sudo morzer config set geosite="http://${sub}:8080/routes.dat ${sum}" >/dev/null || die "could not set geosite"
fetched='geosite.dat: fetched, its sha256 the pinned one, and the running config passes on it'
for _ in $(seq 45); do grep -qF "${fetched}" <(xray_log "${since}") && break; sleep 2; done
grep -qF "${fetched}" <(xray_log "${since}") || die "the pinned geosite.dat with the route lists was not fetched through dotdash"

rules=$(mktemp -d)
printf 'GEOSITE,blockonly\nGEOSITE,everywhere\n' >"${rules}/block"
printf 'GEOSITE,proxyonly\nGEOSITE,proxydirect\nGEOSITE,everywhere\n' >"${rules}/proxy"
printf 'GEOSITE,directonly\nGEOSITE,proxydirect\nGEOSITE,everywhere\n' >"${rules}/direct"
sudo morzer config set diagnostics=on --set-file block_rules="${rules}/block" \
  --set-file proxy_rules="${rules}/proxy" --set-file direct_rules="${rules}/direct" >/dev/null \
  || die "the rules naming the route lists were refused"

# name, the status it must get (or !200: refused), the rule, the outbound.
cases='direct 200 direct-1 direct
proxy 200 proxy-1 dotdash-
block !200 block-1 block
both 200 proxy-2 dotdash-
all !200 block-2 block
none 200 default dotdash-'
since=$(date -u +%FT%TZ)
while read -r name want rule out; do
  code=
  for _ in $(seq 15); do
    code=$(get "${name}.smoke.test")
    case ${want} in '!'*) [ "${code}" != "${want#!}" ] && break ;; *) [ "${code}" = "${want}" ] && break ;; esac
    sleep 2
  done
  case ${want} in
    '!'*) [ "${code}" != "${want#!}" ] || die "${name}.smoke.test got ${code}, where its rules refuse it" ;;
    *) [ "${code}" = "${want}" ] || die "${name}.smoke.test got ${code}, not ${want}" ;;
  esac
  grep -F "Hit route rule: [${rule}] so taking detour [${out}" <<<"$(xray_log "${since}")" \
    | grep -qF "for [tcp:${name}.smoke.test:8088]" \
    || die "${name}.smoke.test was not taken by ${rule} to ${out}: $(grep -F "${name}.smoke.test" <<<"$(xray_log "${since}")" | grep -E 'Hit route rule|taking detour' | tail -2)"
done <<<"${cases}"
echo "18-routes.sh: each rule group takes its name, proxy over direct and block over both, and the rest goes through dotdash"

sudo docker stop client-rig-server >/dev/null
code=
for _ in $(seq 30); do code=$(get direct.smoke.test); [ "${code}" = 200 ] && break; sleep 2; done
none=$(get none.smoke.test)
sudo docker start client-rig-server >/dev/null
[ "${code}" = 200 ] || die "with dotdash down, the direct name answered ${code}"
# Xray's HTTP proxy answers 503 when the way out fails.
[ "${none}" != 200 ] || die "with dotdash down, the unmatched name answered ${none}, so it did not go through dotdash"
echo "18-routes.sh: with dotdash down, the direct name still answers and the unmatched one doesn't"

sudo morzer config unset block_rules proxy_rules direct_rules diagnostics geosite >/dev/null \
  || die "could not put the parameters back"
rm -rf "${rules}"
sudo rm -f /rig/client/www/routes.dat
for _ in $(seq 30); do [ "$(get none.smoke.test)" = 200 ] && break; sleep 2; done
[ "$(get none.smoke.test)" = 200 ] || die "with the rules unset the proxy port does not get out"
