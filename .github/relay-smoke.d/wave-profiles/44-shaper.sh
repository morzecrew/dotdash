#!/usr/bin/env bash
# The shaper profile on a relay, as the server's (smoke.d/wave-host/
# 14-shaper.sh). A service on the host's network, here the rig's own
# namespace, root with NET_ADMIN alone and nothing else, makes the root queue
# of the device the default route leaves by htb 5e7a:, with class 5e7a:1 at
# shaper_rate and fq_codel 5e7b: under it, and is healthy; the class counts
# what leaves; with the profile dropped, the rig's own root returns.
# shaper_rate=0 under the profile exits with its message, so the apply fails
# and rolls back; a root of another kind set first (tbf) is left in place,
# with its message, and the apply fails and rolls back too; an fq root at a
# handle of its own, not the kernel's 0:, is left in place too. tc runs from
# the image the service runs on, in the rig's namespace.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

# No profile: 05-own-site.sh dropped the one the rig installed with.
base=
on=${base:+${base},}shaper
release=/opt/${SMOKE_PROJECT}/current
image=$(sudo sed -n 's/^  openvpn: *//p' "${release}/manifest.yaml")
[ -n "${image}" ] || die "the manifest pins no openvpn image"
run() { # <command> <args...>: from the shaper's image, in the rig's namespace
  sudo docker run --rm --network host --cap-drop ALL --cap-add NET_ADMIN --entrypoint "$1" "${image}" "${@:2}"
}
dev=$(run ip -4 route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | sed -n 1p)
[ -n "${dev}" ] || die "the rig has no IPv4 default route"
root() { run tc qdisc show dev "${dev}" root; }
shaper() { # the shaper's container, running or not
  sudo docker ps -aq --filter "label=com.docker.compose.project=${SMOKE_PROJECT}" --filter label=com.docker.compose.service=shaper
}
profile() { sudo morzer config get installation.profile; }
profiles() { # <list>: installation.profile, or none for an empty one
  if [ -n "$1" ]; then sudo morzer config set "installation.profile=$1"; else sudo morzer config unset installation.profile; fi
}
script() { # <rate> <network> <seconds>: the script alone, its output after that long
  sudo docker rm -f dotdash-rig-shaper >/dev/null 2>&1 || true
  sudo docker run -d --name dotdash-rig-shaper --network "$2" --cap-drop ALL --cap-add NET_ADMIN -e "SHAPER_RATE=$1" \
    -v "${release}/shaper/shaper.sh:/shaper/shaper.sh:ro" --entrypoint sh "${image}" /shaper/shaper.sh >/dev/null
  sleep "$3"
  sudo docker logs dotdash-rig-shaper 2>&1
  sudo docker stop dotdash-rig-shaper >/dev/null 2>&1 || true
  sudo docker rm -f dotdash-rig-shaper >/dev/null 2>&1 || true
}
restore() {
  sudo docker rm -f dotdash-rig-shaper >/dev/null 2>&1 || true
  run tc qdisc del dev "${dev}" root handle 77: >/dev/null 2>&1 || true
  run tc qdisc del dev "${dev}" root handle 88: >/dev/null 2>&1 || true
  profiles "${base}" >/dev/null 2>&1 || true
  sudo morzer config unset shaper_rate >/dev/null 2>&1 || true
}
trap restore EXIT

before=$(root)
was=$(profile)

# shaper_rate is 0 by default: the service exits saying so, and the apply
# fails and is rolled back, the rig's queue untouched.
msg="shaper_rate is 0: set the Mbit/s this machine may send, or turn the shaper profile off"
out=$(script 0 none 2)
grep -qxF "${msg}" <<<"${out}" || die "at shaper_rate=0, the script does not say \"${msg}\": ${out}"
if profiles "${on}" >/dev/null 2>&1; then die "the shaper profile was applied at shaper_rate=0"; fi
[ "$(profile)" = "${was}" ] || die "the refused apply left installation.profile at '$(profile)', not '${was}'"
[ -z "$(shaper)" ] || die "the refused apply left a shaper container"
[ "$(root)" = "${before}" ] || die "the refused apply left ${dev}'s root at '$(root)', not '${before}'"
echo "${0##*/}: shaper_rate=0 under the profile says \"${msg}\", fails the apply, which rolls back, and ${dev}'s queue is as it was"

