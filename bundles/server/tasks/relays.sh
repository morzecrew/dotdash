# shellcheck shell=sh
# Sourced by the tasks that read the relay lines, client-config.sh,
# relay-config.sh, subscription.sh and cdn-check.sh: RELAYS, the lines. The
# relays secret holds them. The relays parameter, which held them before, is
# read in its place for this one release while it holds a line, neither blank
# nor a "#" comment, and relays_param is then true; the next release reads the
# secret alone.
relays_param=false
if [ -n "$(printf '%s\n' "${RELAYS:-}" | awk '!/^[ \t]*(#|$)/')" ]; then
  # shellcheck disable=SC2034 # client-config's, which warns of it
  relays_param=true
else
  RELAYS=$(cat /run/secrets/relays 2>/dev/null || true)
fi
