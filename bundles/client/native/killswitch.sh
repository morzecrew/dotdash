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
#
# Stopping the service leaves the rules, as the Linux client's kill switch
# stays through `morzer stop`: what stops Xray stops this Mac reaching the
# internet. pf forgets them at a reboot, and a stopped installation doesn't
# load them again.
set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
ANCHOR=com.apple/dotdash-client
TUN=utun99
: "${KILLSWITCH_TOKEN:?}"

rules() {
  cat <<EOF
pass quick on lo0 all
pass quick on ${TUN} all
pass out quick proto { tcp udp } all group _dotdash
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
  echo "killswitch: on, in pf's anchor $ANCHOR"
  # Held, as launchd wants a service to be; its stop leaves the rules.
  exec sleep 2147483647
  ;;
off)
  unload
  echo "killswitch: off until the next boot or morzer start; to keep it off: sudo morzer config set killswitch=off"
  ;;
*)
  echo "usage: killswitch.sh run|off" >&2
  exit 2
  ;;
esac
