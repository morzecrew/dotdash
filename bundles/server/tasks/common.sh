# shellcheck shell=sh
# Sourced by client-config.sh, canary-config.sh and facts.sh: what they share.
: "${DOMAIN:?}" "${HTTPS_PORT:?}"
# The port others dial: entry_port, when a proxy on this machine passes the
# domain through to https_port.
case ${ENTRY_PORT:-none} in none) ;; '' | *[!0-9]*) echo "entry_port is not a port: ${ENTRY_PORT}" >&2; exit 1 ;; *) HTTPS_PORT=$ENTRY_PORT ;; esac
# This server group's name (the name parameter), or none: what relays know
# these servers by, and what their own links are named by. As the image's
# group names: no dash, which would read as a tag prefix on a relay.
group=${NAME:-none}
case $group in none) ;; [a-z]*) case $group in *[!a-z0-9]* | ?????????????????*) group= ;; esac ;; *) group= ;; esac
[ -n "$group" ] || { echo "name is not 1 to 16 lowercase letters and digits starting with a letter: ${NAME}" >&2; exit 1; }

# warn <message>: on stderr, for what costs devices nothing: a field this
# release doesn't know, a name taken twice, a pool member that names nothing.
# Under client-config --check, marked "warning: ", which the lists health
# check lets through, where a line or field devices would lose fails it.
warn() { if [ "${check:-false}" = true ]; then echo "warning: $*" >&2; else echo "$*" >&2; fi; }

hosts() { # <parameter> <list>: the list's host names, one per line, "none" aside; any other entry is said and left out
  printf '%s\n' "$2" | tr ',' '\n' | awk -v p="$1" '{ gsub(/^ +| +$/, "") } $0 == "" || $0 == "none" { next }
    /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/ { print; next } { print p ": " $0 " is not a host name; left out" > "/dev/stderr" }'
}

# The servers carrying these clients with the same secrets, in order (the
# servers parameter), one per line; self is this one. A list naming none, such
# as " , ", is this one alone, as an empty one is.
server_list() {
  hosts servers "${SERVERS:-self}" | sed "s/^self\$/${DOMAIN}/" | grep . ||
    { warn "servers names no server: this one alone"; echo "$DOMAIN"; }
}

# hy2_pin: under the hysteria2 profile with hysteria2_cert=own, what devices'
# Hysteria2 links pin: the SHA-256 of the first certificate in hysteria2_tls,
# hex, as links take pinSHA256 and Xray pinnedPeerCertSha256. Empty with no
# certificate there, or under site.
hy2_pin=
if [ -n "${HYSTERIA2_PORT:-}" ] && [ "${HYSTERIA2_CERT:-site}" = own ]; then
  hy2_pin=$(awk '/-----END CERTIFICATE-----/ { exit } f; /-----BEGIN CERTIFICATE-----/ { f = 1 }' /run/secrets/hysteria2_tls 2>/dev/null |
    base64 -d 2>/dev/null | sha256sum | cut -c1-64)
  # The hash of nothing: no certificate.
  [ "$hy2_pin" != e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 ] || hy2_pin=
fi

client_id() { # <name>: the id of the client of that name in vless_clients; else it says so and exits
  while read -r line_id name _ || [ -n "${line_id:-}" ]; do
    case $line_id in '' | '#'*) continue ;; esac
    [ "$1" != "${name:-}" ] || { echo "$line_id"; return 0; }
  done </run/secrets/vless_clients
  echo "no client named '$1' in vless_clients" >&2
  exit 1
}
