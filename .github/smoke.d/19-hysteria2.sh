#!/usr/bin/env bash
# Hysteria2, the opt-in QUIC transport. CI installs the xdns profile, so this
# switches to xdns,hysteria2 at runtime and back:
#
# 1. xdns,hysteria2: client-config adds a Hysteria2 link and outbound per
#    server, named by the site's own name, and prints the other links as
#    before; the gate publishes 443/udp; a client from the link, trusting the
#    site's certificate (Caddy's own CA here, cert_issuer=internal) and
#    logging in with the device's password, derived from its id under
#    hysteria2_key, gets through, and so do 10-clients.sh's; one with another
#    login does not, nor one logging in with the device's id, nor one sending
#    a made-up name under the site's parent as SNI, which the inbound refuses
#    (rejectUnknownSni); the masquerade's way to the site works, the domain
#    naming Caddy on Xray's network; with the upstream stopped nothing gets
#    through; hysteria2_port=53 is refused.
# 2. hysteria2_up: the inbound turns to Brutal at that rate, and a client
#    asking for it still gets through; 0 again is BBR.
# 3. hysteria2_cert=own: the link, the outbound and the facts carry the pin
#    of the certificate derived from hysteria2_seed and the domain, as the
#    image's hysteria2-pin gives it; a client pinning it gets through, and one
#    trusting the site's CA does not, nor one sending no SNI. With servers
#    naming another, its link pins that one's own certificate: a stand-in
#    serving Hysteria2 from the same secrets under its name, as that server
#    would, lets a client of the link in. site again gives the link back.
# 4. xdns again: the port is shut, client-config prints exactly what it did
#    before, and the first clients get through.
#
# No link is printed: a failure names the step, not the credentials.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

