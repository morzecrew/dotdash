#!/usr/bin/env bash
# dotdash-manager, the service, against a real server and a real relay in the
# rig. Both run before the manager, set up by hand: the server with its
# group's name, subscriptions on and a device of its own; the relay
# (RELAY_ARCHIVE, the published :main, signed with DEV_PUBKEY) beside it on
# port 9443, its relay/1 line in the server's relays and the server's server/1
# line in its servers. The service, its image as the workflow built it, runs
# on the rig's loopback beside them, and a file:// target all reach.
#
# Driven by its API with curl, as the UI drives it: set up, a recovery kit,
# the bucket and the authority; then the relay and the server taken over by
# their tickets, whose one-liners pipe the script to `sudo sh` where an
# operator pipes it to ssh. Apply shows the relay's first document changing
# nothing, and the server's only the relays parameter, which a server of 0.20
# reads, with its reason. Publish sends them, both apply them, the server's
# links and the relay's servers stay as they were, the service's link for the
# device is the server's own, and the next preview is empty. Then a device
# added through the API reaches the server.
set -euo pipefail
die() {
	echo "e2e: $*" >&2
	sudo docker logs --tail 40 manager >&2 2>&1 || true
	exit 1
}

# The image the workflow's image job built, which it loaded into the rig.
image=${MANAGER_IMAGE:-dotdash-manager:ci}
base=http://localhost:8470 jar=/rig/manager.cookies
mkdir -p /rig/state /rig/mirror /rig/manager-data
# Two products here: every morzer command names its own.
server=(sudo morzer --product dotdash) relay=(sudo morzer --product dotdash-relay)
on() { # <server|relay> <morzer args...>
	local m=$1
	shift
	if [ "${m}" = server ]; then "${server[@]}" "$@"; else "${relay[@]}" "$@"; fi
}

# The server, set up by hand.
"${server[@]}" config set name=g subscription=true >/dev/null || die "could not name the server's group"
phone=$(cat /proc/sys/kernel/random/uuid)
printf '%s phone\n' "${phone}" | "${server[@]}" secret set vless_clients >/dev/null || die "could not give the server a device"
"${server[@]}" apply >/dev/null || die "the server did not apply its own settings"
pbk_before=$("${server[@]}" task run client-config --output -- --full | grep -o 'pbk=[^&]*' | sed -n 1p)
[ -n "${pbk_before}" ] || die "the server printed no REALITY link before the takeover"
echo "e2e: the server runs by hand, group g, with its device phone"

# The relay beside it, by hand, as a relay set up before the manager is: a
# site of its own (0.29), under a domain of its own and the internal issuer,
# its Caddy's plain HTTP on a port the server's leaves free.
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
sudo morzer init --mode dev --release "${RELAY_ARCHIVE:?the relay archive}" --require-signature \
	--no-recovery-recipient --install-units=false --signing-key "${DEV_PUBKEY:?the dev channel key}" \
	--domain relay.test --set cert_issuer=internal --set http_port=9080 \
	--set name=r1 --set "entry_host=${host}" --set https_port=9443 >/dev/null ||
	die "could not install the relay"
"${relay[@]}" apply >/dev/null || die "the relay did not come up"
line=$("${relay[@]}" task run relay-entry --output | grep '^relay/1 ') || die "relay-entry printed no relay/1 line"
printf '%s\n' "${line}" | "${server[@]}" secret set relays >/dev/null || die "could not give the server the relay's line"
"${server[@]}" apply >/dev/null || die "the server did not apply the relay's line"
servers=$("${server[@]}" task run relay-config --output -- r1 | grep '^server/1 ') || die "relay-config printed no server/1 line"
printf '%s\n' "${servers}" | "${relay[@]}" secret set servers >/dev/null || die "could not give the relay the server's line"
"${relay[@]}" apply >/dev/null || die "the relay did not apply the server's line"
echo "e2e: the relay r1 runs by hand beside it, in the server's relays, the server in its servers"

