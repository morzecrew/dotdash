#!/usr/bin/env bash
# The location task. Through the stand-in server (pre-apply/10-server.sh),
# which lets traffic straight out, it prints the rig's own exit, and --json
# the same; it names the host's timezone from its /etc/localtime link and
# its locale from /etc/locale.conf, and changes nothing, Xray included. A
# lookup URL on the rig, a listener that logs what reaches it, is reached
# through dotdash while the stand-in runs; with the stand-in stopped the
# task still reports, the lookup not observed, and nothing reached the
# listener: no lookup went around dotdash.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
busybox=$(sudo docker image ls --format '{{.Repository}} {{.ID}}' | awk '$1 ~ /busybox/ { print $2; exit }') && [ -n "${busybox}" ] || die "no busybox image in the rig"
started() { sudo docker inspect -f '{{.State.StartedAt}}' "$(service_container xray)"; }
task() { sudo morzer task run location --output 2>&1; }

# The rig's own: a timezone by a relative link, as timedatectl makes one, and
# a system locale. The dind rig is Alpine, with no tzdata until added.
[ -f /usr/share/zoneinfo/Europe/Riga ] || sudo apk add -q tzdata >/dev/null || die "could not add tzdata to the rig"
saved=$(mktemp -d)
sudo cp -a /etc/localtime "${saved}/" 2>/dev/null || true
sudo cp -a /etc/locale.conf "${saved}/" 2>/dev/null || true
sudo ln -sfn ../usr/share/zoneinfo/Europe/Riga /etc/localtime
printf 'LANG=C.UTF-8\n' | sudo tee /etc/locale.conf >/dev/null
restore() {
  sudo rm -f /etc/localtime /etc/locale.conf
  sudo cp -a "${saved}/." /etc/ 2>/dev/null || true
  sudo rm -rf "${saved}"
  sudo docker rm -f client-rig-trap >/dev/null 2>&1 || true
}
trap restore EXIT

own=$(curl -s --max-time 10 https://api.ipify.org) || die "api.ipify.org does not answer the rig directly"
before=$(started)
exit4() { # the IPv4 exit line names <own>, with or without its details
  local line
  line=$(grep '^IPv4 exit ' <<<"$1") || return 1
  [[ ${line} == "IPv4 exit        ${own}" || ${line} == "IPv4 exit        ${own}"[,\;]* ]]
}
for _ in $(seq 20); do
  out=$(task) && exit4 "${out}" && break
  sleep 3
done
exit4 "${out}" || die "the location task does not print the rig's exit ${own}: ${out}"
grep -qx 'Host timezone    Europe/Riga' <<<"${out}" || die "the location task does not name the rig's timezone: ${out}"
grep -qx 'Locale           C.UTF-8 (system default)' <<<"${out}" || die "the location task does not print the rig's locale: ${out}"
[ "$(tail -n1 <<<"${out}")" = 'Changed          nothing' ] || die "the location task does not end with Changed nothing: ${out}"
json=$(sudo morzer task run location --output -- --json 2>/dev/null) || die "location -- --json failed"
jq -e --arg own "${own}" '.location == 1 and .ipv4.address == $own and .host.timezone == "Europe/Riga" and .changed == "nothing"' \
  <<<"${json}" >/dev/null || die "location --json is not the same report: ${json}"
[ "$(readlink /etc/localtime)" = ../usr/share/zoneinfo/Europe/Riga ] || die "the location task changed the rig's /etc/localtime"
echo "60-location.sh: the location task prints the exit through dotdash, the host's timezone and locale, as text and JSON, and changes nothing"

# A lookup on the rig: the stand-in reaches it, so it was through dotdash.
listen() {
  sudo docker rm -f client-rig-trap >/dev/null 2>&1 || true
  sudo docker run -d --name client-rig-trap -p 8443:8443 "${busybox}" nc -l -p 8443 >/dev/null
}
reached() { echo $(($(sudo docker logs client-rig-trap 2>&1 | wc -c))); }
sudo morzer config set "location_url=https://${host}:8443" >/dev/null
sudo morzer config set location_url6=none >/dev/null
sudo morzer config set location_info_url=none >/dev/null
listen
out=$(task) || die "the location task failed with the lookup on the rig: ${out}"
grep -q "^IPv4 exit        not observed: ${host}:8443 through socks5h://127.0.0.1:7891: " <<<"${out}" ||
  die "the lookup on the rig was not reported as not observed: ${out}"
grep -qx 'IPv6 exit        not looked up' <<<"${out}" || die "location_url6=none still looked IPv6 up: ${out}"
[ "$(reached)" -gt 0 ] || die "the lookup on the rig never reached it through dotdash"

listen
sudo docker stop client-rig-server >/dev/null
rc=0
out=$(task) || rc=$?
sudo docker start client-rig-server >/dev/null
[ "${rc}" = 0 ] || die "with dotdash gone the location task did not report (exit ${rc}): ${out}"
grep -q '^IPv4 exit        not observed: ' <<<"${out}" || die "with dotdash gone the lookup was observed: ${out}"
[ "$(reached)" = 0 ] || die "with dotdash gone a lookup reached the rig directly"
sudo morzer config unset location_url >/dev/null
sudo morzer config unset location_url6 >/dev/null
sudo morzer config unset location_info_url >/dev/null
[ "$(started)" = "${before}" ] || die "the location task, or its parameters, restarted Xray"
echo "60-location.sh: lookups go through dotdash, and with it gone they are not observed and never tried directly"
