#!/usr/bin/env bash
# What a real machine has before its first apply and this rig does not: an
# upstream proxy, and the URL the healthcheck fetches through it. The workflows'
# init-args already gave init the domain, that URL (http://11.99.0.10:8000/)
# and cert_issuer=internal, which needs no Let's Encrypt; only the upstream's
# address is known no earlier than here.
#
# The target has a fixed address in a subnet that is not private (11.99.0.0/24,
# never routed publicly), so the hooks reach it by address: with resolve=gateway,
# the default, Xray resolves names itself and blocks private addresses, and a
# name only the rig knows would resolve nowhere. 35-resolve.sh uses the name
# `target`, which the upstream resolves, to show what resolve=upstream hands it.
#
# The upstream is an Xray HTTP proxy with one account, which replaces the
# random value smoke.sh set, so a later hook can break the credentials on
# purpose (/rig/upstream.conn keeps the right "user:pass@host:port", and
# /rig/upstream.pass the password alone, for a release before it). It
# shares a network with the healthcheck's target, which only it resolves; the
# bundle's Xray reaches it on the rig's docker0 address. The target also stands in for the
# IP-echo and network-lookup services exit-check asks, and the exit-score
# service exit-title asks, and serves /blob, /blob8 and POST /upload for the
# benchmark. Both run images
# the bundle pins, already in the rig.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

pinned() { sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "$1" | sed -n 1p; }
xray=$(pinned ghcr.io/morzecrew/xray)
caddy=$(pinned ghcr.io/morzecrew/caddy-acmedns)
[ -n "${xray}" ] && [ -n "${caddy}" ] || die "the bundle's pinned images are not in the rig"
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')

mkdir -p /rig/upstream /rig/target /rig/upstream-log
pass=$(random)
printf 'rig:%s@%s:18080' "${pass}" "${host}" >/rig/upstream.conn
printf '%s' "${pass}" >/rig/upstream.pass
# It logs every destination it is asked for (35-resolve.sh reads them).
jq -n --arg pass "${pass}" '{log: {access: "/log/access.log", loglevel: "warning"},
  inbounds: [{listen: "0.0.0.0", port: 8080, protocol: "http",
  settings: {accounts: [{user: "rig", pass: $pass}]}}], outbounds: [{protocol: "freedom"}]}' \
  >/rig/upstream/upstream.json
chmod 0777 /rig/upstream-log
cat >/rig/target/Caddyfile <<'EOF'
{
	admin off
}
:8000 {
	respond /ip4 "203.0.113.7"
	respond /ip6 "2001:db8::7"
	respond /info/203.0.113.7/org "AS64500 Rig Network"
	respond /info/203.0.113.7/country "ZZ"
	respond /info/2001:db8::7/org "AS64501 Other Network"
	respond /info/2001:db8::7/country "YY"
	handle /score/203.0.113.7 {
		root * /etc/caddy
		rewrite * /score.json
		file_server
	}
	@blob path /blob /blob8
	handle @blob {
		root * /etc/caddy
		file_server
	}
	# The byte count of what was posted: the placeholder reads the whole body.
	@upload {
		method POST
		path /upload
	}
	handle @upload {
		header Content-Type text/plain
		templates
		respond `{{len (placeholder "http.request.body")}}`
	}
	respond "ok"
}
EOF
# 1 MiB for the benchmark's transfers, 8 MiB for the download its fetches
# under load run beside (.github/bench).
head -c 1048576 /dev/urandom >/rig/target/blob
head -c 8388608 /dev/urandom >/rig/target/blob8
# The exit's score, as proxycheck.io's v3 API answers for an address
# (47-subscription.sh).
jq -n '{status: "ok", "203.0.113.7": {
  network: {asn: "AS64500", range: "203.0.113.0/24", hostname: null, provider: "Rig Network", organisation: null, type: "Hosting"},
  location: {country_name: null, country_code: "ZZ"},
  device_estimate: {address: 1, subnet: 3},
  detections: {proxy: false, vpn: true, compromised: false, scraper: false, tor: false, hosting: true, anonymous: true,
    risk: 66, confidence: 100, first_seen: null, last_seen: null, times_seen: null},
  detection_history: null, attack_history: null, operator: null, last_updated: "2026-11-30T00:00:00Z"},
  query_time: 5}' >/rig/target/score.json
chmod -R a+rX /rig/upstream /rig/target
chmod a+r /rig/upstream.conn /rig/upstream.pass
sudo docker network create --subnet 11.99.0.0/24 dotdash-rig >/dev/null
sudo docker run -d --name dotdash-rig-target --network dotdash-rig --ip 11.99.0.10 --network-alias target \
  -v /rig/target:/etc/caddy:ro "${caddy}" >/dev/null
sudo docker run -d --name dotdash-rig-upstream --network dotdash-rig -p 18080:8080 \
  -v /rig/upstream:/etc/xray:ro -v /rig/upstream-log:/log "${xray}" >/dev/null

# Before the first apply morzer has nothing to restart, and says so.
printf 'http://%s name=rig\n' "$(cat /rig/upstream.conn)" | sudo morzer secret set upstreams >/dev/null 2>&1 || true
