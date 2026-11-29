#!/bin/sh
# Prints a new certificate for this relay's Hysteria2 and its private key,
# PEM, for the hysteria2_tls secret, which hysteria2_cert=own serves:
#
#   sudo morzer task run hysteria2-cert --output | sudo morzer secret set hysteria2_tls
#
# Self-signed, ECDSA P-256, for the relay's domain alone, for ten years:
# devices pin it (relay-entry carries its SHA-256 to the servers' relays
# line), so no CA signs it, no certificate log lists it, and its key is on no
# other machine, which a wildcard over a parent shared with other relays is.
# Each run makes another: a new relay/1 line, and devices need their
# subscription again.
set -eu
[ "${OWN_SITE:-}" = true ] || { echo "Hysteria2 runs with the own-site profile, under the relay's own domain: installation.profile=own-site,hysteria2" >&2; exit 1; }
: "${SITE:?}"
# Xray's own generator, its subject named after the domain rather than its
# default, which names Xray. It prints the certificate's lines, then the
# key's, as JSON lists of strings: those strings, in that order. The key is
# PKCS #8, which Xray labels RSA whatever it holds: labelled as such.
/opt/xray/xray tls cert -domain "$SITE" -name "$SITE" -org "$SITE" -expire 87600h |
  sed -n 's/^ *"\(-----[A-Z ]*-----\|[A-Za-z0-9+/=]*\)",\{0,1\}$/\1/p' | sed 's/RSA PRIVATE KEY/PRIVATE KEY/'
