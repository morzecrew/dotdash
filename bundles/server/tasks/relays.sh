# shellcheck shell=sh
# Sourced by the tasks that read the relay lines, client-config.sh,
# relay-config.sh, subscription.sh and cdn-check.sh: RELAYS, the relays
# secret's lines.
# shellcheck disable=SC2034 # the tasks' that source it
RELAYS=$(cat /run/secrets/relays 2>/dev/null || true)

# pseudonym <name>: what relays' lists (subscription.sh) name a device by, the
# first 12 hex characters of sha256("<relay_seed>:device:<name>"): a relay,
# which has no relay_seed, can't turn it back into the name; the group's
# servers (device-pseudonyms.sh) and its manager can.
pseudonym() { printf '%s:device:%s' "$(cat /run/secrets/relay_seed)" "$1" | sha256sum | cut -c1-12; }

# at_relay <device id>: the device's id at this group's relays, which their
# lists (subscription.sh) and its links through them (client-config.sh) carry,
# and which no server admits: a seized relay's list works on relays alone, and
# a new relay_seed moves every one. The version 4 UUID made of the first 16
# bytes of sha256("<relay_seed>:device-at-relay:<id>"), the id lowercase, as
# the image makes a relay's (relay-id); .github/tests/relay-id.json's vectors.
at_relay() {
  printf '%s:device-at-relay:%s' "$(cat /run/secrets/relay_seed)" "$1" | tr '[:upper:]' '[:lower:]' | sha256sum |
    awk '{ v = index("0123456789abcdef", substr($1, 17, 1)) - 1
      printf "%s-%s-4%s-%s%s-%s\n", substr($1, 1, 8), substr($1, 9, 4), substr($1, 14, 3),
        substr("89ab", v % 4 + 1, 1), substr($1, 18, 3), substr($1, 21, 12) }'
}
