#!/usr/bin/env bash
# The key exchange each TLS leg to the server negotiates with a client that
# offers X25519MLKEM768 first, as the cryptography reference states it
# (pages/docs/reference/cryptography.md): X25519MLKEM768, hybrid, on
# - the XHTTP site on 443, as the rig's OpenSSL reaches it through REALITY's
#   fallback to Caddy;
# - the REALITY target as reached through the REALITY inbound: the
#   ServerHello an authenticated REALITY client gets, which REALITY builds
#   from the target's answer, captured in that client's own network
#   namespace, and counted once the client gets through;
# - Hysteria2's QUIC, with the hysteria2 profile on for the while (CI
#   installs xdns) and off again.
# A leg on any other group fails the stage, naming the leg and the group.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

want=X25519MLKEM768
sudo apk add --no-cache -q tcpdump >/dev/null || die "could not add tcpdump to the rig"
domain=$(sudo docker exec "$(service_container caddy)" printenv DOMAIN)
xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
dir=/rig/clients/key-exchange
# The capture outside the config's directory, where the image takes JSON only.
cap=/rig/key-exchange-capture
mkdir -p "${dir}" "${cap}"

capture= hy2=false
cleanup() {
  [ -z "${capture}" ] || sudo kill "${capture}" 2>/dev/null || true
  sudo docker rm -f dotdash-rig-key-exchange >/dev/null 2>&1 || true
  ! "${hy2}" || sudo morzer config set installation.profile=xdns >/dev/null 2>&1 || true
}
trap cleanup EXIT

group() { # <TLS group id, decimal>: its name
  case $1 in
  4588) echo X25519MLKEM768 ;; 4587) echo SecP256r1MLKEM768 ;; 4589) echo SecP384r1MLKEM1024 ;;
  29) echo X25519 ;; 23) echo secp256r1 ;; 24) echo secp384r1 ;; 25) echo secp521r1 ;;
  *) echo "group ${1}" ;;
  esac
}
offered() { # <s_client options...>: the group the ServerHello names to a hello offering X25519MLKEM768, then X25519
  local id= _
  for _ in 1 2 3 4 5; do
    id=$(timeout 20 openssl s_client -trace -groups X25519MLKEM768:X25519 -servername "${domain}" "$@" </dev/null 2>&1 |
      sed -n '/ServerHello/,$ s/^ *NamedGroup: .*(\([0-9]*\)) *$/\1/p' | sed -n 1p) || true
    [ -z "${id}" ] || break
    sleep 2
  done
  [ -z "${id}" ] || group "${id}"
}
captured() { # <pcap>: the group the first ServerHello in it names in its key_share
  local sh p end
  # Each packet's bytes as one hex string, from a ServerHello record on; the
  # first, with every stage reading to the end, so none dies of a closed pipe.
  sh=$(sudo tcpdump -r "$1" -nn -x 2>/dev/null |
    awk '/^\t0x/ { $1 = ""; gsub(/ /, ""); printf "%s", $0; next } { print "" } END { print "" }' |
    grep -oE '160303[0-9a-f]{4}02[0-9a-f]{6}0303[0-9a-f]+' | sed -n 1p) || true
  [ -n "${sh}" ] || return 0
  # Past the record and handshake headers, the version and the random (43
  # bytes), then the session id, the cipher suite and the compression method,
  # to the extensions, each a type, a length and its data.
  p=86
  p=$((p + 2 + 16#${sh:p:2} * 2 + 6))
  end=$((p + 4 + 16#${sh:p:4} * 2))
  p=$((p + 4))
  while [ $((p + 12)) -le "${#sh}" ] && [ "${p}" -lt "${end}" ]; do
    # key_share: the group comes first.
    if [ "${sh:p:4}" = 0033 ]; then
      group $((16#${sh:p+8:4}))
      return
    fi
    p=$((p + 8 + 16#${sh:p+4:4} * 2))
  done
}

bad=()
leg() { # <leg> <group found>: said at once, so a later step's failure can't hide it
  if [ "$2" = "${want}" ]; then
    echo "${0##*/}: ${1} negotiates ${want}"
  else
    echo "${0##*/}: ${1} negotiates ${2:-nothing}, not ${want}" >&2
    bad+=("${1}: ${2:-no handshake}")
  fi
}

leg "the XHTTP site on 443" "$(offered -connect 127.0.0.1:443)"

# 10-clients.sh's REALITY client, alone in a namespace whose every packet
# from port 443 is captured, so the ServerHello is REALITY's to it.
jq --arg host "${host}" '.outbounds[0].settings.address = $host' /rig/clients/reality/client.json >"${dir}/client.json"
chmod -R a+rX "${dir}"
sudo docker rm -f dotdash-rig-key-exchange >/dev/null 2>&1 || true
sudo docker run -d --name dotdash-rig-key-exchange -v "${dir}:/etc/xray:ro" "${xray}" >/dev/null
pid=$(sudo docker inspect -f '{{.State.Pid}}' dotdash-rig-key-exchange)
# shellcheck disable=SC2024 # the file is the hook's own, not root's
sudo nsenter -t "${pid}" -n tcpdump --immediate-mode -i any -nn -U -w "${cap}/reality.pcap" 'tcp src port 443' 2>"${cap}/tcpdump.err" &
capture=$!
for _ in $(seq 50); do grep -q 'listening on' "${cap}/tcpdump.err" && break; sleep 0.2; done
grep -q 'listening on' "${cap}/tcpdump.err" || die "the capture did not start"
got=$(sudo nsenter -t "${pid}" -n curl -fsS --max-time 30 --retry 5 --retry-delay 2 --retry-all-errors \
  --socks5-hostname 127.0.0.1:11080 http://11.99.0.10:8000/) || true
[ "${got}" = ok ] || die "the REALITY client does not get through: $(sudo docker logs --tail 5 dotdash-rig-key-exchange 2>&1)"
sudo kill "${capture}"
wait "${capture}" 2>/dev/null || true
capture=
leg "the REALITY target through the REALITY inbound" "$(captured "${cap}/reality.pcap")"

hy2=true
sudo morzer config set installation.profile=xdns,hysteria2 >/dev/null || die "could not add the hysteria2 profile"
leg "Hysteria2's QUIC" "$(offered -quic -alpn h3 -connect 127.0.0.1:443)"
sudo morzer config set installation.profile=xdns >/dev/null || die "could not drop the hysteria2 profile"
hy2=false

list=$(printf '%s; ' "${bad[@]}")
[ "${#bad[@]}" -eq 0 ] || die "a leg negotiated another group than ${want}: ${list%; }"