# At 200 Mbit/s: the cap on the default route's device, the service healthy
# and held to NET_ADMIN alone on the host's network.
sudo morzer config set shaper_rate=200 >/dev/null || die "could not set shaper_rate=200"
profiles "${on}" >/dev/null || die "could not turn the shaper profile on at shaper_rate=200"
c=$(service_container shaper)
[ "$(sudo docker inspect -f '{{.State.Health.Status}}' "${c}")" = healthy ] || die "the shaper is not healthy"
got=$(sudo docker inspect -f '{{.HostConfig.NetworkMode}} {{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} privileged={{.HostConfig.Privileged}} drop={{json .HostConfig.CapDrop}} add={{json .HostConfig.CapAdd}} {{json .HostConfig.SecurityOpt}} pids={{.HostConfig.PidsLimit}} mem={{.HostConfig.Memory}} tmpfs={{json .HostConfig.Tmpfs}} mounts={{range .Mounts}}{{.Type}}:{{.Destination}}:{{.RW}};{{end}}' "${c}" | sed 's/CAP_//g')
want='host 0:0 ro=true privileged=false drop=["ALL"] add=["NET_ADMIN"] ["no-new-privileges:true"] pids=32 mem=33554432 tmpfs={"/run":"size=64k"} mounts=bind:/shaper/shaper.sh:false;'
[ "${got}" = "${want}" ] || die "the shaper runs as '${got}', not '${want}'"
r=$(root)
[[ ${r} == "qdisc htb 5e7a: root "* ]] || die "under the profile, ${dev}'s root is '${r}', not htb 5e7a:"
class=$(run tc class show dev "${dev}" classid 5e7a:1)
[[ ${class} == "class htb 5e7a:1 root leaf 5e7b: "*" rate 200Mbit ceil 200Mbit "* ]] ||
  die "under the profile, ${dev}'s class is '${class}', not 5e7a:1 at 200Mbit with 5e7b: under it"
leaf=$(run tc qdisc show dev "${dev}" parent 5e7a:1)
[[ ${leaf} == "qdisc fq_codel 5e7b: parent 5e7a:1 "* ]] || die "under the profile, 5e7a:1's leaf is '${leaf}', not fq_codel 5e7b:"
echo "${0##*/}: at shaper_rate=200, ${dev} carries htb 5e7a: with 5e7a:1 at 200Mbit and fq_codel under it, and the shaper is healthy with NET_ADMIN alone"

# What leaves by it goes through the class: pings to a documentation address,
# which the default route takes out by that device.
sent() { run tc -s class show dev "${dev}" classid 5e7a:1 | sed -n 's/^ *Sent \([0-9]*\) bytes.*/\1/p'; }
a=$(sent)
sudo ping -c 3 -W 1 192.0.2.1 >/dev/null 2>&1 || true
b=$(sent)
[ "${b:-0}" -gt "${a:-0}" ] || die "5e7a:1 counted nothing leaving: ${a:-none} bytes, then ${b:-none}"
echo "${0##*/}: what leaves by ${dev} goes through 5e7a:1 (${a} then ${b} bytes)"

# Off: the shaper stops and deletes its root, and the kernel's default is back.
profiles "${base}" >/dev/null || die "could not turn the shaper profile off"
[ -z "$(shaper)" ] || die "without the profile, a shaper container is left"
[ "$(root)" = "${before}" ] || die "without the profile, ${dev}'s root is '$(root)', not '${before}'"
echo "${0##*/}: without the profile the shaper is gone and ${dev}'s root is '${before}' again"

# A root of another kind is the operator's own: the shaper leaves it, saying
# so, and stays unhealthy, so the apply fails and rolls back, the tbf intact.
run tc qdisc replace dev "${dev}" root handle 77: tbf rate 1gbit burst 1mb latency 100ms ||
  die "could not set a tbf root on ${dev}"
tbf=$(root)
[[ ${tbf} == "qdisc tbf 77: root "* ]] || die "${dev}'s root is '${tbf}', not the tbf just set"
msg="${dev} has a root qdisc of its own (tbf): the shaper leaves it"
out=$(script 200 host 3)
grep -qxF "${msg}" <<<"${out}" || die "over a tbf root, the script does not say \"${msg}\": ${out}"
[ "$(root)" = "${tbf}" ] || die "the script moved the tbf root: '$(root)'"
if profiles "${on}" >/dev/null 2>&1; then die "the shaper profile was applied over a tbf root"; fi
[ "$(profile)" = "${was}" ] || die "the refused apply left installation.profile at '$(profile)', not '${was}'"
[ -z "$(shaper)" ] || die "the refused apply left a shaper container"
[ "$(root)" = "${tbf}" ] || die "the refused apply moved the tbf root: '$(root)'"
run tc qdisc del dev "${dev}" root handle 77: || die "could not delete the tbf root"
[ "$(root)" = "${before}" ] || die "with the tbf deleted, ${dev}'s root is '$(root)', not '${before}'"
echo "${0##*/}: a tbf root is left in place, saying \"${msg}\", and the apply fails and rolls back"

# A root of a default kind set with tc, at a handle of its own rather than
# the kernel's 0:, is the operator's too: the script leaves it, saying so.
run tc qdisc replace dev "${dev}" root handle 88: fq || die "could not set an fq root on ${dev}"
fq=$(root)
[[ ${fq} == "qdisc fq 88: root "* ]] || die "${dev}'s root is '${fq}', not the fq just set"
msg="${dev} has a root qdisc of its own (fq): the shaper leaves it"
out=$(script 200 host 3)
grep -qxF "${msg}" <<<"${out}" || die "over an fq root at 88:, the script does not say \"${msg}\": ${out}"
[ "$(root)" = "${fq}" ] || die "the script moved the fq root: '$(root)'"
run tc qdisc del dev "${dev}" root handle 88: || die "could not delete the fq root"
[ "$(root)" = "${before}" ] || die "with the fq deleted, ${dev}'s root is '$(root)', not '${before}'"
echo "${0##*/}: an fq root of the operator's own (88:) is left in place, saying \"${msg}\""

sudo morzer config unset shaper_rate >/dev/null || die "could not unset shaper_rate"
trap - EXIT
