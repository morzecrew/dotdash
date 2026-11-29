#!/bin/sh
# Caddy's start. Exact SNI: TLS completes only for the names the relay's site
# serves, its domain and each CDN name in front (SERVER_NAMES,
# templates/caddy.env.tmpl). Any other name, or none, is refused before any
# certificate, as Caddy refuses a name it has no site for: under acme-dns the
# wildcard covers every name under the parent, so one made-up name under it
# would find every relay there. The Caddyfile can't say so, since its
# catch-all https:// site, for CDNs' Host, brings a TLS policy for every name:
# the adapted config gets the names on it, and a last policy that drops the
# rest.
set -eu
caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >/config/adapted.json
/jq/jq '(.apps.http.servers[].tls_connection_policies | select(.)) |= map(.match //= {sni: ($ENV.SERVER_NAMES | ascii_downcase | split(" ") | map(select(. != "")))}) + [{drop: true}]
  | if any(.apps.http.servers[].tls_connection_policies[]?; .drop) then . else error("no TLS policy to restrict") end' \
  /config/adapted.json >/config/caddy.json
exec caddy run --config /config/caddy.json