target=http://11.99.0.10:8000/
xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
param() { sed -n "s/.*[?&]$2=\([^&#]*\).*/\1/p" <<<"$1"; }
auth() { local rest=${1#hysteria2://}; echo "${rest%%@*}"; }
port() { local rest=${1#*@}; rest=${rest%%/*}; echo "${rest##*:}"; }
# Captured, then read: a reader that stops early would kill the task's output.
links() { local out; out=$(sudo morzer task run client-config --output); grep -E '^(vless|hysteria2)://' <<<"${out}"; }
hy2_link() { local all; all=$(links); grep -m1 '^hysteria2://' <<<"${all}"; }
full_config() {
  local out; out=$(sudo morzer task run client-config --output)
  awk '/^Xray client config/{on=1} on && /^\{$/{p=1} p{print} p && /^\}$/{exit}' <<<"${out}"
}
published() { # <host port> <tcp|udp>: whether the gate publishes it
  sudo docker port "$(service_container gate)" | grep -qE "^[0-9]+/$2 -> .*:$1\$"
}
set_config() { sudo morzer config set "$@" >/dev/null || die "config set $* failed"; }
# The site's CA: Caddy's own, under cert_issuer=internal, from its data.
ca_dir=/rig/clients/hy2-ca
sudo mkdir -p "${ca_dir}"

client() { # <name> <socks port> <link> [auth] [brutal Mbit/s] [SNI]: a Hysteria2 client from the link, started
  # With an SNI, it sends that one, still taking a certificate for the link's.
  local dir=/rig/clients/$1 link=$3
  mkdir -p "${dir}"
  jq -n --argjson socks "$2" --argjson port "$(port "${link}")" --arg auth "${4:-$(auth "${link}")}" \
    --arg sni "$(param "${link}" sni)" --arg brutal "${5:-}" --arg send "${6:-}" '
    {log: {loglevel: (if $send == "" then "warning" else "info" end)},
     inbounds: [{listen: "127.0.0.1", port: $socks, protocol: "socks"}],
     outbounds: [{protocol: "hysteria", settings: {version: 2, address: "127.0.0.1", port: $port},
       streamSettings: {network: "hysteria", security: "tls",
         tlsSettings: ({serverName: (if $send == "" then $sni else $send end), alpn: ["h3"],
           certificates: [{usage: "verify", certificateFile: "/ca/root.crt"}]}
           + (if $send == "" then {} else {verifyPeerCertByName: $sni} end)),
         hysteriaSettings: {version: 2, auth: $auth},
         finalmask: {quicParams: (if $brutal == "" then {congestion: "bbr"}
           else {congestion: "brutal", brutalUp: "\($brutal) mbps", brutalDown: "\($brutal) mbps"} end)}}}]}' \
    >"${dir}/client.json"
  chmod -R a+rX "${dir}"
  sudo docker rm -f "dotdash-rig-$1" >/dev/null 2>&1 || true
  sudo docker run -d --name "dotdash-rig-$1" --network host -v "${dir}:/etc/xray:ro" -v "${ca_dir}:/ca:ro" "${xray}" >/dev/null
}
gets_through() { # <socks port>
  [ "$(curl -fsS --max-time 15 --retry 5 --retry-delay 2 --retry-all-errors \
    --socks5-hostname "127.0.0.1:$1" "${target}" 2>/dev/null)" = ok ]
}
locked_out() { # <socks port>
  sleep 2
  ! curl -fsS -o /dev/null --max-time 10 --socks5-hostname "127.0.0.1:$1" "${target}" 2>/dev/null
}
cleanup() { for c in hy2 hy2-auth hy2-brutal hy2-sni; do sudo docker rm -f "dotdash-rig-$c" >/dev/null 2>&1 || true; done; }
trap cleanup EXIT

before=$(links)
! grep -q '^hysteria2://' <<<"${before}" || die "client-config prints a Hysteria2 link under the xdns profile"
! published 443 udp || die "443/udp is published under the xdns profile"

# 1. Beside the DNS tunnel.
set_config installation.profile=xdns,hysteria2
after=$(links)
grep -vxFf <(printf '%s\n' "${after}") <(printf '%s\n' "${before}") >/dev/null \
  && die "a link printed before changed once Hysteria2 was added"
hl=$(hy2_link) || die "client-config printed no Hysteria2 link"
[ "$(port "${hl}")" = 443 ] || die "the Hysteria2 link is not on 443"
# The first device's: its links come first, its VLESS id in each.
id=$(grep -m1 '^vless://' <<<"${after}") && id=${id#vless://} && id=${id%%@*}
pw=$(printf '%s:hysteria2:%s' "$(sudo cat /run/dotdash/secrets/hysteria2_key)" "${id,,}" | sha256sum | cut -c1-32)
[ "$(auth "${hl}")" = "${pw}" ] || die "the Hysteria2 link's login is not the device's password under hysteria2_key"
[ -n "$(param "${hl}" sni)" ] || die "the Hysteria2 link names no sni"
full_config | jq -e --arg auth "$(auth "${hl}")" '
  [.outbounds[] | select(.tag | endswith("-hy2"))] as $h
  | ($h | length) == 1 and $h[0].protocol == "hysteria" and $h[0].settings.port == 443
    and $h[0].streamSettings.hysteriaSettings.auth == $auth
    and $h[0].streamSettings.finalmask.quicParams == {keepAlivePeriod: 10}' >/dev/null \
  || die "client-config's Xray config has no Hysteria2 outbound matching the link, with keepalives"
published 443 udp || die "443/udp is not published under xdns,hysteria2"
sudo morzer task run facts --output | jq -e '.hysteria2_port == 443' >/dev/null \
  || die "the facts carry no hysteria2_port under xdns,hysteria2"
published 53 udp || die "the DNS tunnel is not published under xdns,hysteria2"
data=$(sudo docker volume inspect -f '{{.Mountpoint}}' dotdash_caddy_data)
sudo cp "${data}/caddy/pki/authorities/local/root.crt" "${ca_dir}/root.crt"
sudo chmod -R a+rX "${ca_dir}"
client hy2 11096 "${hl}"
gets_through 11096 || die "no answer through Hysteria2 on 443/udp: $(sudo docker logs --tail 5 dotdash-rig-hy2 2>&1)"
for p in 11080 11081 11082; do
  gets_through "${p}" || die "the client on ${p} no longer gets through under xdns,hysteria2"
done
echo "19-hysteria2.sh: xdns,hysteria2 adds a Hysteria2 link and outbound that work beside the others"

if out=$(sudo morzer config set hysteria2_port=53 2>&1); then
  die "hysteria2_port=53 was accepted beside the DNS tunnel"
fi
grep -qF 'hysteria2_port must not be 53' <<<"${out}" || die "hysteria2_port=53 failed, but not saying why: ${out}"
gets_through 11096 || die "the deployment stopped serving after hysteria2_port=53 was refused"
echo "19-hysteria2.sh: hysteria2_port=53 is refused beside the DNS tunnel"

client hy2-auth 11097 "${hl}" "$(cat /proc/sys/kernel/random/uuid)"
locked_out 11097 || die "a client with another login gets through Hysteria2"
client hy2-auth 11097 "${hl}" "${id}"
locked_out 11097 || die "a client logging in with the device's id gets through Hysteria2"
echo "19-hysteria2.sh: another login gets nothing, nor the device's id"

# Exact SNI: a made-up name under the site's parent, with the device's own
# login, is refused before any certificate. No SNI at all isn't tried:
# Caddy's own CA leaves the certificate's common name empty, which Xray takes
# as matching a hello without one; Let's Encrypt's carries one.
sni=$(param "${hl}" sni)
client hy2-sni 11099 "${hl}" "" "" "$(random | cut -c1-10).${sni#*.}"
locked_out 11099 || die "a client sending a made-up name under the site's parent got through Hysteria2"
[[ $(sudo docker logs dotdash-rig-hy2-sni 2>&1) == *'tls: unrecognized name'* ]] ||
  die "Hysteria2 did not refuse a made-up name with unrecognized_name: $(sudo docker logs --tail 3 dotdash-rig-hy2-sni 2>&1)"
# The masquerade, what Hysteria2 serves whoever brings no login, asks for the
# site by the domain, which names Caddy on Xray's network, as Xray asks.
caddy_image=$(sudo docker inspect -f '{{.Config.Image}}' "$(service_container caddy)")
code=$(sudo docker run --rm --network "container:$(service_container xray)" --entrypoint curl "${caddy_image}" \
  -sk -o /dev/null -w '%{http_code}' --max-time 10 "https://${sni}/" || true)
[ "${code}" = 200 ] || die "from Xray's network, the site under its domain answered ${code}, not 200: the masquerade can't reach it"
echo "19-hysteria2.sh: a made-up name under the parent is refused, and the masquerade reaches the site by the domain"

sudo docker stop dotdash-rig-upstream >/dev/null
if ! locked_out 11096; then
  sudo docker start dotdash-rig-upstream >/dev/null
  die "Hysteria2 reached the target with the upstream stopped"
fi
sudo docker start dotdash-rig-upstream >/dev/null
gets_through 11096 || die "Hysteria2 did not recover with the upstream"
echo "19-hysteria2.sh: with the upstream stopped, Hysteria2 gets nothing"

# 2. Brutal toward a device that asks for it, then BBR again.
set_config hysteria2_up=50
config=/etc/dotdash/application.yaml
sudo jq -e '[.inbounds[] | select(.tag == "hysteria2")][0].streamSettings.finalmask.quicParams
  == {disableStatelessReset: true, maxIdleTimeout: 15, congestion: "brutal", brutalUp: "50 mbps"}' "${config}" >/dev/null \
  || die "hysteria2_up=50 did not put the inbound on Brutal at 50 Mbit/s"
client hy2-brutal 11098 "${hl}" "" 20
gets_through 11098 || die "no answer through Hysteria2 on Brutal"
sudo morzer config unset hysteria2_up >/dev/null || die "could not unset hysteria2_up"
sudo jq -e '[.inbounds[] | select(.tag == "hysteria2")][0].streamSettings.finalmask.quicParams
  == {disableStatelessReset: true, maxIdleTimeout: 15, congestion: "bbr"}' \
  "${config}" >/dev/null || die "hysteria2_up unset did not put the inbound back on BBR"
echo "19-hysteria2.sh: hysteria2_up turns Brutal on toward a device that asks, and 0 is BBR"

# 3. Hysteria2's own certificate, pinned.
trap 'sudo morzer config unset hysteria2_cert >/dev/null 2>&1 || true; sudo morzer config unset servers >/dev/null 2>&1 || true; cleanup; sudo docker rm -f dotdash-rig-hy2-pin dotdash-rig-hy2-nosni dotdash-rig-hy2-sib dotdash-rig-sibling >/dev/null 2>&1 || true' EXIT
pinned_client() { # <name> <socks port> <link> [SNI]: a Hysteria2 client from the link, pinning its pinSHA256 alone; with an SNI, sending that, empty for none
  local dir=/rig/clients/$1 link=$3
  mkdir -p "${dir}"
  jq -n --argjson socks "$2" --argjson port "$(port "${link}")" --arg auth "$(auth "${link}")" \
    --arg sni "${4-$(param "${link}" sni)}" --arg pin "$(param "${link}" pinSHA256)" '
    {log: {loglevel: "info"},
     inbounds: [{listen: "127.0.0.1", port: $socks, protocol: "socks"}],
     outbounds: [{protocol: "hysteria", settings: {version: 2, address: "127.0.0.1", port: $port},
       streamSettings: {network: "hysteria", security: "tls",
         tlsSettings: {serverName: $sni, alpn: ["h3"], pinnedPeerCertSha256: $pin},
         hysteriaSettings: {version: 2, auth: $auth}}}]}' >"${dir}/client.json"
  chmod -R a+rX "${dir}"
  sudo docker rm -f "dotdash-rig-$1" >/dev/null 2>&1 || true
  sudo docker run -d --name "dotdash-rig-$1" --network host -v "${dir}:/etc/xray:ro" "${xray}" >/dev/null
}
seed=/run/dotdash/secrets/hysteria2_seed
pin_of() { sudo docker run --rm -v "${seed}:${seed}:ro" "${xray}" hysteria2-pin "${seed}" "$1"; }
set_config hysteria2_cert=own
pin=$(pin_of "$(param "${hl}" sni)") || die "the image's hysteria2-pin failed"
own=$(hy2_link) || die "client-config printed no Hysteria2 link under hysteria2_cert=own"
[ "$(param "${own}" pinSHA256)" = "${pin}" ] || die "the Hysteria2 link does not pin the certificate derived from hysteria2_seed"
[ "${own%%&pinSHA256=*}" = "${hl%%#*}" ] || die "the Hysteria2 link changed beyond its pin under hysteria2_cert=own"
full_config | jq -e --arg pin "${pin}" '[.outbounds[] | select(.tag | endswith("-hy2"))][0].streamSettings.tlsSettings.pinnedPeerCertSha256 == $pin' >/dev/null ||
  die "client-config's Hysteria2 outbound does not pin the certificate derived from hysteria2_seed"
sudo morzer task run facts --output | jq -e --arg pin "${pin}" '.hysteria2_pin == $pin' >/dev/null ||
  die "the facts carry no hysteria2_pin under hysteria2_cert=own"
pinned_client hy2-pin 11103 "${own}"
gets_through 11103 || die "no answer through Hysteria2 pinned to its own certificate: $(sudo docker logs --tail 5 dotdash-rig-hy2-pin 2>&1)"
locked_out 11096 || die "a client trusting the site's CA still gets through Hysteria2 under hysteria2_cert=own"
# A hello with no SNI is refused: the certificate's common name is the domain.
pinned_client hy2-nosni 11104 "${own}" ""
locked_out 11104 || die "a client sending no SNI got through Hysteria2 under hysteria2_cert=own"
[[ $(sudo docker logs dotdash-rig-hy2-nosni 2>&1) == *'tls: unrecognized name'* ]] ||
  die "Hysteria2 under hysteria2_cert=own did not refuse a hello with no SNI with unrecognized_name: $(sudo docker logs --tail 3 dotdash-rig-hy2-nosni 2>&1)"
echo "19-hysteria2.sh: hysteria2_cert=own serves the certificate derived from hysteria2_seed, which the link pins"

# Another server of the group, s2.test: its link pins its own certificate,
# which a stand-in serves from this server's secrets under its name, as that
# server, holding the same ones, would; it reaches the target on the rig's
# network, as the server's exit does.
set_config servers=self,s2.test
sib=$(links | grep -m1 '^hysteria2://[^@]*@s2\.test:443/') || die "client-config printed no Hysteria2 link to s2.test"
[ "$(auth "${sib}")" = "${pw}" ] || die "the Hysteria2 link to s2.test does not log in with the device's password"
[ "$(param "${sib}" pinSHA256)" = "$(pin_of s2.test)" ] || die "the Hysteria2 link to s2.test does not pin its own certificate"
[ "$(param "${sib}" pinSHA256)" != "${pin}" ] || die "the Hysteria2 link to s2.test pins this server's certificate"
mkdir -p /rig/sibling
jq -n --arg seed "${seed}" '
  {inbounds: [{listen: "0.0.0.0", port: 8448, protocol: "hysteria",
     settings: {version: 2, users: {"$hysteriaUsers": {clients: "/run/dotdash/secrets/vless_clients", key: "/run/dotdash/secrets/hysteria2_key"}}},
     streamSettings: {network: "hysteria", security: "tls",
       tlsSettings: {alpn: ["h3"], rejectUnknownSni: true, certificates: [{"$selfSigned": {seed: $seed, name: "s2.test"}}]},
       hysteriaSettings: {version: 2}}}],
   outbounds: [{protocol: "freedom"}]}' >/rig/sibling/config.json
chmod -R a+rX /rig/sibling
sudo docker run -d --name dotdash-rig-sibling --network dotdash-rig -p 127.0.0.1:11443:8448/udp -v /rig/sibling:/etc/xray:ro \
  -v /run/dotdash/secrets/vless_clients:/run/dotdash/secrets/vless_clients:ro -v /run/dotdash/secrets/hysteria2_key:/run/dotdash/secrets/hysteria2_key:ro \
  -v "${seed}:${seed}:ro" "${xray}" >/dev/null
pinned_client hy2-sib 11105 "${sib/@s2.test:443\//@s2.test:11443/}"
gets_through 11105 || die "a client of the link to s2.test did not get through a stand-in serving its certificate: $(sudo docker logs --tail 5 dotdash-rig-hy2-sib 2>&1) $(sudo docker logs --tail 5 dotdash-rig-sibling 2>&1)"
sudo docker rm -f dotdash-rig-sibling dotdash-rig-hy2-sib >/dev/null 2>&1 || true
sudo morzer config unset servers >/dev/null || die "could not unset servers"
echo "19-hysteria2.sh: with servers naming another, its link pins that one's own certificate and logs in there"

sudo morzer config unset hysteria2_cert >/dev/null || die "could not unset hysteria2_cert"
[ "$(hy2_link)" = "${hl}" ] || die "back on the site's certificate, the Hysteria2 link is not what it was"
gets_through 11096 || die "back on the site's certificate, a client trusting its CA does not get through"
sudo docker rm -f dotdash-rig-hy2-pin dotdash-rig-hy2-nosni >/dev/null 2>&1 || true
echo "19-hysteria2.sh: site again serves the site's certificate"

# 4. Back.
set_config installation.profile=xdns
! published 443 udp || die "443/udp is still published after going back to xdns"
sudo morzer task run facts --output | jq -e 'has("hysteria2_port") | not' >/dev/null \
  || die "the facts still carry hysteria2_port after going back to xdns"
published 53 udp || die "the DNS tunnel is not published after going back to xdns"
[ "$(links)" = "${before}" ] || die "client-config prints other links after going back to xdns"
locked_out 11096 || die "Hysteria2 still gets through after going back to xdns"
for p in 11080 11081 11082; do
  gets_through "${p}" || die "the client on ${p} does not get through after going back to xdns"
done
echo "19-hysteria2.sh: back to xdns, the port is shut and the first links work as before"
