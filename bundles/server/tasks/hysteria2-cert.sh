#!/bin/sh
# Prints a new certificate for this server's Hysteria2 and its private key,
# PEM, for the hysteria2_tls secret, which hysteria2_cert=own serves:
#
#   sudo morzer task run hysteria2-cert --output | sudo morzer secret set hysteria2_tls
#
# Self-signed, ECDSA P-256, for the domain alone, for ten years: devices pin
# it (client-config), so no CA signs it, no certificate log lists it, and its
# key is on no other machine. Each run makes another, which devices then
# need a new link or subscription for.
set -eu
: "${DOMAIN:?}"
# Xray's own generator, its subject named after the domain rather than its
# default, which names Xray. It prints the certificate's lines, then the
# key's, as JSON lists of strings: those strings, in that order. The key is
# PKCS #8, which Xray labels RSA whatever it holds: labelled as such.
/opt/xray/xray tls cert -domain "$DOMAIN" -name "$DOMAIN" -org "$DOMAIN" -expire 87600h |
  sed -n 's/^ *"\(-----[A-Z ]*-----\|[A-Za-z0-9+/=]*\)",\{0,1\}$/\1/p' | sed 's/RSA PRIVATE KEY/PRIVATE KEY/'
