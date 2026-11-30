#!/usr/bin/env bash
# network_mtu, for a host whose uplink is below 1500: the networks that cross
# it, dotdash_egress (the gate's) and dotdash_edge (Caddy's), at that MTU, and
# the gate's and Caddy's way out with them, so what they announce fits the
# uplink; the 10-clients.sh REALITY client gets through on it. 0 is refused
# and nothing moves; with another project's container on both networks, a
# change fails and the old value is back. Unset, neither network has the
# option, as before, both ways out are at Docker's 1500, and the client
# still gets through.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

restore() { sudo morzer config unset network_mtu >/dev/null 2>&1 || true; }
trap restore EXIT
option() { sudo docker network inspect -f '{{index .Options "com.docker.network.driver.mtu"}}' "dotdash_$1"; }
way_out() { # <service>: the MTU of the link its traffic to the internet leaves by (route get: a namespace can hold several default routes)
  local pid
  pid=$(sudo docker inspect -f '{{.State.Pid}}' "$(service_container "$1")")
  sudo nsenter -t "${pid}" -n ip -o link show dev \
    "$(sudo nsenter -t "${pid}" -n ip -o route get 1.1.1.1 | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')" |
    sed -n 's/.* mtu \([0-9]*\) .*/\1/p'
}
gets_through() {
  [ "$(curl -fsS --max-time 15 --retry 5 --retry-delay 2 --retry-all-errors \
    --socks5-hostname 127.0.0.1:11080 http://11.99.0.10:8000/ 2>/dev/null)" = ok ]
}

for n in egress edge; do
  [ -z "$(option "${n}")" ] || die "dotdash_${n} has an MTU option by default: $(option "${n}")"
done
sudo morzer config set network_mtu=1400 >/dev/null || die "could not set network_mtu=1400"
for n in egress edge; do
  [ "$(option "${n}")" = 1400 ] || die "network_mtu=1400 left dotdash_${n} at '$(option "${n}")'"
done
for s in gate caddy; do
  [ "$(way_out "${s}")" = 1400 ] || die "network_mtu=1400 left the ${s}'s way out at $(way_out "${s}")"
done
gets_through || die "the REALITY client does not get through with network_mtu=1400"
echo "${0##*/}: network_mtu=1400 puts dotdash_egress and dotdash_edge, and the gate's and Caddy's ways out, at 1400, and the client gets through"

# 0, which Compose can't tell from an MTU, is refused: unset is the default.
if sudo morzer config set network_mtu=0 >/dev/null 2>&1; then die "network_mtu=0 was taken"; fi
[ "$(option egress)" = 1400 ] || die "a refused network_mtu=0 moved dotdash_egress to '$(option egress)'"
gets_through || die "the REALITY client does not get through after a refused network_mtu"
echo "${0##*/}: network_mtu=0 is refused, and nothing moves"

# A container of another project on the networks, as a cover app is on
# dotdash_edge: Docker won't remove a network under it, so the change fails,
# and morzer puts the old value back, the gate and Caddy running on it. On
# both, so Compose fails at whichever it takes first, before it re-creates
# either: on dotdash_edge alone, Compose takes them in no fixed order and may
# re-create dotdash_egress first, which morzer's rollback can't undo yet (morzer#474).
image=$(sudo docker inspect -f '{{.Config.Image}}' "$(service_container caddy)")
sudo docker run -d --name dotdash-rig-mtu-guest --network dotdash_edge "${image}" \
  caddy respond --listen :8080 >/dev/null
sudo docker network connect dotdash_egress dotdash-rig-mtu-guest
if sudo morzer config set network_mtu=1450 >/dev/null 2>&1; then
  sudo docker rm -f dotdash-rig-mtu-guest >/dev/null
  die "network_mtu=1450 was taken with a container of another project on the networks"
fi
sudo docker rm -f dotdash-rig-mtu-guest >/dev/null
[ "$(sudo morzer config get network_mtu)" = 1400 ] || die "the failed change left network_mtu at $(sudo morzer config get network_mtu)"
for n in egress edge; do
  [ "$(option "${n}")" = 1400 ] || die "the failed change left dotdash_${n} at '$(option "${n}")'"
done
for s in gate caddy; do
  [ "$(way_out "${s}")" = 1400 ] || die "the failed change left the ${s}'s way out at $(way_out "${s}")"
done
gets_through || die "the REALITY client does not get through after the failed change"
echo "${0##*/}: with another project's container on the networks, a change fails, and the old value is back, the gate and Caddy on it"

sudo morzer config unset network_mtu >/dev/null || die "could not unset network_mtu"
trap - EXIT
for n in egress edge; do
  [ -z "$(option "${n}")" ] || die "unset, network_mtu left dotdash_${n} with '$(option "${n}")'"
done
for s in gate caddy; do
  [ "$(way_out "${s}")" = 1500 ] || die "unset, network_mtu left the ${s}'s way out at $(way_out "${s}")"
done
gets_through || die "the REALITY client does not get through with network_mtu unset again"
echo "${0##*/}: unset, neither network has the option and both ways out are at 1500 again, and the client gets through"
