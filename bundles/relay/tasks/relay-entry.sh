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

A dotdash-canary checks this relay as it checks a server, without the xhttp
profiles, as a device of one server group behind it, with that device's id:
sudo morzer config set dotdash_server=${SITE} dotdash_address=${host} dotdash_port=443 dotdash_public_key=${pbk}
sudo morzer secret set dotdash_encryption <<'END'
${enc}
END
sudo morzer secret set dotdash_short_id <<'END'
${sid}
END
EOF
# Hysteria2: the device's password through this relay, which the server
# prints in the device's link through it, and under hysteria2_cert=own the
# pin, as devices pin it.
[ -z "$hy2_port" ] || cat <<EOF
and Hysteria2 beside REALITY, $([ -n "$hy2_pin" ] && echo "its own certificate pinned" || echo "through the relay's own site's certificate"):
sudo morzer config set installation.profile=hysteria2 dotdash_hysteria2_port=${hy2_port}${hy2_pin:+ dotdash_hysteria2_pin=$hy2_pin}
with that device's password here, the part of its hysteria2:// link through
this relay before the @, which the server prints:
sudo morzer task run client-config --output -- --full --relay ${name} <device>   # on the server
sudo morzer secret set dotdash_hysteria2_auth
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
