#!/usr/bin/env bash
# What the server tells an authority it follows (manifest `published`): the
# facts task's JSON names this server as its devices' links do, carries the
# public key they carry, the days left on the site's certificate, its
# upstream_mode and its host's CPU and memory counters, and none of their
# credentials; and each upstreams line's verdict by its tag, as the
# observatory service last read it from the gate (every minute), none from
# before the lines changed: the rig's line alive with its time, a line added
# at a port nothing listens on down with none, and neither line's address or
# login.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

facts=$(sudo morzer task run facts --output) || die "the facts task failed"
jq -e . >/dev/null <<<"${facts}" || die "the facts are not JSON: ${facts}"
domain=$(jq -r .domain <<<"${facts}")
link=$(sudo morzer task run client-config --output -- --full | grep 'security=reality' | grep -m1 -F "@${domain}:") ||
  die "client-config printed no REALITY link to ${domain}, the facts' domain"
param() { sed -n "s/.*[?&]$1=\([^&#]*\).*/\1/p" <<<"${link}"; }

[ "$(jq -r .public_key <<<"${facts}")" = "$(param pbk)" ] || die "the facts' public key is not the links' pbk"
jq -e '.https_port | type == "number"' >/dev/null <<<"${facts}" || die "https_port is not a number"
jq -e '.encryption | startswith("mlkem768x25519plus.")' >/dev/null <<<"${facts}" || die "the facts carry no VLESS encryption string"
# Caddy's own CA here gives the site a certificate for 12 hours: 0 days.
jq -e '.cert_days | type == "number" and . >= 0' >/dev/null <<<"${facts}" || die "the facts carry no days left on the site's certificate"
sid=$(param sid)
[ -n "${sid}" ] || die "the REALITY link has no sid to look for"
! grep -qF "${sid}" <<<"${facts}" || die "the facts carry the short id, a credential"
# The CDN path, with no cdn_hosts set: a canary checks the server's CDNs by it.
[ "$(jq -r .cdn_path <<<"${facts}")" = "$(sudo cat /run/dotdash/secrets/cdn_xhttp_path)" ] || die "the facts do not carry the CDN path"
# The mode the gate runs the upstreams in: the default, which 36-upstreams.sh
# leaves upstream_mode at.
[ "$(jq -r .upstream_mode <<<"${facts}")" = failover ] ||
  die "the facts' upstream_mode is not the default, failover: $(jq -c .upstream_mode <<<"${facts}")"
echo "${0##*/}: facts name the server, carry its public key, encryption, CDN path, certificate's days and upstream_mode, and no short id"
# The host's CPU and memory counters (load), in the shape the manager reads.
jq -e '(.load | keys) == ["cores", "cpu", "mem"] and (.load.cpu | keys) == ["idle", "si", "steal", "total"]
  and (.load.mem | keys) == ["available", "total"] and ([.load.cores, .load.cpu[], .load.mem[]] | all(type == "number" and . == floor))
  and .load.cores >= 1 and .load.cpu.total > .load.cpu.idle and .load.mem.total >= .load.mem.available and .load.mem.available > 0' \
  <<<"${facts}" >/dev/null || die "the facts carry no load in its shape: $(jq -c .load <<<"${facts}")"
echo "${0##*/}: facts carry the host's CPU and memory counters (load)"

dead=$(random)
before=$(sudo cat /run/dotdash/secrets/upstreams)
restore() { printf '%s\n' "${before}" | sudo morzer secret set upstreams >/dev/null 2>&1 || true; }
trap restore EXIT
printf '%s\nname=dead | http://rigdead:%s@127.0.0.1:9\n' "${before}" "${dead}" | sudo morzer secret set upstreams >/dev/null ||
  die "could not add a dead line to upstreams"
# The observatory service restarts with the gate and drops what it read
# before (36-upstreams.sh's lines, under the same tags), so the facts carry
# no verdict until its first read, 15 s on.
facts=$(sudo morzer task run facts --output) || die "the facts task failed with two upstreams lines"
jq -e 'has("upstreams") | not' >/dev/null <<<"${facts}" ||
  die "the facts carry verdicts read before the upstreams changed: $(jq -c .upstreams <<<"${facts}")"
# The gate probes each line within 10 s, and the observatory service reads
# it within the minute.
for _ in $(seq 30); do
  facts=$(sudo morzer task run facts --output) || die "the facts task failed with two upstreams lines"
  jq -e '.upstreams | has("upstream-0") and has("upstream-b1")' >/dev/null 2>&1 <<<"${facts}" && break
  sleep 5
done
jq -e '.upstreams["upstream-0"] | .alive == true and (.delay_ms | type == "number")' >/dev/null <<<"${facts}" ||
  die "the facts carry no live verdict with a time on the rig's line: ${facts}"
jq -e '.upstreams["upstream-b1"] == {alive: false, delay_ms: null}' >/dev/null <<<"${facts}" ||
  die "the facts carry no dead verdict on the line nothing answers: ${facts}"
for word in rigdead "${dead}" 127.0.0.1:9 "$(sed 's/.*@//' /rig/upstream.conn)" "$(cat /rig/upstream.pass)"; do
  ! grep -qF -- "${word}" <<<"${facts}" || die "the facts carry an upstreams line's address or login"
done
echo "${0##*/}: facts carry each upstreams line's verdict by its tag, none read before the lines changed, the dead line's too, and no address or login"
