#!/usr/bin/env bash
# The hysteria2 profile, beside own-site: the relay serves Hysteria2 on
# hysteria2_port (443/udp) under its own site's certificate, and carries it on
# to dotdash like REALITY. With the relay's domain and Caddy's own CA
# (cert_issuer=internal), as 25-own-site.sh has them:
#
# - hysteria2 without own-site is refused: it has no certificate to serve;
# - under own-site,hysteria2, relay-entry ends the line with hy2=443,<key>,
#   the relay's hysteria2_key, says how a canary checks it, and the facts
#   carry the port and key;
# - a listed device logging in with its password, derived from its id under
#   that key, trusting the site's CA, gets out through the relay and the
#   stand-in server; one with another login does not, nor one logging in with
#   its id, nor one sending a made-up name under the relay's parent as SNI,
#   which the inbound refuses (rejectUnknownSni); the masquerade's way to the
#   site works, the domain naming Caddy on Xray's network;
# - dropping the profile shuts the port, and the line loses the field;
# - under hysteria2_cert=own, the line's hy2= and the facts carry the pin of
#   the certificate derived from the relay's hysteria2_seed and its domain,
#   as the image's hysteria2-pin gives it; a device pinning it gets through
#   and one trusting the site's CA does not, and entry-check checks it
#   pinned; site again drops the pin.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

domain=relay.test
xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
set_config() { sudo morzer config set "$@" >/dev/null || die "config set $* failed"; }
restore() {
  sudo morzer config unset installation.profile >/dev/null 2>&1 || true
  sudo docker rm -f relay-rig-hy2 relay-rig-hy2-wrong relay-rig-hy2-sni >/dev/null 2>&1 || true
}
trap restore EXIT

# Captured, then read: a reader that stops early would kill the task's output.
entry() { local out; out=$(sudo morzer task run relay-entry --output -- 127.0.0.1); grep -m1 '^relay/1 ' <<<"${out}" || true; }
ca_dir=/rig/relay/hy2-ca
device() { # <name> <port> <login> [SNI]: a Hysteria2 client of the relay, HTTP proxy on 127.0.0.1:<port>
  # With an SNI, it sends that one, still taking a certificate for the domain.
  mkdir -p "/rig/relay/$1"
  jq -n --arg auth "$3" --arg sni "${domain}" --argjson port "$2" --arg send "${4:-}" '
    {log: {loglevel: (if $send == "" then "warning" else "info" end)},
     inbounds: [{listen: "127.0.0.1", port: $port, protocol: "http"}],
     outbounds: [{protocol: "hysteria", settings: {version: 2, address: "127.0.0.1", port: 443},
       streamSettings: {network: "hysteria", security: "tls",
         tlsSettings: ({serverName: (if $send == "" then $sni else $send end), alpn: ["h3"],
           certificates: [{usage: "verify", certificateFile: "/ca/root.crt"}]}
           + (if $send == "" then {} else {verifyPeerCertByName: $sni} end)),
         hysteriaSettings: {version: 2, auth: $auth},
         finalmask: {quicParams: {keepAlivePeriod: 10}}}}]}' >"/rig/relay/$1/config.json"
  chmod -R a+rX "/rig/relay/$1"
  sudo docker rm -f "relay-rig-$1" >/dev/null 2>&1 || true
  sudo docker run -d --name "relay-rig-$1" --network host -v "/rig/relay/$1:/etc/xray:ro" -v "${ca_dir}:/ca:ro" "${xray}" >/dev/null
}
status() { # <port> [retries]: probe_url's status through that device, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 15 --retry "${2:-10}" --retry-delay 3 --retry-all-errors \
    --proxy "http://127.0.0.1:$1" https://www.gstatic.com/generate_204 || true
}

set_config "installation.domains=${domain}"
set_config cert_issuer=internal
! sudo morzer config set installation.profile=hysteria2 >/dev/null 2>&1 ||
  die "the hysteria2 profile was taken without own-site, whose certificate it serves"
[[ $(entry) != *hy2=* ]] || die "relay-entry prints a hy2= field without the hysteria2 profile"
set_config installation.profile=own-site,hysteria2

