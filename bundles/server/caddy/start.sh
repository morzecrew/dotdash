#!/bin/sh
# Caddy's start: XRAY_NET, the address ranges of the backend network, which
# Caddy shares with Xray alone, for the Caddyfile's PROXY protocol on 443.
# Caddy's other network, edge, holds its default route; backend, internal,
# holds none, so it is what is left. With nothing left, loopback: no header
# is taken, and the cover app sees Xray's address, as it did.
set -eu
dev=$(ip -4 route show default | awk '{ print $5; exit }')
XRAY_NET=$({ ip -4 route; ip -6 route 2>/dev/null || true; } |
  awk -v dev="$dev" '$1 != "default" && $2 == "dev" && $3 != dev && $1 !~ /^fe80:/ { printf "%s ", $1 }')
if [ -z "$XRAY_NET" ]; then
  echo "caddy: no network beside edge, so no PROXY header is taken: the cover app sees Xray's address" >&2
  XRAY_NET=127.0.0.1/32
fi
export XRAY_NET
# Exact SNI: TLS completes only for the names this site serves, its domain and
# each CDN name in front (SERVER_NAMES, templates/caddy.env.tmpl). Any other
# name, or none, is refused before any certificate, as Caddy refuses a name it
# has no site for: under acme-dns the wildcard covers every name under the
# parent, so one made-up name under it would find every machine there. The
# Caddyfile can't say so, since its catch-all https:// site, for CDNs' Host,
# brings a TLS policy for every name: the adapted config gets the names on it,
# and a last policy that drops the rest.
caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >/config/adapted.json
/jq/jq '(.apps.http.servers[].tls_connection_policies | select(.)) |= map(.match //= {sni: ($ENV.SERVER_NAMES | ascii_downcase | split(" ") | map(select(. != "")))}) + [{drop: true}]
  | if any(.apps.http.servers[].tls_connection_policies[]?; .drop) then . else error("no TLS policy to restrict") end' \
  /config/adapted.json >/config/caddy.json
exec caddy run --config /config/caddy.json
