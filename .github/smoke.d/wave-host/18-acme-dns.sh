#!/usr/bin/env bash
# cert_issuer=acme-dns. The rig has no DNS and no CA, so nothing is issued and
# the installation stays on its own issuer; what can be shown is that the
# release's Caddyfile, in the release's own Caddy image:
# - under acme-dns, with a wildcard and the registration mounted where the
#   secret goes, adapts to the wildcard and the domain as site names and an
#   issuer that solves DNS-01 through acmedns;
# - under internal, with no wildcard, adapts as before, with no acmedns;
# - and the installed release rendered CERT_WILDCARD, empty, the rig's domain
#   having two labels and its issuer not being acme-dns;
# - started as the release starts it (caddy/start.sh), holding a wildcard of
#   its own CA's where acme-dns would put Let's Encrypt's, Caddy completes TLS
#   for the domain and a CDN name in front (SERVER_NAMES) alone, the CDN's
#   under the wildcard too (fallback_sni, CERT_NAME), and refuses a made-up
#   name under the parent, or none, though the wildcard covers the first: a
#   sweep with one such name, taken from Certificate Transparency, finds no
#   machine under the parent.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

image=$(sudo docker inspect -f '{{.Config.Image}}' "$(service_container caddy)")
dir=$(mktemp -d)
trap 'rm -rf "${dir}"; sudo docker rm -f dotdash-rig-wildcard >/dev/null 2>&1 || true' EXIT
printf '%s' '{"username": "u", "password": "p", "subdomain": "s", "server_url": "https://acme-dns.invalid"}' >"${dir}/acme_dns"
chmod -R a+rX "${dir}"
adapt() { # <issuer> <wildcard>: the release's Caddyfile adapted in its Caddy image, as JSON
  sudo docker run --rm --network none -e CERT_ISSUER="$1" -e CERT_WILDCARD="$2" -e DOMAIN=x7k2.s.dotdash.test \
    -e CERT_NAME="${2:-x7k2.s.dotdash.test}" \
    -e COVER=pages -v /opt/dotdash/current/caddy/Caddyfile:/etc/caddy/Caddyfile:ro \
    -v "${dir}/acme_dns:/run/secrets/acme_dns:ro" "${image}" \
    caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null
}

json=$(adapt acme-dns '*.s.dotdash.test') || die "the Caddyfile does not adapt under acme-dns in the release's Caddy image"
jq -e '[.apps.tls | .. | objects | select(.provider?.name? == "acmedns")] | length > 0' <<<"${json}" >/dev/null ||
  die "under acme-dns, no issuer solves DNS-01 through acmedns"
jq -e '[.apps.http | .. | arrays | select(index("*.s.dotdash.test") and index("x7k2.s.dotdash.test"))] | length > 0' \
  <<<"${json}" >/dev/null || die "under acme-dns, the site is not named for the wildcard and the domain"
echo "${0##*/}: under acme-dns, the site takes the wildcard, its DNS-01 check handed to acmedns"

json=$(adapt internal '') || die "the Caddyfile does not adapt under internal"
! jq -e '[.. | objects | select(.provider?.name? == "acmedns")] | length > 0' <<<"${json}" >/dev/null ||
  die "under internal, an issuer still hands its check to acmedns"
echo "${0##*/}: under internal, no acmedns"

sudo grep -qx 'CERT_WILDCARD=' /etc/dotdash/caddy.env || die "caddy.env does not hold an empty CERT_WILDCARD: $(sudo cat /etc/dotdash/caddy.env)"
echo "${0##*/}: the installed release renders no wildcard for a two-label domain"

jq_image=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/jqlang/jq | sed -n 1p)
[ -n "${jq_image}" ] || die "the bundle's pinned jq image is not in the rig"
sudo docker run -d --name dotdash-rig-wildcard --read-only --user 65532:65532 --cap-drop ALL \
  -e CERT_ISSUER=internal -e 'CERT_WILDCARD=*.s.dotdash.test' -e 'CERT_NAME=*.s.dotdash.test' \
  -e DOMAIN=x7k2.s.dotdash.test -e 'SERVER_NAMES=x7k2.s.dotdash.test cdn.example.net' -e COVER=pages \
  --sysctl net.ipv4.ip_unprivileged_port_start=0 --tmpfs /config:uid=65532,gid=65532 --tmpfs /data:uid=65532,gid=65532 \
  --tmpfs /run/sockets:uid=65532,gid=65532,mode=0700 -v /opt/dotdash/current/caddy:/etc/caddy:ro --mount "type=image,source=${jq_image},target=/jq" \
  -p 127.0.0.1:11443:443 --entrypoint sh "${image}" /etc/caddy/start.sh >/dev/null
names() { # <s_client options...>: the certificate's names, or nothing when the handshake fails
  openssl s_client -connect 127.0.0.1:11443 "$@" </dev/null 2>/dev/null |
    openssl x509 -noout -ext subjectAltName 2>/dev/null | sed -n 's/^ *//; 2p'
}
for _ in $(seq 30); do [ -n "$(names -servername x7k2.s.dotdash.test)" ] && break; sleep 1; done
[ "$(names -servername x7k2.s.dotdash.test)" = 'DNS:*.s.dotdash.test' ] ||
  die "the domain does not get the wildcard: $(sudo docker logs --tail 5 dotdash-rig-wildcard 2>&1)"
[ "$(names -servername cdn.example.net)" = 'DNS:*.s.dotdash.test' ] || die "a CDN name in SERVER_NAMES does not get the wildcard"
for sni in "-servername $(random | cut -c1-10).s.dotdash.test" -noservername; do
  # shellcheck disable=SC2086 # the option and its value
  [ -z "$(names ${sni})" ] || die "TLS with ${sni} got the wildcard"
done
echo "${0##*/}: holding the wildcard, Caddy completes TLS for the domain and its CDN name alone, never a made-up name under the parent"