key=$(sudo cat /run/dotdash-relay/secrets/hysteria2_key)
[[ $(entry) =~ \ hy2=443,${key}( |$) ]] || die "relay-entry printed no hy2=443,<its hysteria2_key> under own-site,hysteria2"
out=$(sudo morzer task run relay-entry --output -- 127.0.0.1)
grep -qxF 'sudo morzer config set installation.profile=hysteria2 dotdash_hysteria2_port=443' <<<"${out}" &&
  grep -qxF 'sudo morzer secret set dotdash_hysteria2_auth' <<<"${out}" ||
  die "relay-entry does not say how a canary checks the relay's Hysteria2"
facts=$(sudo morzer task run facts --output 2>/dev/null)
jq -e --arg key "${key}" '.hysteria2 == {port: 443, key: $key}' <<<"${facts}" >/dev/null || die "the facts do not carry the Hysteria2 port and key"
echo "${0##*/}: hysteria2 needs own-site; under both, relay-entry and the facts carry hy2=443 and the key"
id=$(cat /rig/relay/device)
pw=$(printf '%s:hysteria2:%s' "${key}" "${id,,}" | sha256sum | cut -c1-32)

# The site's CA: Caddy's own, under cert_issuer=internal, from its data.
data=$(sudo docker volume inspect -f '{{.Mountpoint}}' dotdash-relay_caddy_data)
sudo mkdir -p "${ca_dir}"
for _ in $(seq 30); do sudo test -f "${data}/caddy/pki/authorities/local/root.crt" && break; sleep 2; done
sudo cp "${data}/caddy/pki/authorities/local/root.crt" "${ca_dir}/root.crt" || die "Caddy made no CA of its own"
sudo chmod -R a+rX "${ca_dir}"

device hy2 18095 "${pw}"
code=$(status 18095)
[ "${code}" = 204 ] || die "a listed device got ${code} over Hysteria2 through the relay, not 204"
device hy2-wrong 18096 "$(cat /proc/sys/kernel/random/uuid)"
code=$(status 18096 0)
[ "${code}" != 204 ] || die "a device with another login got through the relay's Hysteria2"
device hy2-wrong 18096 "${id}"
code=$(status 18096 0)
[ "${code}" != 204 ] || die "a device logging in with its id got through the relay's Hysteria2"
echo "${0##*/}: a listed device gets out over Hysteria2 through the relay with its password; another login does not, nor its id"
# Exact SNI: a made-up name under the relay's parent, with a listed login, is
# refused before any certificate. No SNI at all isn't tried: Caddy's own CA
# leaves the certificate's common name empty, which Xray takes as matching a
# hello without one; Let's Encrypt's carries one.
device hy2-sni 18097 "${pw}" "$(random | cut -c1-10).${domain#*.}"
code=$(status 18097 2)
[ "${code}" != 204 ] || die "a device sending a made-up name under the relay's parent got through its Hysteria2"
[[ $(sudo docker logs relay-rig-hy2-sni 2>&1) == *'tls: unrecognized name'* ]] ||
  die "the relay's Hysteria2 did not refuse a made-up name with unrecognized_name: $(sudo docker logs --tail 3 relay-rig-hy2-sni 2>&1)"
# The masquerade asks for the site by the domain, which names Caddy on Xray's
# network, as Xray asks.
caddy=$(service_container caddy)
code=$(sudo docker run --rm --network "container:$(service_container xray)" --entrypoint curl \
  "$(sudo docker inspect -f '{{.Config.Image}}' "${caddy}")" -sk -o /dev/null -w '%{http_code}' --max-time 10 "https://${domain}/" || true)
[[ ${code} =~ ^[1-5][0-9][0-9]$ ]] || die "from Xray's network, the site under the relay's domain gave no answer: the masquerade can't reach it"
echo "${0##*/}: a made-up name under the parent is refused, and the masquerade reaches the site by the domain"

set_config installation.profile=own-site
[[ $(entry) != *hy2=* ]] || die "relay-entry still prints a hy2= field after dropping the profile"
code=$(status 18095 0)
[ "${code}" != 204 ] || die "Hysteria2 still gets through the relay after dropping the profile"
echo "${0##*/}: dropping the profile shuts Hysteria2 and its field"

