#!/bin/sh
# Prints the server/1 line the relay named in $1, by its relay/1 line in
# relays, keeps in its servers secret for this server group:
#
#   server/1 <name> <host>[,<host>...] <port> <public key> <short id> <encryption> <relay id> [xr=<port>,<path>]
#
# the group's name (the name parameter), every server sharing these keys
# (servers), the port they take REALITY on, their keys as devices' links
# carry them, and the relay's id here, which the image derives from
# relay_seed and the relay's name and nonce, as Xray's REALITY inbounds let
# it in (xray.json.tmpl); xr= under the xhttp-reality profile, its port and
# path. The id is the relay's way in, so the line is as secret as a link.
set -eu
# shellcheck source=common.sh
. /task/common.sh
# shellcheck source=relays.sh
. /task/relays.sh
want=${1:?name the relay, as its relay/1 line in relays names it: relay-config -- <relay>}

line=$(printf '%s\n' "${RELAYS:-}" | awk -v r="$want" '$1 == "relay/1" && $2 == r { print; exit }')
[ -n "$line" ] || {
  echo "no relay/1 line in relays names '$want': on the relay, sudo morzer task run relay-entry --output -- <its domain or IP> prints it; add that line to the relays secret (sudo EDITOR=nano morzer secret edit relays)" >&2
  exit 1; }
[ "$group" != none ] || {
  echo "this server group has no name: set one first, the same on every server in servers (sudo morzer config set name=<name>)" >&2
  exit 1; }
# shellcheck disable=SC2086 # one field per word
set -f && set -- $line
# The image checks the name and nonce, and refuses a seed of another shape.
id=$(/opt/xray/xray-entrypoint relay-id /run/secrets/relay_seed "$2" "$3")
xr=
[ -z "${XHTTP_REALITY_PORT:-}" ] || xr=" xr=${XHTTP_REALITY_PORT},$(cat /run/secrets/xhttp_path)"
echo "server/1 ${group} $(server_list | tr '\n' ',' | sed 's/,$//') ${HTTPS_PORT}" \
  "$(/opt/xray/xray-entrypoint reality-password /run/secrets/reality_key) $(cat /run/secrets/reality_short_id)" \
  "$(/opt/xray/xray-entrypoint vless-encryption /run/secrets/vless_seed) ${id}${xr}"
echo "On the relay $2: sudo EDITOR=nano morzer secret edit servers, and add this line there, in place of any line of ${group}'s." >&2