# As the bundle runs it, but as root: the server's morzer, root, made the target.
sudo docker run -d --name manager --network host --read-only --tmpfs /tmp --user 0:0 \
	-v /rig/manager-data:/data -v /rig/state:/rig/state -v /rig/mirror:/rig/mirror "${image}" >/dev/null || die "could not start the service"
# The code is printed before uvicorn listens: wait for both.
code=
for _ in $(seq 120); do
	logs=$(sudo docker logs manager 2>&1)
	code=$(sed -n 's/.*one-time code: //p' <<<"${logs}")
	[ -z "${code}" ] || [[ ${logs} != *"Uvicorn running"* ]] || break
	sleep 2
done
[ -n "${code}" ] || die "the service printed no setup code"

# One API call: its body, or the reason it failed. A 401 refreshes the
# session once: the access token lasts 10 minutes.
call() {
	local data=() out status try
	[ $# -lt 3 ] || data=(--data "$3")
	for try in 1 2; do
		out=$(curl --noproxy '*' -sS -b "${jar}" -c "${jar}" -X "$1" -H "Origin: ${base}" \
			-H 'Content-Type: application/json' ${data[@]+"${data[@]}"} -w '\n%{http_code}' "${base}$2") ||
			die "$1 $2: no answer"
		status=${out##*$'\n'} out=${out%$'\n'*}
		if [ "${status}" = 401 ] && [ "${try}" = 1 ]; then
			curl --noproxy '*' -sS -b "${jar}" -c "${jar}" -X POST -H "Origin: ${base}" "${base}/api/auth/refresh" >/dev/null
			continue
		fi
		break
	done
	[[ ${status} == 2* ]] || die "$1 $2 answered ${status}: ${out}"
	printf '%s' "${out}"
}
publish() {
	local preview
	preview=$(call GET /api/apply)
	call POST /api/apply "$(jq -c '{revision, digest}' <<<"${preview}")" | jq -e '.sent | all(.serial)' >/dev/null ||
		die "Publish did not send every document: ${preview}"
	local m
	for m in server relay; do
		on "${m}" sync now >/dev/null || die "the ${m} did not apply its document: $(on "${m}" sync status 2>&1)"
		on "${m}" fleet publish >/dev/null || die "the ${m} could not publish its row and facts"
	done
	call POST /api/observe >/dev/null
}

call POST /api/setup "$(jq -nc --arg code "${code}" '{code: $code, passphrase: "correct horse battery staple"}')" >/dev/null
call POST /api/recovery-kit '{"generate": true}' >/dev/null
call PUT /api/network/bucket '{"target": "file:///rig/state"}' >/dev/null
call POST /api/network/bucket/test | jq -e .ok >/dev/null || die "the bucket's test failed"
call PUT /api/network/mirror '{"target": "file:///rig/mirror"}' >/dev/null
call POST /api/network/mirror/test | jq -e .ok >/dev/null || die "the mirror's test failed"
authority=$(call POST /api/network/authority '{}' | jq -r .public_key)
echo "e2e: set up, with a recovery kit, the bucket, a mirror and the authority ${authority}"

# Relays first: the server's relays come from their facts.
take_over() { # <name> <kind>
	local command said
	command=$(call POST "/api/machines/$1/tickets" "$(jq -nc --arg kind "$2" '{action: "takeover", kind: $kind}')" |
		jq -r .command)
	command=${command/ssh root@$1 sh/sudo sh}
	said=$(eval "${command}") || die "$1's takeover one-liner failed: ${said}"
	echo "${said}"
	grep -q "^$1: taken over as inst_" <<<"${said}" || die "the service did not take $1 over"
}
take_over r1 relay
take_over a server
# Both its keys, minisign's and the ML-DSA-65 one: each document applying
# below is checked against both, by a morzer that refuses one without it.
for m in server relay; do
	[[ "$(on "${m}" config get sync.authority)" == "${authority},mldsa65:"* ]] ||
		die "the ${m} does not follow the authority by both its keys: $(on "${m}" config get sync.authority)"
done
# The mirror, each machine's second backup target under its own prefix.
for m in server:a relay:r1; do
	targets=$(on "${m%%:*}" backup target list --json)
	grep -qF "\"file:///rig/mirror/backups/${m#*:}\"" <<<"${targets}" ||
		die "the ${m%%:*} does not back up to the mirror: ${targets}"
done

call POST /api/observe >/dev/null
preview=$(call GET /api/apply)
jq -e '.waiting == []' <<<"${preview}" >/dev/null ||
	die "the service has not read every machine's facts: ${preview}; $(call GET /api/machines | jq -c 'map({name, problems, health})')"
jq -e '.blocked == [] and ([.machines[] | [.name, .state, .against]] == [["a", "first", "reported"], ["r1", "first", "reported"]])
	and (.machines[1].changes == [])
	and (.machines[0].changes | map([.section, .name, .item, .kind]) == [["parameters", "relays", "r1", "added"]])
	and (.machines[0].changes[0].reason | test("0.20"))' <<<"${preview}" >/dev/null ||
	die "the takeover's diff is not the one expected: ${preview}"
echo "e2e: Apply shows the relay's first document changing nothing, the server's only the relays parameter, with its reason"

publish
call GET /api/backups | jq -e '.last_bucket.ok and .last_mirror.ok' >/dev/null ||
	die "Publish's snapshot did not reach the bucket and the mirror: $(call GET /api/backups)"
# Each grep reads what a variable holds: a grep -q or -m1 that stops early in a
# pipe from morzer would fail the pipe (pipefail) once the output outgrows it.
links=$("${server[@]}" task run client-config --output -- --full)
grep 'security=reality' <<<"${links}" | grep -cF "${pbk_before}" >/dev/null ||
	die "the server's REALITY key changed under the manager: $(grep -o 'pbk=[^&]*' <<<"${links}" | sort -u | paste -sd' ') against ${pbk_before}"
grep -qF "vless://${phone}@" <<<"${links}" || die "the device's id changed under the manager"
[ "$("${server[@]}" config get name)" = g ] || die "the server's group changed"
[ "$(sudo cat /run/dotdash-relay/secrets/servers)" = "${servers}" ] || die "the relay's servers line changed under the manager"
sudo grep -qxF "${line}" /run/dotdash/secrets/relays || die "the relay's line left the server's relays"
preview=$(call GET /api/apply)
jq -e '[.machines[] | [.state, .against]] == [["unchanged", "last"], ["unchanged", "last"]]' <<<"${preview}" >/dev/null ||
	die "the next preview is not empty: ${preview}"
call GET /api/machines | jq -e 'all(.joined and .document_state == "ok" and (.document | startswith("applied")))' \
	>/dev/null || die "a machine's row does not show its document applied: $(call GET /api/machines)"
out=$("${server[@]}" task run client-config --output -- phone) && url=$(grep -m1 '^https://' <<<"${out}") ||
	die "client-config printed no URL"
[ "$(call GET /api/devices/phone@g/links | jq -r '.links[0].url')" = "${url}" ] ||
	die "the service's link for phone is not the server's ${url}"
echo "e2e: both applied theirs, with keys, device, links and lines as they were, and the next preview is empty"

call POST /api/devices '{"name": "tablet"}' >/dev/null
call GET /api/apply | jq -e '[.machines[] | .changes | map([.name, .item, .kind])] == [[["vless_clients", "tablet", "added"]], []]' \
	>/dev/null || die "Apply does not show the new device alone: $(call GET /api/apply)"
publish
out=$("${server[@]}" task run client-config --output -- --full)
grep -q '^== tablet ==$' <<<"${out}" || die "the server does not list tablet"
echo "e2e: a device added through the service reached the server"
