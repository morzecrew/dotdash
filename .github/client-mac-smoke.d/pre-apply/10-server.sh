#!/usr/bin/env bash
# What a real Mac has and a hosted macOS runner does not: a dotdash server and
# a subscription to its links, as the Linux client's stand-in has them
# (.github/client-smoke.d/pre-apply/10-server.sh), natively on the runner's
# loopback, with no Docker. The stand-in is the darwin/arm64 payload of the
# xray image the bundle pins, fetched by digest from ghcr.io: REALITY on
# 127.0.0.1:9443, with keys made here, borrowing www.gstatic.com's handshake,
# and VLESS Encryption from a seed. Its traffic leaves bound to the runner's
# own interface, outside the client's TUN, which would loop it back, and
# resolves names by its own DNS, as the TUN's answers are fake; loopback, the
# subscription's address, leaves unbound. REALITY dials its target with
# neither, so the target is www.gstatic.com's address, looked up before the
# client runs, with a host route to it by the runner's gateway, which the
# TUN's routes don't cover. A Python server serves the
# subscription of its one link on 127.0.0.1:8088, and its Xray config to a
# request with Accept: application/json, as a dotdash server does. The client
# reaches both on loopback, which Xray dials outside its TUN's interface.
#
# The leak oracle's sink (40-tun.sh) logs what leaves by the runner's own
# interface for 198.51.100.10. The stand-in, a server on the client's own Mac,
# reaches it from 198.51.100.20, an alias on that interface, as a real
# server's traffic leaves from an address of its own: macOS sends a socket
# bound to an interface only from an address that interface holds.
#
# The kill switch lets out only group _dotdash, the TUN, loopback and the LAN:
# an anchor of this job's, evaluated before the kill switch's, lets the
# runner's user out, so the runner and the stand-in, which it runs as, keep
# their way out. The workflow's init gave smoke.sh's random secrets; this sets
# the subscription URL.
# shellcheck source=/dev/null
. "${SMOKE_LIB}"
set -euo pipefail

