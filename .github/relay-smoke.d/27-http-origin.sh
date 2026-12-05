#!/usr/bin/env bash
# The http-origin profile's door, beside own-site (relay.test, Caddy's own CA):
#
# - relay-entry prints the door's port and the xhttpSettings for the CDN's
#   form before http_origin_host is set, and asks for that name;
# - with http_origin_host set to two names, one with a gateway's path, the
#   line ends in origin= with both, and the settings' path is the line's
#   cdnpath;
# - http-origin without own-site is refused;
# - the door passes the CDNs' path on to Xray for an address in
#   http_origin_from, answers any other path with a 404, names no server,
#   and answers nobody with http_origin_from=none;
# - the facts carry the door: its port and whom it answers, any, none or a
#   list;
# - a word that is no address, or a line break, stops Caddy, and morzer
#   undoes the change.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

set_config() { sudo morzer config set "$@" >/dev/null || die "config set $* failed"; }
restore() {
  sudo morzer config unset http_origin_host http_origin_from >/dev/null 2>&1 || true
  sudo morzer config unset installation.profile >/dev/null 2>&1 || true
}
trap restore EXIT
entry() { sudo morzer task run relay-entry --output -- 127.0.0.1; }
# code <path>: the door's HTTP status for a GET of that path; Xray holds a
# download open, so curl's timeout ends it after the status has come.
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:8880$1" || true; }
# xray <code>: whether a status is Xray's: 200, or 400 for a GET without its
# padding. Caddy's door answers 404 alone, and 502 with Xray away.
xray() { case $1 in 200 | 400) return 0 ;; *) return 1 ;; esac; }

# Settings and parameters go in separate calls: morzer refuses them mixed.
set_config installation.domains=relay.test
set_config cert_issuer=internal http_origin_from=any
# Without own-site there is no Caddy to be the door: refused. On the rig
# morzer's port preflight refuses it before the render's own message.
! sudo morzer config set installation.profile=http-origin >/dev/null 2>&1 ||
  die "the http-origin profile was taken without own-site"
set_config installation.profile=own-site,http-origin
out=$(entry)
grep -q '^8880 (http_origin_port)' <<<"${out}" || die "relay-entry did not print the door's port: ${out}"
grep -qF '"uplinkChunkSize": 4096' <<<"${out}" || die "relay-entry did not print the door's xhttpSettings: ${out}"
grep -q 'Then set http_origin_host' <<<"${out}" || die "relay-entry did not ask for http_origin_host: ${out}"
door() { sudo morzer task run facts --output 2>/dev/null | jq -c .door; }
[ "$(door)" = '{"port":8880,"from":"any"}' ] || die "the facts do not carry the door's port and from=any: $(door)"
echo "${0##*/}: relay-entry prints the door's port and settings, and asks for the CDN's name; the facts carry the door"

set_config http_origin_host=cdn-door.test,alt-door.test/e/tok/s/
out=$(entry)
line=$(grep -m1 '^relay/1 ' <<<"${out}" || true)
grep -q ' origin=cdn-door\.test,alt-door\.test/e/tok/s/' <<<"${line}" || die "the line does not end in origin= with both names, the second's path kept: ${line}"
path=$(grep -o 'cdnpath=[^ ]*' <<<"${line}" | cut -d= -f2)
[ -n "${path}" ] || die "the line carries no cdnpath: ${line}"
grep -qF "\"path\": \"/${path}\"" <<<"${out}" || die "the settings' path is not the line's cdnpath /${path}: ${out}"
! grep -q 'Then set http_origin_host' <<<"${out}" || die "relay-entry still asks for http_origin_host"
echo "${0##*/}: with http_origin_host set, the line ends in origin=, and the settings take its cdnpath"

session=$(cat /proc/sys/kernel/random/uuid)
for _ in $(seq 15); do xray "$(code "/${path}/${session}")" && break; sleep 2; done
status=$(code "/${path}/${session}")
xray "${status}" || die "the door did not pass the CDNs' path on to Xray: ${status}"
[ "$(code /elsewhere)" = 404 ] || die "the door answered a path other than the CDNs': $(code /elsewhere)"
# Neither its own 404 nor what it passes back from Xray names Caddy.
for p in /elsewhere "/${path}/${session}"; do
  head=$(curl -s -D - -o /dev/null --max-time 5 "http://127.0.0.1:8880${p}" || true)
  ! grep -qiE '^(server|via):' <<<"${head}" || die "the door names Caddy on ${p}: ${head}"
done
set_config http_origin_from=none
[ "$(code "/${path}/${session}")" = 404 ] || die "with http_origin_from=none, the door still answered"
echo "${0##*/}: the door passes the CDNs' path alone, to the addresses in http_origin_from alone"
[ "$(door)" = '{"port":8880,"from":[]}' ] || die "with http_origin_from=none, the facts' door answers someone: $(door)"
set_config http_origin_from=192.0.2.1,198.51.100.0/24
[ "$(door)" = '{"port":8880,"from":["192.0.2.1","198.51.100.0/24"]}' ] || die "the facts' door does not list http_origin_from: $(door)"
echo "${0##*/}: the facts' door says whom it answers: any, none or a list"
# A word that is no address, or a line break, as a manager could send: Caddy
# refuses to start on it (caddy/start.sh), so the change fails its health
# check and morzer undoes it.
for bad in '192.0.2.1,not-an-address' $'192.0.2.1\n198.51.100.1'; do
  ! sudo morzer config set "http_origin_from=${bad}" >/dev/null 2>&1 || die "http_origin_from=$(printf %q "${bad}") was taken"
  [ "$(door)" = '{"port":8880,"from":["192.0.2.1","198.51.100.0/24"]}' ] || die "a refused http_origin_from stayed: $(door)"
done
echo "${0##*/}: Caddy refuses an http_origin_from word that is no address, and morzer undoes the change"
