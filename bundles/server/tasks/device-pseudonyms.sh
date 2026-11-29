#!/bin/sh
# Prints each named device's pseudonym and name, a line each, or the line of
# the device named after --, by its name or its pseudonym:
#
#   3f9a1c2b4d5e phone
#
# A relay knows a device by its pseudonym alone (relays.sh), so its facts,
# its servers task and its log name it <pseudonym>@<group>; this maps it back.
# A device with no name has no pseudonym: a relay names it by the first 8 hex
# characters of its id's sha256.
set -eu
# shellcheck source=relays.sh
. /task/relays.sh
want=${1:-}
found=false
while read -r id name _ || [ -n "${id:-}" ]; do
  case $id in '' | '#'*) continue ;; esac
  [ -n "${name:-}" ] || continue
  p=$(pseudonym "$name")
  [ -z "$want" ] || [ "$want" = "$name" ] || [ "$want" = "$p" ] || continue
  echo "$p $name"
  found=true
done </run/secrets/vless_clients
[ -z "$want" ] || $found || { echo "no device in vless_clients is named '$want' or has it for a pseudonym" >&2; exit 1; }
