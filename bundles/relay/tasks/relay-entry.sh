#!/bin/sh
# Prints this relay's relay/1 line, the one line every dotdash server group
# it serves keeps in its relays secret, and how a dotdash-canary inside
# the restricted network checks the relay: the one kind of check that sees
# what devices see. The address devices reach this machine at comes after
# --, or from entry_host (entry.sh).
#
#   relay/1 <name> <nonce> <host> <site> <public key> <short id> <encryption> [xhttp=<path>]
#     [kcp=<port>,<header>,<seed>[,quic]] [hy2=<port>,<key>[,<pin>]] [cdn=<host>,...] [cdnpath=<path>]
#     [origin=<host>[/<path>],...] [cdn-only]
#
# The same line for every server: nothing in it depends on one. A server
# derives this relay's id from its name and nonce, and its own relay_seed.
set -eu
# shellcheck source=entry.sh
. /task/entry.sh
# A canary's line for this relay: the same transports, keyed by the relay's
# name as a canary key takes it, lowercase with dashes; the group, the
# canary's id at that group's relays and its Hysteria2 password left for the
# operator.
machine=$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]' | tr '._' '--')
canary="canary/1 ${machine}@<group> ${SITE} ${host} 443 ${pbk} ${sid} ${enc} <id>${path:+ xhttp=$path}"
[ -z "$kcp_seed" ] || canary="${canary} kcp=${KCP_PORT},${KCP_HEADER:-dtls},${KCP_OPEN:-none},${kcp_seed}"
[ -z "$hy2_port" ] || canary="${canary} hy2=${hy2_port},<password>,${hy2_pin:-none}"
[ -z "$cdn$origin" ] || canary="${canary}${cdn:+ cdn=$cdn}${origin:+ door=$origin} cdnpath=${cdn_path}"

cat <<EOF
On each dotdash server group this relay is to carry devices to, add this
line to the relays secret (sudo EDITOR=nano morzer secret edit relays; on a
server before 0.21, sudo morzer config edit relays; with hy2= in it, the
servers need 0.22 or later):
${line}

Then the server/1 line that server prints for this relay goes here, one line
per server group, in place of any line of that group's:
sudo morzer task run relay-config --output -- ${name}   # on the server
sudo EDITOR=nano morzer secret edit servers               # here
sudo morzer task run servers --output                     # here, within a minute

A dotdash-canary checks this relay as a device of a server group behind it,
on every transport devices' links through it take: this line in its targets
secret (sudo EDITOR=nano morzer secret edit targets), once for each group to
check it in, with that group's name and the canary's id at its relays, not
the one its servers know, as that group's canary-config prints them:
${canary}
EOF
# Hysteria2: the canary's password through this relay, which the server
# prints in its link through it.
[ -z "$hy2_port" ] || cat <<EOF
and for <password>, the part of the canary's hysteria2:// link through this
relay before the @, which the server prints:
sudo morzer task run client-config --output -- --full --relay ${name} <canary>   # on the server
EOF
[ -z "${HTTP_ORIGIN_PORT:-}" ] || cat <<EOF

The http-origin door: a rented CDN fetches this relay in plain HTTP on port
${HTTP_ORIGIN_PORT} (http_origin_port), from the addresses in http_origin_from. Where it
asks for the node's xhttpSettings, give it these, which devices' links through
it match:
{"path": "/${cdn_path}", "mode": "packet-up", "extra": {"uplinkHTTPMethod": "GET", "uplinkDataPlacement": "header", "uplinkChunkSize": 4096, "scMaxEachPostBytes": 4096, "scMinPostsIntervalMs": 10}}
EOF
[ -n "$origin" ] || [ -z "${HTTP_ORIGIN_PORT:-}" ] || cat <<EOF
Then set http_origin_host to the name the CDN gives devices (several,
comma-separated, where it gives more than one, each followed by the path
it gives, /<path>, where that is not the one above), and print this line
again: devices get links through the door only once it ends in origin=.
EOF
