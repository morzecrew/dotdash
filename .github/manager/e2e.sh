#!/usr/bin/env bash
# dotdash-manager, the service, against a real server in the rig. The server
# runs before the manager, set up by hand: its group's name, subscriptions on
# and a device of its own. The service runs on the rig's loopback beside it,
# with the rig's morzer and age, and a file:// target both reach.
#
# Driven by its API with curl, as the UI drives it: set up, a recovery kit,
# the bucket and the authority; then the server taken over by its ticket,
# whose one-liner pipes the script to `sudo sh` where an operator pipes it to
# ssh. Apply shows its first document changing nothing; Publish sends it, the
# server applies it, its links stay as they were, the service's link for the
# device is the server's own, and the next preview is empty. Then a device
# added through the API reaches the server.
set -euo pipefail
die() {
	echo "e2e: $*" >&2
	sudo docker logs --tail 40 manager >&2 2>&1 || true
	exit 1
}

# uv's image of Python 3.13 on Alpine, as the rig is: forze needs 3.13.
image=ghcr.io/astral-sh/uv:0.10.10-python3.13-alpine@sha256:6e2a6c29c5d6e2e99479a2b8a4f14e717e3403a5e49631800466bbdd2a878929
base=http://localhost:8470 jar=/rig/manager.cookies
mkdir -p /rig/state /rig/manager-data

# The server, set up by hand.
sudo morzer config set name=g subscription=true >/dev/null || die "could not name the server's group"
phone=$(cat /proc/sys/kernel/random/uuid)
printf '%s phone\n' "${phone}" | sudo morzer secret set vless_clients >/dev/null || die "could not give the server a device"
sudo morzer apply >/dev/null || die "the server did not apply its own settings"
pbk_before=$(sudo morzer task run client-config --output -- --full | grep -o 'pbk=[^&]*' | sed -n 1p)
[ -n "${pbk_before}" ] || die "the server printed no REALITY link before the takeover"
echo "e2e: the server runs by hand, group g, with its device phone"

sudo docker run -d --name manager --network host -v /rig:/rig -w /rig/manager \
	-v /usr/local/bin/morzer:/usr/local/bin/morzer:ro -v /usr/local/bin/age:/usr/local/bin/age:ro \
	-v /usr/local/bin/age-keygen:/usr/local/bin/age-keygen:ro "${image}" \
	sh -c 'uv sync --locked --no-dev --quiet && exec uv run --no-sync dotdash-manager serve --data /rig/manager-data' \
	>/dev/null || die "could not start the service"
code=
for _ in $(seq 120); do
	code=$(sudo docker logs manager 2>&1 | sed -n 's/.*one-time code: //p')
	[ -z "${code}" ] || break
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
	sudo morzer sync now >/dev/null || die "the server did not apply its document: $(sudo morzer sync status 2>&1)"
	sudo morzer fleet publish >/dev/null || die "the server could not publish its row and facts"
	call POST /api/observe >/dev/null
}

call POST /api/setup "$(jq -nc --arg code "${code}" '{code: $code, passphrase: "correct horse battery staple"}')" >/dev/null
call POST /api/recovery-kit '{"generate": true}' >/dev/null
call PUT /api/network/bucket '{"target": "file:///rig/state"}' >/dev/null
call POST /api/network/bucket/test | jq -e .ok >/dev/null || die "the bucket's test failed"
authority=$(call POST /api/network/authority '{}' | jq -r .public_key)
echo "e2e: set up, with a recovery kit, the bucket and the authority ${authority}"

command=$(call POST /api/machines/a/tickets '{"action": "takeover", "kind": "server"}' | jq -r .command)
command=${command/ssh root@a sh/sudo sh}
said=$(eval "${command}") || die "the takeover's one-liner failed: ${said}"
echo "${said}"
grep -q '^a: taken over as inst_' <<<"${said}" || die "the service did not take the server over"
[ "$(sudo morzer config get sync.authority)" = "${authority}" ] || die "the server does not follow the authority"

call POST /api/observe >/dev/null
preview=$(call GET /api/apply)
jq -e '.blocked == [] and ([.machines[] | [.name, .state, .against, (.changes | length)]]
	== [["a", "first", "reported", 0]])' <<<"${preview}" >/dev/null ||
	die "the takeover's diff is not empty: ${preview}"
jq -e '.waiting == []' <<<"${preview}" >/dev/null ||
	die "the service has not read the server's facts: $(call GET /api/machines | jq -c '.[0] | {problems, health, seen}'); the target holds $(sudo find /rig/state -type f | sed 's|^/rig/state/||' | paste -sd' ')"
echo "e2e: Apply shows the server's first document changing nothing"

publish
links=$(sudo morzer task run client-config --output -- --full)
grep 'security=reality' <<<"${links}" | grep -qF "${pbk_before}" || die "the server's REALITY key changed under the manager"
grep -qF "vless://${phone}@" <<<"${links}" || die "the device's id changed under the manager"
[ "$(sudo morzer config get name)" = g ] || die "the server's group changed"
preview=$(call GET /api/apply)
jq -e '[.machines[] | [.state, .against]] == [["unchanged", "last"]]' <<<"${preview}" >/dev/null ||
	die "the next preview is not empty: ${preview}"
call GET /api/machines | jq -e '.[0] | .joined and .document_state == "ok" and (.document | startswith("applied"))' \
	>/dev/null || die "the server's row does not show its document applied: $(call GET /api/machines)"
url=$(sudo morzer task run client-config --output -- phone | grep -m1 '^https://') || die "client-config printed no URL"
[ "$(call GET /api/devices/phone/links | jq -r '.links[0].url')" = "${url}" ] ||
	die "the service's link for phone is not the server's ${url}"
echo "e2e: the server applied it with its keys, device and links as they were, and the next preview is empty"

call POST /api/devices '{"name": "tablet"}' >/dev/null
call GET /api/apply | jq -e '.machines[0].changes | map([.name, .item, .kind]) == [["vless_clients", "tablet", "added"]]' \
	>/dev/null || die "Apply does not show the new device alone: $(call GET /api/apply)"
publish
sudo morzer task run client-config --output -- --full | grep -q '^== tablet ==$' || die "the server does not list tablet"
echo "e2e: a device added through the service reached the server"
