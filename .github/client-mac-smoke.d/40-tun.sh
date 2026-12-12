#!/usr/bin/env bash
# The tun profile on a Mac: utun99 comes up, apps' lookups get Xray's fake
# addresses from the system resolver, and a plain request, with no proxy
# settings, goes through dotdash; killswitch=off takes the kill switch's pf
# rules out and killswitch=on puts them back; and back on the base files the
# TUN, its resolver and the rules are gone. The stand-in server and the
# runner's own way out around the kill switch are pre-apply/10-server.sh's.
# shellcheck source=/dev/null
. "${SMOKE_LIB}"
set -euo pipefail
ANCHOR=com.apple/dotdash-client

fake() { # <name>: the address the system resolver gives it
  dscacheutil -q host -a name "$1" | awk '/^ip_address:/ { print $2; exit }'
}
rules() { sudo pfctl -a "${ANCHOR}" -s rules 2>/dev/null | grep -c . || true; }

sudo morzer config set installation.profile=tun >/dev/null
ifconfig utun99 >/dev/null 2>&1 || die "under the tun profile there is no utun99"
addr=$(fake "tun-check-$$.example.com")
[[ ${addr} == 198.1[89].* ]] || die "the system resolver gave ${addr:-nothing}, not a fake address: $(scutil --dns | head -20)"
# Xray's access log names a connection by the fake address it went to.
out=$(curl -s -o /dev/null -w '%{http_code} %{remote_ip}' --max-time 15 https://cp.cloudflare.com/generate_204 || true)
[ "${out% *}" = 204 ] || die "a plain request answered ${out}, not 204, through the TUN"
[[ ${out#* } == 198.1[89].* ]] || die "a plain request went to ${out#* }, not a fake address"
sudo morzer logs --tail 300 2>&1 | grep -qF "accepted tcp:${out#* }:443 [tun -> dotdash-" \
  || die "the plain request did not go from the TUN to a dotdash link: $(sudo morzer logs --tail 40 2>&1)"
[ "$(rules)" -gt 0 ] || die "the kill switch's rules are not in ${ANCHOR}"
# The links task reads Xray's metrics on loopback, as a launchd program.
for _ in $(seq 40); do
  out=$(sudo morzer task run links --output 2>&1) && grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" && break
  sleep 3
done
grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" || die "on a Mac, the links task does not show dotdash-1-reality up: ${out}"
echo "ok: under the tun profile, utun99 is up, lookups are Xray's and a plain request goes through dotdash, behind the kill switch"

sudo morzer config set killswitch=off >/dev/null
[ "$(rules)" = 0 ] || die "killswitch=off left $(rules) rule(s) in ${ANCHOR}"
sudo morzer config set killswitch=on >/dev/null
[ "$(rules)" -gt 0 ] || die "killswitch=on put no rules back in ${ANCHOR}"
echo "ok: killswitch=off takes the rules out, killswitch=on puts them back"

sudo morzer config unset installation.profile >/dev/null
! ifconfig utun99 >/dev/null 2>&1 || die "utun99 outlived the tun profile"
! scutil --dns | grep -q 169.254.10.1 || die "the TUN's resolver outlived the tun profile"
[ "$(rules)" = 0 ] || die "the kill switch's rules outlived the tun profile"
echo "ok: back on the base files, the TUN, its resolver and the rules are gone"
