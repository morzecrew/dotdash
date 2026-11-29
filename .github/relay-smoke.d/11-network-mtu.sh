#!/usr/bin/env bash
# network_mtu, for a host whose uplink is below 1500: Xray's network,
# dotdash-relay_default, which crosses it, at that MTU, and Xray's way out
# with it, so what it announces to devices fits the uplink; the device of
# 10-through.sh still gets out through the relay. Unset, the network has no
# option, as before, Xray's way out is at Docker's 1500, and the device still
# gets out. (The own-site profile's edge takes it alike.)
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
restore() {
  sudo morzer config unset network_mtu >/dev/null 2>&1 || true
  sudo docker rm -f relay-rig-phone-mtu >/dev/null 2>&1 || true
}
trap restore EXIT
mkdir -p /rig/relay/phone-mtu
jq '.inbounds[0].port = 18098' /rig/relay/phone/config.json >/rig/relay/phone-mtu/config.json
chmod -R a+rX /rig/relay/phone-mtu
sudo docker run -d --name relay-rig-phone-mtu --network host -v /rig/relay/phone-mtu:/etc/xray:ro "${xray}" >/dev/null
fetch() { # the status of probe_url through the device, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 15 --retry 4 --retry-delay 2 --retry-all-errors \
    --proxy http://127.0.0.1:18098 https://www.gstatic.com/generate_204 || true
}
option() { sudo docker network inspect -f '{{index .Options "com.docker.network.driver.mtu"}}' dotdash-relay_default; }
way_out() { # the MTU of the link Xray's traffic to the internet leaves by (route get: a namespace can hold several default routes)
  local pid
  pid=$(sudo docker inspect -f '{{.State.Pid}}' "$(service_container xray)")
  sudo nsenter -t "${pid}" -n ip -o link show dev \
    "$(sudo nsenter -t "${pid}" -n ip -o route get 1.1.1.1 | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')" |
    sed -n 's/.* mtu \([0-9]*\) .*/\1/p'
}

[ -z "$(option)" ] || die "dotdash-relay_default has an MTU option by default: $(option)"
sudo morzer config set network_mtu=1400 >/dev/null || die "could not set network_mtu=1400"
[ "$(option)" = 1400 ] || die "network_mtu=1400 left dotdash-relay_default at '$(option)'"
[ "$(way_out)" = 1400 ] || die "network_mtu=1400 left Xray's way out at $(way_out)"
code=$(fetch)
[ "${code}" = 204 ] || die "with network_mtu=1400 the device got ${code} through the relay, not 204"
echo "${0##*/}: network_mtu=1400 puts dotdash-relay_default and Xray's way out at 1400, and the device gets out"

sudo morzer config unset network_mtu >/dev/null || die "could not unset network_mtu"
[ -z "$(option)" ] || die "unset, network_mtu left dotdash-relay_default with '$(option)'"
[ "$(way_out)" = 1500 ] || die "unset, network_mtu left Xray's way out at $(way_out)"
code=$(fetch)
[ "${code}" = 204 ] || die "with network_mtu unset again the device got ${code} through the relay, not 204"
echo "${0##*/}: unset, dotdash-relay_default has no option and Xray's way out is at 1500 again, and the device gets out"
