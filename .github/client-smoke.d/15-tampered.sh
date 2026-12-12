#!/usr/bin/env bash
# A subscription that names an outbound dotdash never serves is refused. The
# stand-in subscription server serves its link plus a freedom outbound tagged
# dotdash-x, which the balancer's dotdash- selector would pick up and send
# traffic straight out by. The client logs the refusal, keeps the links it
# has, and still gets out through dotdash.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

fetch() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 \
    https://www.gstatic.com/generate_204 || true
}
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
refusal='("dotdash-x") is "freedom", which a dotdash subscription never serves'

# The fetcher asks for JSON, which the rig's Caddy serves from <path>.json.
jq '.outbounds += [{tag: "dotdash-x", protocol: "freedom"}]' /rig/client/www/sub.json >/rig/client/www/tampered.json
since=$(date -u +%FT%TZ)
printf 'http://%s:8088/tampered' "${host}" | sudo morzer secret set subscription_url >/dev/null
sudo morzer config set subscription_interval=5 >/dev/null
for _ in $(seq 30); do
  sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | grep -qF "${refusal}" && break
  sleep 2
done
logs=$(sudo docker logs --since "${since}" "$(service_container xray)" 2>&1)
grep -qF "${refusal}" <<<"${logs}" || die "no refusal of the tampered subscription in the log: $(tail -5 <<<"${logs}")"

out=$(sudo morzer task run links --output 2>&1) || die "the links task failed: ${out}"
! grep -q dotdash-x <<<"${out}" || die "the client took the tampered subscription's dotdash-x: ${out}"
grep -q dotdash-1-reality <<<"${out}" || die "the client lost its link: ${out}"
for _ in $(seq 30); do [ "$(fetch)" = 204 ] && break; sleep 2; done
[ "$(fetch)" = 204 ] || die "with the tampered subscription refused, the proxy port does not get out"

printf 'http://%s:8088/sub' "${host}" | sudo morzer secret set subscription_url >/dev/null
sudo morzer config unset subscription_interval >/dev/null
echo "15-tampered.sh: a subscription with a freedom outbound is refused, and the client keeps its links"
