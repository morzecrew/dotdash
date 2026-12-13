#!/bin/sh
# dotdash-client's kill switch: pf rules that let nothing leave this Mac
# around Xray's TUN. With Xray gone (a crash, a restart on a new
# subscription, a stop), its utun, routes and system resolver go too, and the
# Mac's own default route would carry everything around dotdash. These rules
# stop that, and stay while Xray comes and goes. Out of this Mac they pass:
#
#   - lo0, and the TUN, utun99 (templates/config.json.tmpl names it);
#   - whatever Xray sends, in group _dotdash (native/services.yaml): its
#     links to dotdash, bound to the Mac's own interface, and its lookups;
#   - DNS to 100.100.100.100, a mesh VPN's resolver on its own interface,
#     which the names under ts.net go to (native/tun.yaml);
#   - with bypass, what each group it names sends (tailscale: _tailscale,
#     tailscaled's), around dotdash with Xray up or down, as such a daemon
#     binds its sockets to the Mac's interface itself; and for tailscale,
#     whatever goes to the tailnet, 100.64.0.0/10 and fd7a:115c:a1e0::/48;
#   - not DNS, port 53, from anything else: with Xray up the system resolver
#     is on the TUN, and with it down, nothing resolves;
#   - DHCP, and the LAN: the private ranges, link-local and multicast;
#   - nothing else, IPv6 included but for link-local and multicast.
#
# They live in the anchor com.apple/dotdash-client, which Apple's own
# /etc/pf.conf evaluates through its `anchor "com.apple/*"`, and pf is held
# on by an enable token (pfctl -E) kept in $KILLSWITCH_TOKEN.
#
#   run  load the rules, take a token, and hold: launchd's service. With
#        KILLSWITCH=off, as outside the tun profile or with killswitch=off,
#        take them out instead, and hold.
#   off  take the rules out and give the token back, until the next run, at
#        boot or `morzer start`: the killswitch-off task.
#   bypass  the health hook's check of the value: its rule lines, or fail
#        naming the first wrong entry.
#
# Stopping the service leaves the rules, as the Linux client's kill switch
# stays through `morzer stop`: what stops Xray stops this Mac reaching the
# internet. pf forgets them at a reboot, and a stopped installation doesn't
# load them again.
set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
ANCHOR=com.apple/dotdash-client
TUN=utun99
[ "${1:-}" = bypass ] || : "${KILLSWITCH_TOKEN:?}"

# bypass (native/tun.yaml) as "group <gid>" and "tailnet" lines, or - when an
# entry is wrong, which the health hook refuses at config set and which turns
# it all off here: nothing then goes around dotdash.
gid() { # <group name or number>: its gid, or nothing
  case $1 in
  '' | *[!0-9]*) dscl . -read "/Groups/$1" PrimaryGroupID 2>/dev/null | awk '{ print $2 }' ;;
  *) echo "$1" ;;
  esac
}
entries() { # <text>: its entries' lines, or fail naming the first wrong one
  bad() { echo "bypass: not an entry on a Mac: ${kind}${rest:+ ${rest}}${1:+ ($1)}" >&2; exit 1; }
  printf '%s\n' "$1" | sed 's/#.*//' | while read -r kind rest; do
    [ -z "$rest" ] || bad
    case $kind in
    '') ;;
    tailscale)
      g=$(gid _tailscale)
      [ -n "$g" ] || bad "no group _tailscale: create it and run tailscaled in it, as the Mac guide shows"
      echo "group $g" && echo tailnet ;;
    group:*)
      n=${kind#group:}
      case $n in '' | *[!A-Za-z0-9_.-]* | .*) bad ;; esac
      g=$(gid "$n")
      [ -n "$g" ] || bad "no such group"
      case $g in 0 | 12 | 20 | 80) bad "every user's or every admin's processes: name the daemon's own group" ;; esac
      echo "group $g" ;;
    mark:* | uid:* | net:*) bad "Linux only" ;;
    *) bad ;;
    esac
  done
}
bypass=$(entries "${BYPASS-${DOTDASH_CLIENT_PARAM_BYPASS:-}}") || bypass=-

rules() {
  cat <<EOF
pass quick on lo0 all
pass quick on ${TUN} all
pass out quick proto { tcp udp } all group _dotdash
pass out quick all
$(printf '%s\n' "$bypass" | sed -n 's/^group \(.*\)/pass out quick proto { tcp udp } all group \1/p')
$(! printf '%s\n' "$bypass" | grep -qx tailnet || printf '%s\n' 'pass out quick inet to 100.64.0.0/10' 'pass out quick inet6 to fd7a:115c:a1e0::/48')
pass out quick proto { tcp udp } to 100.100.100.100 port 53
block drop out quick proto { tcp udp } to any port 53
pass out quick proto udp from any port 68 to any port 67
pass out quick inet to { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 224.0.0.0/4, 255.255.255.255 }
pass out quick inet6 to { fe80::/10, ff00::/8 }
block drop out quick all
EOF
}

# A token pf still holds: one taken before a restart of this service, kept;
# one from before a reboot, which pf forgot.
held() {
  [ -s "$KILLSWITCH_TOKEN" ] && pfctl -s References 2>/dev/null | grep -qw "$(cat "$KILLSWITCH_TOKEN")"
}

unload() {
  pfctl -q -a "$ANCHOR" -F all 2>/dev/null || true
  if held; then pfctl -q -X "$(cat "$KILLSWITCH_TOKEN")" || true; fi
  rm -f "$KILLSWITCH_TOKEN"
}

case ${1:-} in
run)
  if [ "$bypass" = - ]; then
    echo "killswitch: bypass has a wrong entry, so nothing goes around dotdash" >&2
    bypass=
  fi
  if [ "${KILLSWITCH:-on}" = off ]; then
    unload
    echo "killswitch: off; with Xray gone, traffic leaves around dotdash"
    exec sleep 2147483647
  fi
  # The main ruleset as Apple ships it, so that it evaluates com.apple/*.
  if ! pfctl -s rules 2>/dev/null | grep -qF 'anchor "com.apple/*"'; then
    pfctl -q -f /etc/pf.conf
  fi
  rules | pfctl -q -a "$ANCHOR" -f -
  if ! held; then
    token=$(pfctl -E 2>&1 | awk '/^Token/ { print $3 }')
    [ -n "$token" ] || { echo "killswitch: pfctl -E gave no token" >&2; exit 1; }
    (umask 077 && printf '%s\n' "$token" >"$KILLSWITCH_TOKEN")
  fi
  echo "killswitch: on, in pf's anchor $ANCHOR${bypass:+; around dotdash: $(printf '%s\n' "$bypass" | paste -sd ';' - | sed 's/;/; /g')}"
  # Held, as launchd wants a service to be; its stop leaves the rules.
  exec sleep 2147483647
  ;;
off)
  unload
  echo "killswitch: off until the next boot or morzer start; to keep it off: sudo morzer config set killswitch=off"
  ;;
bypass)
  [ "$bypass" != - ] || exit 1
  [ -z "$bypass" ] || printf '%s\n' "$bypass"
  ;;
*)
  echo "usage: killswitch.sh run|off|bypass" >&2
  exit 2
  ;;
esac
