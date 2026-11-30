#!/usr/bin/env bash
# The CDN checks: facts checks each CDN in front of a relay through it, as
# devices' CDN links go, and gives each by name under the target's cdn. Set
# on rig@s2 here, cdn= and door= in its line, and taken off again. The CDN
# stand-in is Caddy, under a certificate of its own for cdn.test, door.test
# and gw.door.test, on the canary's network, where those names are its. It
# passes cdn.test on to an Xray standing in for a relay's CDN inbound,
# disguised on the CDN path, and the door's names to a plain XHTTP inbound on
# that path, where a relay's door sends them; gw.door.test gives that path as
# its own (<name>/<path>). Each gets through while the stand-in answers,
# carrying the disguise's X-Part uploads to cdn.test, and none once it stops,
# with REALITY up all along: the checks go through the CDN. No public CA
# signed the stand-in's certificate, and the image builds the CDN outbounds
# itself, so a copy of the canary service trusting it (SSL_CERT_FILE) stands
# in for the service meanwhile, on its network name and mounts.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
[ -n "${xray}" ] || die "the bundle's pinned xray image is not in the rig"
# The servers' and relays' Caddy, as their manifests pin it.
caddy=ghcr.io/morzecrew/caddy-acmedns:2.11.9@sha256:dc79ea2911cef94863e8f70d84aa5d1f5df9522e4e7ef09e5a7d5bf6561e1953
id=$(sudo jq -r '.inbounds[0].settings.clients[0].id' /rig/server/config.json)
path=$(openssl rand -hex 12)
network=$(sudo docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$(service_container canary)")

restore() {
  sudo docker rm -f canary-rig-cdn canary-rig-cdn-origin canary-rig-cdn-canary >/dev/null 2>&1 || true
  sudo docker start "${canary:-}" >/dev/null 2>&1 || true
  sudo morzer secret set targets </rig/targets >/dev/null 2>&1 || true
}
trap restore EXIT

facts() {
  local out
  out=$(sudo morzer task run facts --output 2>&1) || die "facts failed: ${out}"
  grep -m1 '^{' <<<"${out}"
}

mkdir -p /rig/cdn /rig/cdn-origin
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj /CN=cdn.test \
  -addext subjectAltName=DNS:cdn.test,DNS:door.test,DNS:gw.door.test -keyout /rig/cdn/cdn.key -out /rig/cdn/cdn.crt 2>/dev/null
cat >/rig/cdn/Caddyfile <<'EOF'
{
	admin off
	auto_https disable_redirects
}
(stand-in) {
	tls /cdn/cdn.crt /cdn/cdn.key
	log {
		output stdout
		format json
	}
}
cdn.test {
	import stand-in
	reverse_proxy 127.0.0.1:8082
}
door.test, gw.door.test {
	import stand-in
	reverse_proxy 127.0.0.1:8083
}
EOF
# The relay's CDN inbound (its xray.json.tmpl's devices-cdn) on 8082, and on
# 8083 the plain XHTTP inbound its door passes the CDN path on to.
jq -n --arg id "${id}" --arg path "/${path}" '
  {inbounds: [
    {listen: "127.0.0.1", port: 8082, protocol: "vless", settings: {clients: [{id: $id}], decryption: "none"},
     streamSettings: {network: "xhttp", xhttpSettings: {path: $path, mode: "packet-up",
       xPaddingBytes: "64-256", xPaddingObfsMode: true, xPaddingMethod: "tokenish",
       xPaddingPlacement: "cookie", xPaddingKey: "csrftoken", sessionIDPlacement: "cookie", sessionIDKey: "sessionid",
       seqPlacement: "cookie", seqKey: "seq", uplinkDataKey: "X-Part", noSSEHeader: true}}},
    {listen: "127.0.0.1", port: 8083, protocol: "vless", settings: {clients: [{id: $id}], decryption: "none"},
     streamSettings: {network: "xhttp", xhttpSettings: {path: $path, mode: "auto"}}}],
   outbounds: [{protocol: "freedom"}]}' >/rig/cdn-origin/config.json
chmod -R a+rX /rig/cdn /rig/cdn-origin
sudo docker run -d --name canary-rig-cdn --network "${network}" \
  --network-alias cdn.test --network-alias door.test --network-alias gw.door.test \
  --sysctl net.ipv4.ip_unprivileged_port_start=0 -v /rig/cdn:/cdn:ro "${caddy}" \
  caddy run --config /cdn/Caddyfile --adapter caddyfile >/dev/null
sudo docker run -d --name canary-rig-cdn-origin --network container:canary-rig-cdn \
  -v /rig/cdn-origin:/etc/xray:ro "${xray}" >/dev/null

sed "2s|\$| cdn=cdn.test door=door.test,gw.door.test/${path} cdnpath=${path}|" /rig/targets | sudo morzer secret set targets >/dev/null ||
  die "could not add cdn=, door= and cdnpath= to rig@s2"
canary=$(service_container canary)
sudo docker stop "${canary}" >/dev/null
sudo docker run -d --name canary-rig-cdn-canary --network "${network}" --network-alias canary --volumes-from "${canary}" \
  --user 65532:65532 --read-only --tmpfs /run/xray:uid=65532,gid=65532,mode=0700 \
  -e SSL_CERT_FILE=/cdn/cdn.crt -v /rig/cdn:/cdn:ro "${xray}" >/dev/null
for _ in $(seq 20); do
  ! sudo docker logs canary-rig-cdn-canary 2>&1 | grep -q ' started' || break
  sleep 0.5
done

got=$(facts)
jq -e '.targets["rig@s2"] | .paths.reality == true and .cdn == {"cdn.test": true, "door.test": true, "gw.door.test": true}' <<<"${got}" >/dev/null ||
  die "facts with the CDN stand-in up: ${got}"
# The disguise, as a CDN's log shows it: one path, the session in a cookie,
# the upload in X-Part headers.
log=$(sudo docker logs canary-rig-cdn 2>&1)
grep -qE "\"host\":\"cdn\\.test\",\"uri\":\"/${path}\",.*\"X-Part-0\"" <<<"${log}" ||
  die "no request to cdn.test on the bare CDN path carried an X-Part upload: $(grep -F '"host":"cdn.test"' <<<"${log}" | tail -n 1 | cut -c1-600)"
echo "${0##*/}: each CDN name gets through the stand-in: $(jq -c '.targets["rig@s2"].cdn' <<<"${got}")"

sudo docker stop canary-rig-cdn >/dev/null
got=$(facts)
jq -e '.targets["rig@s2"] | .paths.reality == true and .cdn == {"cdn.test": false, "door.test": false, "gw.door.test": false}' <<<"${got}" >/dev/null ||
  die "facts with the CDN stand-in stopped: ${got}"
echo "${0##*/}: with the stand-in stopped, no CDN name gets through and REALITY still does"
