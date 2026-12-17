#!/usr/bin/env bash
# What the relay tells an authority it follows (manifest `published`): the
# facts task's JSON is relay-entry's line, at entry_host, which relay-entry
# also takes when given no address; without either, both take the relay's
# domain. They carry the relay's name and nonce, the XHTTP and CDN paths
# its site serves, its host's CPU and memory counters, and each server
# group's state as the gateway's agent found it, the server it routes each
# through among them. A malformed name, which no server would take, is
# refused by both, and name can't be unset.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

restore() { sudo morzer config unset entry_host >/dev/null; }
facts=$(sudo morzer task run facts --output) || die "the facts task failed with no entry_host"
jq -e '.entry_host == "relay.test" and .site == "relay.test"' <<<"${facts}" >/dev/null ||
  die "with no entry_host, the facts' entry host and site are not the relay's domain: $(jq -c '{entry_host, site}' <<<"${facts}")"
jq -e '(.own_site.xhttp_path | test("^[0-9a-f]{32}$")) and (.cdn_path | test("^[0-9a-f]{24}$"))' <<<"${facts}" >/dev/null ||
  die "the facts lack the XHTTP path or the CDN path"
# The host's CPU and memory counters (load), in the shape the manager reads.
jq -e '(.load | keys) == ["cores", "cpu", "mem"] and (.load.cpu | keys) == ["idle", "si", "steal", "total"]
  and (.load.mem | keys) == ["available", "total"] and ([.load.cores, .load.cpu[], .load.mem[]] | all(type == "number" and . == floor))
  and .load.cores >= 1 and .load.cpu.total > .load.cpu.idle and .load.mem.total >= .load.mem.available and .load.mem.available > 0' \
  <<<"${facts}" >/dev/null || die "the facts carry no load in its shape: $(jq -c .load <<<"${facts}")"
echo "${0##*/}: facts carry the host's CPU and memory counters (load)"

sudo morzer config set entry_host=127.0.0.1 >/dev/null || die "could not set entry_host"
facts=$(sudo morzer task run facts --output) || { restore; die "the facts task failed"; }
entry=$(sudo morzer task run relay-entry --output | grep -m1 '^relay/1 ' || true)
restore
[ -n "${entry}" ] || die "relay-entry with entry_host and no argument printed no relay/1 line"
read -r _ name nonce host site pbk sid enc _ <<<"${entry}"
[ "${host}" = 127.0.0.1 ] || die "relay-entry with entry_host=127.0.0.1 gave the host as ${host}"
want=$(jq -nc --arg n "${name}" --arg o "${nonce}" --arg h "${host}" --arg s "${site}" --arg p "${pbk}" --arg i "${sid}" --arg e "${enc}" \
  '{name: $n, nonce: $o, entry_host: $h, site: $s, public_key: $p, short_id: $i, encryption: $e}')
got=$(jq -c '{name, nonce, entry_host, site, public_key, short_id, encryption}' <<<"${facts}") || die "the facts are not JSON: ${facts}"
[ "${got}" = "${want}" ] || die "the facts are not relay-entry's line: ${got} against ${want}"
jq -e 'has("clients") or has("via") | not' <<<"${facts}" >/dev/null || die "the facts still carry clients or via"
# The whole line too, word by word, which the manager hands the servers as it is.
[ "$(jq -r '.line | join(" ")' <<<"${facts}")" = "${entry}" ] || die "the facts' line is not relay-entry's: $(jq -c .line <<<"${facts}")"
echo "${0##*/}: facts are relay-entry's line at entry_host, by its fields and whole, with its name and nonce, and relay-entry takes entry_host too"

# Each group by name: live, its server answering, one device, the digest of
# its list as the server serves it (the stand-in's one file that is no
# subscription), and its age.
list=$(find /rig/relay/web -type f ! -name "$(cat /rig/relay/token)*")
digest=$(sha256sum <"${list}" | cut -c1-8)
got=$(jq -c '.groups.s1 | {state, servers, devices, digest, age: (.list_age < 120)}' <<<"${facts}")
[ "${got}" = "{\"state\":\"live\",\"servers\":{\"www.gstatic.com\":true},\"devices\":1,\"digest\":\"${digest}\",\"age\":true}" ] ||
  die "the facts' group s1 is not live with its server, one device, digest ${digest} and a recent list: $(jq -c .groups <<<"${facts}")"
jq -e '.groups.s1.ms | keys == ["www.gstatic.com"] and (.["www.gstatic.com"] | type == "number" and . >= 0)' <<<"${facts}" >/dev/null ||
  die "the facts' group s1 has no latency for its server: $(jq -c .groups.s1 <<<"${facts}")"
# The server its balancer routes the group through: its one, once Xray's
# observatory has checked it and the gateway's agent asked, a round or two.
for _ in $(seq 36); do
  ! jq -e '.groups.s1.picked == "www.gstatic.com"' <<<"${facts}" >/dev/null || break
  sleep 5
  facts=$(sudo morzer task run facts --output) || die "the facts task failed"
done
jq -e '.groups.s1.picked == "www.gstatic.com"' <<<"${facts}" >/dev/null ||
  die "the facts' group s1 names no server it goes through: $(jq -c .groups.s1 <<<"${facts}")"
echo "${0##*/}: the facts carry each server group's state, servers, each one's latency, the one picked, devices, list digest and age"

# A malformed name: relay-entry and the facts refuse it, as no server would
# take the line; and name can't be unset.
unname() { sudo morzer config set name=r1 >/dev/null; sudo morzer config unset entry_host >/dev/null; }
sudo morzer config set entry_host=127.0.0.1 name=bad/name >/dev/null || { unname; die "could not set a malformed name"; }
if out=$(sudo morzer task run relay-entry --output 2>&1); then unname; die "relay-entry printed a line for a malformed name: ${out}"; fi
grep -q 'name is not 1 to 24' <<<"${out}" || { unname; die "relay-entry refused a malformed name without saying why: ${out}"; }
! sudo morzer task run facts --output >/dev/null 2>&1 || { unname; die "the facts went out with a malformed name"; }
unname
! sudo morzer config unset name >/dev/null 2>&1 || { sudo morzer config set name=r1 >/dev/null; die "name, required, was unset"; }
echo "${0##*/}: relay-entry and the facts refuse a malformed name, and name can't be unset"
