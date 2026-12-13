#!/bin/sh
# Prints what a dotdash-canary machine needs to check this group's servers as
# the client named in $1: the init command and its targets secret, a canary/1
# line per server (the servers parameter, which carry the same secrets), each
# on every transport the server runs, and its id at this group's relays
# (at_relay), for a relay's line from relay-entry. The output is that
# client's credentials.
set -eu
# shellcheck source=common.sh
. /task/common.sh
# shellcheck source=relays.sh
. /task/relays.sh
want=${1:?name the client the canary uses, as in vless_clients: canary-config -- <name>}

id=$(client_id "$want")
pbk=$(/opt/xray/xray-entrypoint reality-password /run/secrets/reality_key)
sid=$(cat /run/secrets/reality_short_id)
enc=$(/opt/xray/xray-entrypoint vless-encryption /run/secrets/vless_seed)
# REALITY, and XHTTP through the cover site, always; then what the profiles
# add, as client-config gives devices their links: XHTTP with REALITY, mKCP,
# Hysteria2 with the password it gives this client.
opts="xhttp=$(cat /run/secrets/xhttp_path)${XHTTP_REALITY_PORT:+ xr=$XHTTP_REALITY_PORT}"
[ -z "${KCP_PORT:-}" ] || opts="$opts kcp=${KCP_PORT},${KCP_HEADER:-dtls},${KCP_OPEN:-none},$(cat /run/secrets/kcp_seed)"
lines=
for s in $(server_list); do
  # Under hysteria2_cert=own, each server's own certificate's pin, as devices
  # pin it.
  hy2=
  if [ -n "${HYSTERIA2_PORT:-}" ]; then
    pin=none
    [ "${HYSTERIA2_CERT:-site}" != own ] || pin=$(hy2_pin "$s")
    hy2=" hy2=${HYSTERIA2_PORT},$(hy2_auth "$id"),${pin}"
  fi
  # Each server's key names it by its domain's first label, in this group.
  machine=$(printf '%s' "${s%%.*}" | tr '[:upper:]' '[:lower:]' | cut -c1-32)
  lines="${lines}canary/1 ${machine}@${group} ${s} ${s} ${HTTPS_PORT} ${pbk} ${sid} ${enc} ${id} ${opts}${hy2}
"
done

cat <<EOF
On the canary machine (scripts/bootstrap.sh installs what it needs). init
trusts the signing key the release ships, as for dotdash itself, and the
recovery recipient can be dotdash's: with it, backups carry this machine's
identity, which unattended updates need. The targets secret holds a line per
server it checks: keep the ones it is to check, and add other groups' and
relays' lines to check those too: a relay's line, from its relay-entry,
takes ${group} for <group> and $(at_relay "$id") for <id>, the canary's id at
this group's relays. A canary set up before targets takes the same secret,
then sudo morzer update.

sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/canary:stable \\
  --recovery-recipient age1…
sudo morzer secret set targets <<'END'
${lines}END
sudo morzer apply
EOF
