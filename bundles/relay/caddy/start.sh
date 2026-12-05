#!/bin/sh
# Caddy's start. Exact SNI: TLS completes only for the names the relay's site
# serves, its domain and each CDN name in front (SERVER_NAMES, from
# cdn_hosts). Any other name, or none, is refused before any certificate, as
# Caddy refuses a name it has no site for: under acme-dns the wildcard covers
# every name under the parent, so one made-up name under it would find every
# relay there. The Caddyfile can't say so, since its catch-all https:// site,
# for CDNs' Host, brings a TLS policy for every name: the adapted config gets
# the names on it, and a last policy that drops the rest.
set -eu
# cdn_hosts and http_origin_from come raw, as morzer holds them, and a manager
# may set either (manifest.yaml, managed): each word is checked here before
# Caddy reads it, since Caddy expands {$HTTP_ORIGIN_FROM} into words of its
# own before it parses the Caddyfile. A bad one stops Caddy, saying which, so
# the change's health check fails and morzer undoes it. cdn_hosts: host names,
# comma-separated, spaces around a comma aside, or none, as entry.sh takes
# them. http_origin_from: IPv4 or IPv6 addresses or CIDR ranges, likewise, or
# any (every address) or none (TEST-NET-1, which no one asks from). \A and \z,
# not ^ and $, which would match a line of a value of several.
names=$(/jq/jq -nr '($ENV.CDN_HOSTS // "none") as $v
  | def host: "[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*";
  if $v | test("\\A *(none)? *\\z") then ""
  elif $v | test("\\A *\(host) *(, *\(host) *)*\\z") then $v | gsub(" "; "") | split(",") | map(" " + .) | add
  else "caddy: cdn_hosts is not <name>[,<name>]: \($v | tojson); not starting\n" | halt_error(1) end')
from=$(/jq/jq -nr '($ENV.HTTP_ORIGIN_FROM // "none") as $v
  | def v4: "(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])(\\.(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])){3}(/(3[0-2]|[12]?[0-9]))?";
  def v6: "[0-9A-Fa-f.]*:[0-9A-Fa-f.:]*(/(12[0-8]|1[01][0-9]|[1-9]?[0-9]))?";
  def ip: "(\(v4)|\(v6))";
  if $v | test("\\A *any *\\z") then "0.0.0.0/0 ::/0"
  elif $v | test("\\A *(none)? *\\z") then "192.0.2.1/32"
  elif $v | test("\\A *\(ip) *(, *\(ip) *)*\\z") then $v | gsub(" "; "") | split(",") | join(" ")
  else "caddy: http_origin_from is not any, none or IP addresses and CIDR ranges, comma-separated: \($v | tojson); not starting\n" | halt_error(1) end')
SERVER_NAMES="${DOMAIN}${names}" HTTP_ORIGIN_FROM=$from
export SERVER_NAMES HTTP_ORIGIN_FROM
caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >/config/adapted.json
/jq/jq '(.apps.http.servers[].tls_connection_policies | select(.)) |= map(.match //= {sni: ($ENV.SERVER_NAMES | ascii_downcase | split(" ") | map(select(. != "")))}) + [{drop: true}]
  | if any(.apps.http.servers[].tls_connection_policies[]?; .drop) then . else error("no TLS policy to restrict") end' \
  /config/adapted.json >/config/caddy.json
exec caddy run --config /config/caddy.json
