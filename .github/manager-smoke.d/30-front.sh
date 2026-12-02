#!/usr/bin/env bash
# The front under a name: with domain set (cert_issuer=internal, as nothing
# here reaches Let's Encrypt), apply starts Caddy on 443 as an unprivileged
# user on the host's network, and a request for the name reaches the service;
# with allow naming another address, Caddy closes the connection unanswered;
# with domain empty again, apply removes Caddy and nothing listens on 443.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

name=manager.test
# The status code of GET /api/status at the name, 000 for no answer.
front() {
  curl --noproxy '*' -sk --max-time 10 --resolve "${name}:443:127.0.0.1" \
    -o /dev/null -w '%{http_code}' "https://${name}/api/status" || true
}
caddy_running() {
  [ -n "$(sudo docker ps -q --filter "label=com.docker.compose.project=${SMOKE_PROJECT}" \
    --filter label=com.docker.compose.service=caddy)" ]
}

caddy_running && die "Caddy runs with domain empty"
out=$(sudo morzer config set domain="${name}" cert_issuer=internal 2>&1) || die "config set domain failed: ${out}"
out=$(sudo morzer apply 2>&1) || die "apply with a domain failed: ${out}"
caddy_running || die "no Caddy after apply with a domain"
# The service's answer, which Caddy never gives: 200, or 421 from an image
# before --origin, which answers localhost:8470 alone.
for _ in $(seq 10); do
  code=$(front)
  [ "${code}" = 000 ] || break
  sleep 3
done
case ${code} in
  200 | 421) ;;
  *) die "https://${name}/api/status through the front: HTTP ${code}" ;;
esac
answered=${code}

out=$(sudo morzer config set allow=192.0.2.1 2>&1) || die "config set allow failed: ${out}"
code=$(front)
[ "${code}" = 000 ] || die "an address outside allow got HTTP ${code}"

out=$(sudo morzer config unset domain cert_issuer allow 2>&1) || die "config unset failed: ${out}"
out=$(sudo morzer apply 2>&1) || die "apply with domain empty failed: ${out}"
caddy_running && die "Caddy still runs with domain empty again"
echo "30-front.sh: the name answered through Caddy (HTTP ${answered}), allow closed other addresses, and domain empty removed it"
