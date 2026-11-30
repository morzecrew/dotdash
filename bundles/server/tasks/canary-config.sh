#!/bin/sh
# Prints what a dotdash-canary machine needs to act as the client named in $1:
# the init command and its secrets. The output is that client's credentials.
set -eu
# shellcheck source=common.sh
. /task/common.sh
want=${1:?name the client the canary uses, as in vless_clients: canary-config -- <name>}

id=$(client_id "$want")

cat <<EOF
On the canary machine (scripts/bootstrap.sh installs what it needs). init
trusts the signing key the release ships, as for dotdash itself, and the
recovery recipient can be dotdash's: with it, backups carry this machine's
identity, which unattended updates need. Add --profile xhttp to check the
XHTTP path too.

sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/canary:stable \\
  --recovery-recipient age1… \\
  --set dotdash_server=${DOMAIN} --set dotdash_address=${DOMAIN} --set dotdash_port=${HTTPS_PORT} \\
  --set dotdash_public_key=$(/opt/xray/xray-entrypoint reality-password /run/secrets/reality_key)
sudo morzer secret set dotdash_id <<'END'
${id}
END
sudo morzer secret set dotdash_encryption <<'END'
$(/opt/xray/xray-entrypoint vless-encryption /run/secrets/vless_seed)
END
sudo morzer secret set dotdash_short_id <<'END'
$(cat /run/secrets/reality_short_id)
END
sudo morzer secret set dotdash_xhttp_path <<'END'
$(cat /run/secrets/xhttp_path)
END
sudo morzer apply
EOF
# The other servers carry the same secrets (the servers parameter), so a
# canary for one of them differs in its dotdash_server and dotdash_address only.
others=$(server_list | grep -vxF "${DOMAIN}" || true)
if [ -n "$others" ]; then
  cat <<EOF

The other servers carry the same secrets. A canary watching one of them runs
the same commands with its name as dotdash_server and dotdash_address, or an
existing canary moves to it:
EOF
  # Under hysteria2_cert=own, each with the pin of its own certificate.
  for s in $others; do
    pin=
    [ -z "${HYSTERIA2_PORT:-}" ] || [ "${HYSTERIA2_CERT:-site}" != own ] || pin=$(hy2_pin "$s" 2>/dev/null) || true
    echo "  sudo morzer config set dotdash_server=$s dotdash_address=$s${pin:+ dotdash_hysteria2_pin=$pin}"
  done
fi
# Set under the xhttp-reality profiles only, as for client-config.
if [ -n "${XHTTP_REALITY_PORT:-}" ]; then
  cat <<EOF

This server also serves XHTTP with REALITY: init with --profile xhttp-reality
--set dotdash_xhttp_reality_port=${XHTTP_REALITY_PORT}, in place of --profile
xhttp, to check that path beside REALITY.
EOF
fi
# Set under the hysteria2 profile only, as for client-config.
if [ -n "${HYSTERIA2_PORT:-}" ]; then
  cat <<EOF

This server also serves Hysteria2: init with --profile hysteria2
--set dotdash_hysteria2_port=${HYSTERIA2_PORT}, in place of another profile, to
check that path beside REALITY. It logs in as the same client, with the
password Hysteria2 gives it, set before the apply:
sudo morzer secret set dotdash_hysteria2_auth <<'END'
$(hy2_auth "$id")
END
EOF
  # hysteria2_cert=own: the canary pins the certificate, as devices do.
  [ "${HYSTERIA2_CERT:-site}" != own ] ||
    echo "Add --set dotdash_hysteria2_pin=$(hy2_pin "$DOMAIN"): its certificate is its own, which devices pin."
fi
# Set under the mkcp profile only, as for client-config.
[ -n "${KCP_PORT:-}" ] || exit 0
cat <<EOF

This server also serves mKCP: init with --profile mkcp
--set dotdash_kcp_port=${KCP_PORT} --set dotdash_kcp_header=${KCP_HEADER:-dtls}
--set dotdash_kcp_open=${KCP_OPEN:-none}, in place of another profile, and set its seed before the apply, to check that
path beside REALITY:
sudo morzer secret set dotdash_kcp_seed <<'END'
$(cat /run/secrets/kcp_seed)
END
EOF
