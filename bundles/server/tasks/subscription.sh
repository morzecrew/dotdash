#!/bin/sh
# Each device's subscription: its links from client-config, base64-encoded as
# the apps read them, in /sub/<token>, and its Xray config, the one --full
# prints, in /sub/<token>.json. The token is the first 32 hex
# characters of SHA-256("<subscription_key>:<uuid>"): different per device,
# and unguessable without the key. Caddy serves the files and holds none of
# the keys they are made from.
#
# It runs at start, so again whenever morzer restarts this service for a
# secret or parameter that changed: a device whose line was deleted loses its
# file, and a rotated key is in every file. With the subscription parameter
# off it leaves the directory empty. Then it marks the directory done for the
# healthcheck (.ready, which Caddy never serves: only 32-hex names), and waits.
#
# It also writes each relay's device list, whether or not subscriptions are
# on (below), into .lists, which only Caddy's internal listener serves.
#
# The files of a token no device has any more go first: a deleted device's,
# or every one after a rotated key. The rest stay served while they are
# written again, each to a new file renamed over the old, so a device's URL
# never answers 404 meanwhile, and a run stopped short, by a full volume or
# otherwise, leaves the last files served.
set -eu
# shellcheck source=relays.sh
. /task/relays.sh
out=/sub
# What a run stopped short left behind.
rm -f "$out/.ready" "$out/.full" "$out/.tokens" "$out/.keep" "$out/.signed" "$out/.routing.new" "$out"/*.new
if [ "${SUBSCRIPTION:-false}" = true ]; then
  key=$(cat /run/secrets/subscription_key)
  while read -r id _ || [ -n "${id:-}" ]; do
    case $id in '' | '#'*) continue ;; esac
    echo "$(printf '%s:%s' "$key" "$id" | sha256sum | cut -c1-32) $id"
  done </run/secrets/vless_clients >"$out/.tokens"
  # A decoy beside them, with no links, for cdn-check to fetch through each
  # CDN: named from the key, so no one else can ask for it, and holding the
  # rest of that hash, so cdn-check tells it from a site that answers any
  # path, as an app behind it (cover) may.
  decoy=$(printf '%s:cdn-check' "$key" | sha256sum)
  { cut -c1-32 "$out/.tokens"; echo "$decoy" | cut -c1-32; } >"$out/.keep"
  # shellcheck disable=SC2010 # the names are ours: 32 hex characters and a suffix
  ls "$out" | grep -vFf "$out/.keep" | while read -r f; do rm -f "$out/$f"; done
  # With subscription_signing_key, each config goes out in an envelope signed
  # for its token (the xray image's subscription-sign), all issued at
  # subscription_issued when an authority sets it, one time for every server
  # of a group, or now.
  issued=${SUBSCRIPTION_ISSUED:-0}
  [ "$issued" -gt 0 ] 2>/dev/null || issued=$(date +%s)
  n=0
  while read -r token id; do
    sh /task/client-config.sh --full "$id" >"$out/.full"
    grep -E '^(vless|hysteria2)://' "$out/.full" | base64 -w 0 >"$out/$token.new"
    # The same links for an app on Apple's network stack (Caddyfile: by its
    # User-Agent), whose own hello is Safari's: fp=safari, so the device's
    # TLS hello matches the platform its TCP comes from.
    grep -E '^(vless|hysteria2)://' "$out/.full" | sed 's/&fp=chrome&/\&fp=safari\&/g' | base64 -w 0 >"$out/$token.apple.new"
    # The config: the lines from its opening brace to its closing one, each
    # alone on its line, as client-config prints it.
    sed -n '/^{$/,/^}$/p' "$out/.full" >"$out/$token.json.new"
    if [ -s /run/secrets/subscription_signing_key ]; then
      # A key that signs nothing stops the service, rather than serve a
      # config unsigned or empty; its error names the key's file, not a token.
      /opt/xray/xray-entrypoint subscription-sign /run/secrets/subscription_signing_key "$token" "$issued" \
        <"$out/$token.json.new" >"$out/.signed" || exit 1
      mv "$out/.signed" "$out/$token.json.new"
    fi
    mv "$out/$token.new" "$out/$token"
    mv "$out/$token.apple.new" "$out/$token.apple"
    mv "$out/$token.json.new" "$out/$token.json"
    n=$((n + 1))
  done <"$out/.tokens"
  echo "$decoy" | cut -c33-64 >"$out/decoy.new"
  mv "$out/decoy.new" "$out/$(echo "$decoy" | cut -c1-32)"
  rm -f "$out/.full" "$out/.tokens" "$out/.keep" "$out/.signed"
  # happ_routing: Happ's routing profile, base64-encoded for its routing
  # header, which Caddy sends with every subscription while this file is
  # there (a dotfile, never served itself). Its lines are joined: JSON keeps
  # no meaning in them.
  case $(printf '%s' "${HAPP_ROUTING:-none}" | tr -d '\r\n') in
  none | '') rm -f "$out/.routing" ;;
  '{'*'}')
    printf '%s' "$HAPP_ROUTING" | tr -d '\r\n' | base64 -w 0 >"$out/.routing.new"
    mv "$out/.routing.new" "$out/.routing" ;;
  *) echo "happ_routing is not a JSON object: no routing profile sent" >&2; rm -f "$out/.routing" ;;
  esac
  echo "subscription: ${n} device(s)"
else
  # The relays' lists stay, written again below: one gone even for a moment
  # answers 404, which tells a relay these servers no longer list it.
  find "$out" -mindepth 1 ! -path "$out/.lists" ! -path "$out/.lists/*" -delete
  echo "subscription: off"
fi

# Each relay/1 line's device list (relays), which the relay fetches every
# minute through its tunnel from list.sub.dotdash.internal/<list token>, and
# Xray hands to Caddy's internal listener for relays' users alone
# (xray.json.tmpl, caddy/Caddyfile). The list token is the first 32 hex
# characters of sha256("<relay id>:list"), the id the image derives for the
# relay from relay_seed (relay-id). A list holds every device, by its id at
# relays (at_relay, relays.sh), which no server admits, never its own, and its
# pseudonym (relays.sh), never its name, with the first 12 hex characters of
# its subscription token while subscriptions are on, by which the relay routes
# the device's subscription here, and the relays that go through this one,
# which relay_flags names ("<relay> via=<this relay>"), so it lets them in.
# No other relay's id: a seized relay holds none that would let it in here
# once its own line goes.
#
#   # dotdash relay list v1
#   <id at relays> [<pseudonym> [<first 12 hex of its subscription token>]]
#   <id> relay-<a relay that goes through this one>
#
# A device with no name is named by the first 8 hex of its id's sha256 where
# a prefix follows, which needs a name before it. Kinds stay off: the relay
# makes no links. In a dotdir, which the public site never serves.
lists=$out/.lists
mkdir -p "$lists"
rm -f "$lists"/*.new
relays=$(printf '%s\n' "${RELAYS:-}" | awk '$1 == "relay/1" && NF >= 8 { print $2, $3 }' | while read -r name nonce; do
  # The lists health check names a malformed line; Xray refuses it too.
  id=$(/opt/xray/xray-entrypoint relay-id /run/secrets/relay_seed "$name" "$nonce" 2>/dev/null) ||
    { echo "subscription: no list for the relay/1 line of $name, whose name or nonce is malformed" >&2; continue; }
  echo "$id $name $(printf '%s:list' "$id" | sha256sum | cut -c1-32)"
done)
key=
[ "${SUBSCRIPTION:-false}" != true ] || key=$(cat /run/secrets/subscription_key)
devices=$(while read -r id name _ || [ -n "${id:-}" ]; do
  case $id in '' | '#'*) continue ;; esac
  [ -z "${name:-}" ] || name=$(pseudonym "$name")
  if [ -z "$key" ]; then echo "$(at_relay "$id")${name:+ $name}"; continue; fi
  [ -n "${name:-}" ] || name=$(printf '%s' "$id" | sha256sum | cut -c1-8)
  echo "$(at_relay "$id") $name $(printf '%s:%s' "$key" "$id" | sha256sum | cut -c1-12)"
done </run/secrets/vless_clients)
# via=, as "<relay> <a relay that goes through it>" pairs: a malformed word,
# which client-config's check names, and a relay naming itself, go.
via=$(printf '%s\n' "${RELAY_FLAGS:-}" | sed 's/#.*//' | awk '{ for (i = 2; i <= NF; i++) if ($i ~ /^via=[A-Za-z0-9._,-]+$/) {
  n = split(substr($i, 5), v, ","); for (j = 1; j <= n; j++) if (v[j] != "" && v[j] != $1) print v[j], $1 } }')
printf '%s\n' "$relays" | while read -r rid name token; do
  [ -n "$rid" ] || continue
  behind=" $(printf '%s\n' "$via" | awk -v me="$name" '$1 == me { printf "%s ", $2 }')"
  { echo '# dotdash relay list v1'
    printf '%s\n' "$devices" | sed '/^$/d'
    printf '%s\n' "$relays" | awk -v b="$behind" 'NF && index(b, " " $2 " ") { print $1, "relay-" $2 }'
  } >"$lists/$token.new"
  mv "$lists/$token.new" "$lists/$token"
done
# The lists of relays no longer in relays go: their relays drop these
# servers' devices at their next fetch.
for f in "$lists"/*; do
  [ -e "$f" ] || continue
  printf '%s\n' "$relays" | awk -v t="${f##*/}" '$3 == t { k = 1 } END { exit !k }' || rm -f "$f"
done
echo "subscription: $(printf '%s\n' "$relays" | grep -c .) relay list(s)"
: >"$out/.ready"
exec sleep 2147483647