# Hysteria2's own certificate, pinned.
trap 'restore; sudo morzer config unset hysteria2_cert >/dev/null 2>&1 || true; sudo docker rm -f relay-rig-hy2-pin >/dev/null 2>&1 || true' EXIT
pinned_device() { # <name> <port> <login> <pin>: a Hysteria2 client of the relay pinning that alone, HTTP proxy on 127.0.0.1:<port>
  mkdir -p "/rig/relay/$1"
  jq -n --arg auth "$3" --arg sni "${domain}" --argjson port "$2" --arg pin "$4" '
    {inbounds: [{listen: "127.0.0.1", port: $port, protocol: "http"}],
     outbounds: [{protocol: "hysteria", settings: {version: 2, address: "127.0.0.1", port: 443},
       streamSettings: {network: "hysteria", security: "tls",
         tlsSettings: {serverName: $sni, alpn: ["h3"], pinnedPeerCertSha256: $pin},
         hysteriaSettings: {version: 2, auth: $auth},
         finalmask: {quicParams: {keepAlivePeriod: 10}}}}]}' >"/rig/relay/$1/config.json"
  chmod -R a+rX "/rig/relay/$1"
  sudo docker rm -f "relay-rig-$1" >/dev/null 2>&1 || true
  sudo docker run -d --name "relay-rig-$1" --network host -v "/rig/relay/$1:/etc/xray:ro" "${xray}" >/dev/null
}
set_config installation.profile=own-site,hysteria2
set_config hysteria2_cert=own
seed=/run/dotdash-relay/secrets/hysteria2_seed
pin=$(sudo docker run --rm -v "${seed}:${seed}:ro" "${xray}" hysteria2-pin "${seed}" "${domain}") || die "the image's hysteria2-pin failed"
[[ $(entry) =~ \ hy2=443,${key},${pin}( |$) ]] || die "relay-entry does not end hy2= with the pin of the certificate derived from hysteria2_seed"
out=$(sudo morzer task run relay-entry --output -- 127.0.0.1)
grep -qxF "sudo morzer config set installation.profile=hysteria2 dotdash_hysteria2_port=443 dotdash_hysteria2_pin=${pin}" <<<"${out}" ||
  die "relay-entry does not say how a canary checks the relay's Hysteria2, pinned"
facts=$(sudo morzer task run facts --output 2>/dev/null)
jq -e --arg key "${key}" --arg pin "${pin}" '.hysteria2 == {port: 443, key: $key, pin: $pin}' <<<"${facts}" >/dev/null || die "the facts do not carry the Hysteria2 pin"
pinned_device hy2-pin 18098 "${pw}" "${pin}"
code=$(status 18098)
[ "${code}" = 204 ] || die "a listed device pinning the relay's own certificate got ${code} over Hysteria2, not 204"
code=$(status 18095 0)
[ "${code}" != 204 ] || die "a device trusting the site's CA still gets through the relay's Hysteria2 under hysteria2_cert=own"
for _ in $(seq 20); do
  out=$(sudo morzer task run entry-check --output 2>&1 || true)
  grep -Eq '^hy2@s1 +ok: .*its own certificate' <<<"${out}" && break
  sleep 3
done
grep -Eq '^hy2@s1 +ok: .*its own certificate' <<<"${out}" || die "entry-check does not get through Hysteria2 pinned to its own certificate: ${out}"
echo "${0##*/}: hysteria2_cert=own serves the certificate derived from hysteria2_seed, which the line pins and a pinning device gets through"

sudo morzer config unset hysteria2_cert >/dev/null || die "could not unset hysteria2_cert"
[[ $(entry) =~ \ hy2=443,${key}( |$) ]] || die "back on the site's certificate, relay-entry's hy2= still carries a pin, or is gone"
code=$(status 18095)
[ "${code}" = 204 ] || die "back on the site's certificate, a device trusting its CA got ${code}, not 204"
echo "${0##*/}: site again serves the site's certificate, and the line drops the pin"
