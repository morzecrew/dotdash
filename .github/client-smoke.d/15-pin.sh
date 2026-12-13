#!/usr/bin/env bash
# subscription_pin: a client that pins the servers' signing key takes only a
# subscription they signed for its token, never an older one, and no
# unsigned one. The stand-in's config is signed here as a dotdash server
# signs it, with the client's own Xray image (subscription-sign), and served
# at a token path. The client takes it, refuses the same config unsigned and
# an older signed one, keeps its links and still gets out through dotdash.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

fetch() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 \
    https://www.gstatic.com/generate_204 || true
}
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
image=$(sudo docker inspect -f '{{.Config.Image}}' "$(service_container xray)")
key=$(mktemp -d)
openssl rand -hex 32 >"${key}/key"
chmod 0644 "${key}/key"
entrypoint() { sudo docker run --rm -i -v "${key}/key:/run/key:ro" "${image}" "$@"; }
pin=$(entrypoint subscription-pin /run/key)
[ "${#pin}" = 44 ] || die "subscription-pin printed no pin: ${pin}"
token=$(openssl rand -hex 16)
now=$(date +%s)
# The fetcher asks for JSON, which the rig's Caddy serves from <path>.json.
sign() { entrypoint subscription-sign /run/key "${token}" "$1" </rig/client/www/sub.json >"/rig/client/www/$2.json"; }
sign "${now}" "${token}"
sign $((now - 600)) "${token}-older"
restore() {
  printf 'http://%s:8088/sub' "${host}" | sudo morzer secret set subscription_url >/dev/null 2>&1 || true
  sudo morzer config unset subscription_pin subscription_interval >/dev/null 2>&1 || true
  rm -f "${key}/key" && rmdir "${key}"
}
trap restore EXIT

# watch <url path> <text>: point the client at the path and wait for text in
# its log.
watch() {
  since=$(date -u +%FT%TZ)
  printf 'http://%s:8088/%s' "${host}" "$1" | sudo morzer secret set subscription_url >/dev/null
  for _ in $(seq 30); do
    sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | grep -qF "$2" && return 0
    sleep 2
  done
  die "no '$2' in the log after pointing the client at /$1: $(sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | tail -5)"
}
links() {
  out=$(sudo morzer task run links --output 2>&1) || die "the links task failed: ${out}"
  grep -q dotdash-1-reality <<<"${out}" || die "$1: the client lost its link: ${out}"
  for _ in $(seq 30); do [ "$(fetch)" = 204 ] && break; sleep 2; done
  [ "$(fetch)" = 204 ] || die "$1: the proxy port does not get out"
}

# As the guide orders it: the client points at the signed config first, then
# pins. Pinned, it doesn't use its unsigned cache, and starts on a fetch.
printf 'http://%s:8088/%s' "${host}" "${token}" | sudo morzer secret set subscription_url >/dev/null
links "unpinned, the signed subscription"
since=$(date -u +%FT%TZ)
sudo morzer config set "subscription_pin=${pin}" subscription_interval=5 >/dev/null || die "could not set subscription_pin"
sleep 15
! sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | grep -qE 'signature is not from a key|serves a config that is not signed' ||
  die "the client refused a subscription signed for it: $(sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | grep subscription | tail -3)"
links "signed for its token"
echo "15-pin.sh: a client with subscription_pin takes a subscription signed for its token"

watch sub 'is not signed, and XRAY_SUBSCRIPTION_PIN is set'
links "an unsigned subscription"
echo "15-pin.sh: and refuses the same config unsigned, keeping its links"

# The token path then serves a config signed for it ten minutes earlier.
cp "/rig/client/www/${token}-older.json" "/rig/client/www/${token}.json"
watch "${token}" "before the one it runs on (${now})"
links "an older signed subscription"
echo "15-pin.sh: and refuses an older one signed for it, so a relay can't bring one back"