here=${0%/*}
work=${RUNNER_TEMP:?}/client-mac-rig
mkdir -p "${work}/payload" "${work}/server" "${work}/run" "${work}/secrets" "${work}/www"

# The index the bundle pins, its darwin/arm64 manifest, and that manifest's
# layers, each checked against its digest.
pin=$(sed -n 's/^  xray: .*@\(sha256:[0-9a-f]*\)$/\1/p' "${here}/../../../bundles/client/manifest.yaml")
[ -n "${pin}" ] || die "bundles/client/manifest.yaml pins no xray index"
registry=https://ghcr.io/v2/morzecrew/xray
token=$(curl -fsS "https://ghcr.io/token?scope=repository:morzecrew/xray:pull" | jq -r .token)
get() { # <digest> <accept> <file>
  curl -fsSL --retry 3 -H "Authorization: Bearer ${token}" -H "Accept: $2" -o "$3" "${registry}/$([ "$2" = blob ] && echo blobs || echo manifests)/$1"
  [ "sha256:$(shasum -a 256 "$3" | cut -d' ' -f1)" = "$1" ] || die "$3 is not $1"
}
get "${pin}" application/vnd.oci.image.index.v1+json "${work}/index.json"
manifest=$(jq -r '.manifests[] | select(.platform.os == "darwin" and .platform.architecture == "arm64") | .digest' "${work}/index.json")
[ -n "${manifest}" ] || die "the xray index ${pin} has no darwin/arm64 manifest"
get "${manifest}" application/vnd.oci.image.manifest.v1+json "${work}/manifest.json"
for layer in $(jq -r '.layers[].digest' "${work}/manifest.json"); do
  get "${layer}" blob "${work}/layer.tar.gz"
  tar -xzf "${work}/layer.tar.gz" -C "${work}/payload"
done
rm "${work}/layer.tar.gz"
bin=${work}/payload/usr/local/bin

keys=$("${bin}/xray" x25519)
private=$(sed -n 's/^PrivateKey: //p' <<<"${keys}")
public=$(sed -n 's/^Password (PublicKey): //p' <<<"${keys}")
[ -n "${private}" ] && [ -n "${public}" ] || die "xray x25519 printed no key pair"
id=$(uuidgen | tr '[:upper:]' '[:lower:]')
sid=$(openssl rand -hex 8)
openssl rand -hex 64 >"${work}/secrets/vless_seed"
enc=$("${bin}/xray-entrypoint" vless-encryption "${work}/secrets/vless_seed")
iface=$(route -n get default | awk '/interface:/ { print $2 }')
gw=$(route -n get default | awk '/gateway:/ { print $2 }')
[ -n "${iface}" ] && [ -n "${gw}" ] || die "the runner has no default route"
target=$(dig +short www.gstatic.com A | grep -m1 -E '^[0-9.]+$') || die "www.gstatic.com has no IPv4 address"
sudo route -q -n add -host "${target}" "${gw}"
sudo ifconfig "${iface}" inet 198.51.100.20 netmask 255.255.255.255 alias

jq -n --arg id "${id}" --arg key "${private}" --arg sid "${sid}" --arg seed "${work}/secrets/vless_seed" \
  --arg iface "${iface}" --arg target "${target}:443" '
  {log: {loglevel: "warning", access: ""},
   dns: {servers: ["1.1.1.1"]},
   inbounds: [{listen: "127.0.0.1", port: 9443, protocol: "vless",
     settings: {clients: [{id: $id, flow: "xtls-rprx-vision"}], decryption: {"$vlessDecryption": $seed}},
     streamSettings: {network: "raw", security: "reality", realitySettings:
       {target: $target, serverNames: ["www.gstatic.com"], privateKey: $key, shortIds: [$sid]}}}],
   outbounds: [
     {tag: "out", protocol: "freedom", settings: {domainStrategy: "UseIPv4"},
      streamSettings: {sockopt: {interface: $iface}}},
     {tag: "local", protocol: "freedom", settings: {finalRules: [{action: "allow", ip: ["127.0.0.0/8"]}]}},
     {tag: "sink", protocol: "freedom", sendThrough: "198.51.100.20", settings: {finalRules: [{action: "allow"}]},
      streamSettings: {sockopt: {interface: $iface}}}],
   routing: {rules: [{ip: ["127.0.0.0/8"], outboundTag: "local"}, {ip: ["198.51.100.10"], outboundTag: "sink"}]}}' >"${work}/server/config.json"

# The Linux stand-in's link and outbounds, client-config's output for a
# server on 9443 under www.gstatic.com, filled in for this one.
fill() { sed "s|{id}|${id}|g; s|{host}|127.0.0.1|g; s|{enc}|${enc}|g; s|{pbk}|${public}|g; s|{sid}|${sid}|g" \
  "${here}/../../client-smoke.d/pre-apply/server.txt"; }
fill | sed -n 1p | base64 >"${work}/www/sub"
fill | sed -n 2p | jq '{outbounds: .}' >"${work}/www/sub.json"
jq -e '.outbounds[0].tag == "dotdash-1-reality"' "${work}/www/sub.json" >/dev/null ||
  die "server.txt holds no REALITY link and outbounds"
cat >"${work}/sub.py" <<'EOF'
import http.server, os, sys
class Sub(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if "application/json" in self.headers.get("Accept", ""):
            self.path += ".json"
        super().do_GET()
os.chdir(sys.argv[1])
http.server.ThreadingHTTPServer(("127.0.0.1", 8088), Sub).serve_forever()
EOF

# pf with Apple's main ruleset, which evaluates com.apple/*, and this job's
# anchor in it, ahead of the kill switch's.
sudo pfctl -s rules 2>/dev/null | grep -qF 'anchor "com.apple/*"' || sudo pfctl -q -f /etc/pf.conf
printf '%s\n' \
  "pass out quick proto tcp all user { $(id -un) _mdnsresponder } flags any" \
  "pass out quick proto udp all user { $(id -un) _mdnsresponder }" |
  sudo pfctl -q -a com.apple/000-ci -f -

nohup env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin XRAY_SOURCE_DIR="${work}/server" XRAY_RUNTIME_DIR="${work}/run" \
  "${bin}/xray-entrypoint" run >"${work}/server.log" 2>&1 &
nohup python3 -I "${work}/sub.py" "${work}/www" >"${work}/sub.log" 2>&1 &
for _ in $(seq 20); do
  nc -z 127.0.0.1 9443 2>/dev/null && nc -z 127.0.0.1 8088 2>/dev/null && break
  sleep 0.5
done
nc -z 127.0.0.1 9443 || { cat "${work}/server.log" >&2; die "the stand-in server is not on 9443"; }
nc -z 127.0.0.1 8088 || { cat "${work}/sub.log" >&2; die "the subscription server is not on 8088"; }

printf 'http://127.0.0.1:8088/sub' | sudo morzer secret set subscription_url >/dev/null
