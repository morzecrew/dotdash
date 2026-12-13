#!/usr/bin/env bash
# The location task on a Mac, a launchd program run as root: through the
# stand-in server (pre-apply/10-server.sh), which lets traffic out, it prints
# the runner's own exit; it names the Mac's timezone by its /etc/localtime
# link, reads the console user's locale as that user, suggests systemsetup
# if anything, and changes nothing.
# shellcheck source=/dev/null
. "${SMOKE_LIB}"
set -euo pipefail

own=$(curl -s --max-time 10 https://api.ipify.org) || die "api.ipify.org does not answer the runner directly"
target=$(readlink /etc/localtime)
exit4() { # the IPv4 exit line names <own>, with or without its details
  local line
  line=$(grep '^IPv4 exit ' <<<"$1") || return 1
  [[ ${line} == "IPv4 exit        ${own}" || ${line} == "IPv4 exit        ${own}"[,\;]* ]]
}
for _ in $(seq 20); do
  out=$(sudo morzer task run location --output 2>&1) && exit4 "${out}" && break
  sleep 3
done
exit4 "${out}" || die "on a Mac, the location task does not print the runner's exit ${own}: ${out}"
grep -qx "Host timezone    ${target##*zoneinfo/}" <<<"${out}" || die "on a Mac, the location task does not name the timezone ${target}: ${out}"
locale=$(grep '^Locale ' <<<"${out}") || die "on a Mac, the location task prints no locale: ${out}"
[[ ${locale} == *"(the console user's)" || ${locale} == "Locale           unknown: no one is logged in at the console" ]] ||
  die "on a Mac, the console user's locale was not read: ${locale}"
if grep -q '^To match ' <<<"${out}"; then
  grep -q '^To match         sudo systemsetup -settimezone ' <<<"${out}" || die "on a Mac, To match is not systemsetup: ${out}"
fi
[ "$(tail -n1 <<<"${out}")" = 'Changed          nothing' ] || die "on a Mac, the location task does not end with Changed nothing: ${out}"
[ "$(readlink /etc/localtime)" = "${target}" ] || die "on a Mac, the location task changed /etc/localtime"
echo "ok: on a Mac, the location task prints the exit through dotdash, the timezone and the console user's locale, and changes nothing"
