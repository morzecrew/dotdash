#!/usr/bin/env bash
# What a real canary machine has and this rig does not: a dotdash server to get
# out through. A stand-in Xray serves REALITY on the rig's port 443, XHTTP
# with REALITY on 8443 (30-xhttp-reality.sh), mKCP on 8447/udp and Hysteria2
# on 443/udp (under a self-signed certificate the canary pins, and a password
# of its own, not the id, as a dotdash server's), with keys made here,
# borrowing www.gstatic.com's handshake, and lets the probe straight out, to
# its own loopback too, where lib/sites.sh's stand-in sites listen, which
# Xray's freedom refuses unless a firewall rule allows it; the canary reaches the
# server on the rig's docker0 address, a private one, where Xray takes VLESS
# over mKCP without VLESS Encryption. The canary checks it as two targets,
# kept in /rig/targets for the later hooks: rig@s1 on REALITY, mKCP and
# Hysteria2, rig@s2 on REALITY alone, a second target's ports. It needs the
# internet, which a GitHub-hosted runner has.
#
# smoke-update installs the published release first, which is the one before
# targets until this one is published: it gets the server by its dotdash_*
# values, as that release took them, and the targets secret beside them,
# kept for the release it updates to.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
[ -n "${xray}" ] || die "the bundle's pinned xray image is not in the rig"
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')

keys=$(sudo docker run --rm "${xray}" x25519)
private=$(sed -n 's/^PrivateKey: //p' <<<"${keys}")
public=$(sed -n 's/^Password (PublicKey): //p' <<<"${keys}")
[ -n "${private}" ] && [ -n "${public}" ] || die "xray x25519 printed no key pair: ${keys}"
id=$(cat /proc/sys/kernel/random/uuid)
sid=$(openssl rand -hex 8)
path=$(random)
printf %s "${path}" >/rig/xhttp-path
seed=$(openssl rand -hex 16)
hy2_auth=$(openssl rand -hex 16)

mkdir -p /rig/server /rig/server-tls
# Beside the config, not in it: the image reads every file in /etc/xray as JSON.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj /CN=www.gstatic.com \
  -addext subjectAltName=DNS:www.gstatic.com -keyout /rig/server-tls/hy2.key -out /rig/server-tls/hy2.crt 2>/dev/null
openssl x509 -in /rig/server-tls/hy2.crt -noout -fingerprint -sha256 | sed 's/^.*=//' >/rig/hy2-pin
jq -n --arg id "${id}" --arg key "${private}" --arg sid "${sid}" --arg path "/${path}" --arg seed "${seed}" --arg auth "${hy2_auth}" '
  {target: "www.gstatic.com:443", serverNames: ["www.gstatic.com"], privateKey: $key, shortIds: [$sid]} as $reality
  | {inbounds: [
      {listen: "0.0.0.0", port: 443, protocol: "vless",
       settings: {clients: [{id: $id, flow: "xtls-rprx-vision"}], decryption: "none"},
       streamSettings: {network: "raw", security: "reality", realitySettings: $reality}},
      {listen: "0.0.0.0", port: 8443, protocol: "vless",
       settings: {clients: [{id: $id}], decryption: "none"},
       streamSettings: {network: "xhttp", security: "reality", realitySettings: $reality,
         xhttpSettings: {path: $path, mode: "auto"}}},
      {listen: "0.0.0.0", port: 8447, protocol: "vless",
       settings: {clients: [{id: $id}], decryption: "none"},
       streamSettings: {network: "kcp", finalmask: {udp: [
         {type: "mkcp-legacy", settings: {value: $seed}}, {type: "mkcp-legacy", settings: {header: "dtls"}}]}}},
      {listen: "0.0.0.0", port: 8448, protocol: "hysteria",
       settings: {version: 2, users: [{auth: $auth}]},
       streamSettings: {network: "hysteria", security: "tls",
         tlsSettings: {alpn: ["h3"], certificates: [{certificateFile: "/tls/hy2.crt", keyFile: "/tls/hy2.key"}]},
         hysteriaSettings: {version: 2}}}],
    outbounds: [{protocol: "freedom",
      settings: {firewall: [{action: "allow", ip: ["127.0.0.0/8"]}]}}]}' \
  >/rig/server/config.json
chmod -R a+rX /rig/server /rig/server-tls
sudo docker run -d --name canary-rig-server -p 443:443 -p 8443:8443 -p 8447:8447/udp -p 443:8448/udp --sysctl net.ipv4.ip_unprivileged_port_start=0 \
  -v /rig/server:/etc/xray:ro -v /rig/server-tls:/tls:ro "${xray}" >/dev/null

head="www.gstatic.com ${host} 443 ${public} ${sid} none ${id}"
printf 'canary/1 rig@s1 %s kcp=8447,dtls,none,%s hy2=443,%s,%s\ncanary/1 rig@s2 %s\n' \
  "${head}" "${seed}" "${hy2_auth}" "$(cat /rig/hy2-pin)" "${head}" >/rig/targets
chmod 0600 /rig/targets
if sudo morzer config get dotdash_server >/dev/null 2>&1; then
  sudo morzer config set "dotdash_address=${host}" "dotdash_public_key=${public}" >/dev/null
  printf %s "${id}" | sudo morzer secret set dotdash_id >/dev/null
  printf none | sudo morzer secret set dotdash_encryption >/dev/null
  printf %s "${sid}" | sudo morzer secret set dotdash_short_id >/dev/null
  printf %s "${path}" | sudo morzer secret set dotdash_xhttp_path >/dev/null
fi
sudo morzer secret set targets </rig/targets >/dev/null
# smoke-update's pre-update backup would capture nothing: no volume, and no
# identity without a recovery key, which the rig's init skips. A real canary
# has a recovery key (canary-config prints it).
sudo morzer config set backup.before_update=false
