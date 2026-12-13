#!/bin/sh
# The tun profile's kill switch: with Xray gone (a crash, or a restart on a new
# subscription), its TUN interface and the routes into it go too, and the
# machine's default route would carry everything around dotdash. These rules
# stop that, and stay while Xray comes and goes:
#
#   9000  for each interface that holds a default route, the uplink: a socket
#         bound to it (autoOutboundsInterface binds Xray's) that carries
#         Xray's own mark, 0x2e2d, looks up main as is; any other socket
#         bound to it, main without its default routes, so the networks this
#         machine is on; and what that leaves, table 9007, a dead end;
#   9001  everything else looks up main without its default routes, so it
#         takes TUN's half routes while they are there, and the networks this
#         machine is on, but never the default route;
#   9002  and what that leaves is unreachable.
#
# Xray's outbounds set the mark (templates/config.json.tmpl, and the image on
# a subscription's, compose/tun.yaml), which only a process with CAP_NET_ADMIN
# or CAP_NET_RAW can, where binding to an interface takes none. The dead end
# is a route by the uplink to 192.0.2.1 (2001:db8::1), which nft's table inet
# dotdash refuses: the kernel, finding a bound socket no route, would take its
# destination as on the link and send it there anyway.
#
# And DNS, which 9001 would let reach a resolver on a network the machine is
# on, such as the router DHCP named: nft's table inet dotdash sends DNS (port
# 53, TCP and UDP) to any resolver not on this machine to 192.0.2.53 (or
# 2001:db8::53), a documentation address that TUN's half routes take, where
# Xray answers it with fake addresses; with TUN gone it is unreachable (9002).
# The machine's own DNS (output), from a socket that names its link too, as
# systemd-resolved's do, and what it forwards (prerouting): its containers',
# and a LAN's with gateway on. Xray's own is left as it is: Xray runs in group
# 65531 (compose/tun.yaml). A resolver on this machine (systemd-resolved's
# stub, dns_listen) answers as it is, and what it asks in turn is redirected.
#
# A mesh VPN's own resolver, 100.100.100.100 (and fd7a:115c:a1e0::53), is
# left as it is, so its names (ts.net) resolve: the VPN routes it to its own
# interface. Where the VPN holds all of the machine's DNS, every name is then
# answered by it, really, not with fake addresses.
#
# And a mesh VPN's own traffic, which Tailscale marks 0x80000 (mask 0xff0000)
# and sends to main from its rule 5210, before 9000 to 9002, so that with TUN
# gone its default route would carry it:
#
#   98    a packet with that mark looks up main without its default routes,
#         so it takes TUN's half routes, and the networks this machine is on;
#   99    and what that leaves is unreachable, as 9002.
#
# So the VPN goes through dotdash, its peers relayed, and stops while Xray is
# down; going around dotdash is a bypass of its own.
#
# With bypass, what it names goes around dotdash, out of the machine's own
# network, with Xray up or down: a socket mark (Tailscale's, for tailscale),
# a user's processes, or a destination. Before every mesh VPN's own rules
# (Tailscale's from 5210, NetBird's from 105):
#
#   90    a connection to a fake address (198.18.0.0/15), which a name looked
#         up through Xray's DNS gets, goes on at 9001, into TUN;
#   91    so does DNS, sent to 192.0.2.53 (2001:db8::53) by the table below:
#         a bypassed service's names still resolve through dotdash;
#   92    each entry looks up 9006, main's routes but TUN's;
#   93    a reply to a connection that left outside TUN looks up 9006 too;
#   97    and finding none there, it is unreachable, never into TUN.
#
# 93 is for the reverse-path filter: with TUN gone, rp_filter (loose too)
# finds no way back to a reply's sender and drops it. nft's table inet
# dotdash_bypass marks each connection that leaves other than by TUN (ct
# mark bit 0x20000000), and its replies get the bit in their packet mark,
# which rp_filter reads where the uplink has src_valid_mark=1.
#
# And, with inbound_ports, replies to TCP connections from off the machine's
# networks, such as SSH its router forwards, which 9001 would send into TUN:
# nft's table ip dotdash_inbound marks a connection (ct mark bit 0x10000000)
# as it opens, in on an interface 9000 names, to a listed port on this
# machine (after any DNAT). Its replies, while their port is still listed,
# get the bit in their packet mark in a route chain, which routes them again:
#
#   8994  a packet with the bit looks up 9005, the routes main holds for 9000's
#         interfaces, TUN's never;
#   8995  and finding none there, it is unreachable, never on to 9000-9002.
#
# Nothing else gets the bit, and the route chain takes it off any other
# packet: not a connection this machine opens, whatever its port, user or
# process; not one in through TUN, lo or a container's bridge; not IPv6. A
# port taken off the list stops its open connections' replies too. The bit on
# a marked connection's packets in lets them past a strict rp_filter where
# the interface has src_valid_mark=1. While Xray is down, the kernel finds a
# reply no route (9002) before nft sees it, unless its socket took the bit
# from its SYN (net.ipv4.tcp_fwmark_accept=1).
#
# A LAN device's traffic, with gateway on, takes the same path. `run` puts
# back what is missing every 5 s, and the interface rules, 9005 and the
# uplinks nft marks connections from follow the default routes as they change
# (another network, a reconnect). The rules stay when the service stops, so
# an update, a restart or `morzer stop` never opens the machine: `clean`,
# which the base files run as this service (compose/compose.yaml), takes them
# out once the tun profile is left, and `run` does with KILLSWITCH=off
# (killswitch=off), as `boot` does then, keeping only the DNS table, and that
# only while TUN is up. From a reboot, `boot`, a boot step
# on the host itself (manifest `boot`), puts them back before the network
# comes up, and the service keeps them once Docker starts it. `off`, the
# killswitch-off task, takes them out until the service runs again, which
# puts them back within 5 s unless `morzer stop` stopped it first. By hand,
# as root: every rule at 9000; ip rule del pref 9001;
# ip rule del pref 9002; ip rule del pref 98; ip rule del pref 99; ip route
# flush table 9007 (and the same with ip -6); nft delete table inet
# dotdash; and with inbound_ports, nft delete table ip dotdash_inbound; ip
# rule del pref 8994; ip rule del pref 8995; ip route flush table 9005; and
# with bypass, every rule at 90, 91, 92, 93 and 97, nft delete table inet
# dotdash_bypass, and ip route flush table 9006.
set -eu

# IPv6's rules too where the kernel has IPv6.
fams=-4
[ ! -e /proc/net/if_inet6 ] || fams="-4 -6"

dns='table inet dotdash {
	chain output {
		type nat hook output priority dstnat; policy accept;
		meta skgid 65531 return
		fib daddr type local return
		ip daddr 100.100.100.100 return
		ip6 daddr fd7a:115c:a1e0::53 return
		meta l4proto { tcp, udp } th dport 53 dnat ip to 192.0.2.53
		meta l4proto { tcp, udp } th dport 53 dnat ip6 to 2001:db8::53
	}
	chain prerouting {
		type nat hook prerouting priority dstnat; policy accept;
		fib daddr type local return
		ip daddr 100.100.100.100 return
		ip6 daddr fd7a:115c:a1e0::53 return
		meta l4proto { tcp, udp } th dport 53 dnat ip to 192.0.2.53
		meta l4proto { tcp, udp } th dport 53 dnat ip6 to 2001:db8::53
	}
	chain deadend {
		type filter hook output priority filter; policy accept;
		rt ip nexthop 192.0.2.1 reject with icmpx host-unreachable
		rt ip6 nexthop 2001:db8::1 reject with icmpx host-unreachable
	}
}'
# Xray's own mark (9000), and the dead end's next hop per family (sync).
xray=0x2e2d

# inbound_ports (compose/tun.yaml), as nft's list; anything but ports turns it off.
ports=$(printf '%s' "${INBOUND_PORTS:-}" | tr , ' ')
for p in $ports; do
	case $p in 0* | *[!0-9]* | ??????*) p=0 ;; esac
	[ "$p" -ge 1 ] && [ "$p" -le 65535 ] && continue
	echo "killswitch: inbound_ports is not ports from 1 to 65535: ${INBOUND_PORTS}; inbound replies off" >&2
	ports= && break
done
# shellcheck disable=SC2086 # a list
ports=$(printf '%s\n' $ports | sort -un | paste -sd , -)
m=0x10000000

# bypass (compose/tun.yaml) as "<family> <selector>" lines for ip rule, or -
# when an entry is wrong, which the health hook refuses at config set and
# which turns it all off here: nothing then goes around dotdash.
num() { # <word>: whether it is a number below 2^32, decimal or 0x hex
	case $1 in
	0x*) case ${1#0x} in '' | *[!0-9a-fA-F]* | ?????????*) return 1 ;; esac ;;
	'' | 0?* | *[!0-9]* | ???????????*) return 1 ;;
	esac
	[ $(($1)) -le 4294967295 ]
}
entries() { # <text>: its entries' rule lines, or fail naming the first wrong one
	bad() { echo "bypass: not an entry: ${kind}${rest:+ ${rest}}${1:+ ($1)}" >&2; exit 1; }
	printf '%s\n' "$1" | sed 's/#.*//' | while read -r kind rest; do
		case $kind in
		'') ;;
		tailscale)
			[ -z "$rest" ] || bad
			echo "-4 fwmark 0x80000/0xff0000" && echo "-6 fwmark 0x80000/0xff0000" ;;
		mark:*)
			v=${kind#mark:} mask=0xffffffff
			case $v in */*) mask=${v#*/} v=${v%%/*} ;; esac
			{ [ -z "$rest" ] && num "$v" && num "$mask"; } || bad
			{ [ $((v)) -ne 0 ] && [ $((v & mask)) -eq $((v)) ]; } || bad "a mark of 0, or outside its mask, matches unmarked traffic"
			echo "-4 fwmark $v/$mask" && echo "-6 fwmark $v/$mask" ;;
		uid:*)
			u=${kind#uid:}
			from=${u%-*} to=${u#*-}
			{ [ -z "$rest" ] && num "$from" && num "$to" && [ "$from" = "${from#0x}" ] && [ "$to" = "${to#0x}" ] &&
				[ "$from" -le "$to" ] && [ "$to" -le 4294967294 ]; } || bad
			[ "$from" -ge 1 ] || bad "uid 0 is every root process: name the service's own user"
			echo "-4 uidrange $from-$to" && echo "-6 uidrange $from-$to" ;;
		net:*)
			c=${kind#net:} fam=-4
			case $c in *:*) fam=-6 ;; esac
			case $c in '' | */ | */0 | */*/* | *[!0-9a-fA-F.:/]*) bad ;; esac
			case $rest in
			'') echo "$fam to $c" ;;
			port\ *)
				for p in $(echo "${rest#port }" | tr , ' '); do
					case $p in '' | 0* | *[!0-9]* | ??????*) bad ;; esac
					[ "$p" -le 65535 ] || bad
					echo "$fam to $c dport $p"
				done ;;
			*) bad ;;
			esac ;;
		group:*) bad "a Mac's; on Linux, uid: or mark:" ;;
		*) bad ;;
		esac
	done
}
bypass=$(entries "${BYPASS-${DOTDASH_CLIENT_PARAM_BYPASS:-}}") || bypass=-
# The rules around() last placed, per family: the container's root is read-only.
placed4= placed6=
replies='table inet dotdash_bypass {
	chain postrouting {
		type filter hook postrouting priority mangle; policy accept;
		ct state new oifname != "Meta" ct mark set ct mark | 0x20000000
	}
	chain prerouting {
		type filter hook prerouting priority mangle; policy accept;
		ct direction reply ct mark & 0x20000000 == 0x20000000 meta mark set meta mark | 0x20000000
	}
}'

inbound() { # <uplink...>: the inbound table, marking connections in on those
	up=
	[ $# = 0 ] || up="elements = { $(printf '"%s"\n' "$@" | paste -sd , -) }; "
	echo "table ip dotdash_inbound {
	set ports { type inet_service; elements = { ${ports} }; }
	set uplinks { type ifname; ${up}}
	chain prerouting {
		type filter hook prerouting priority filter; policy accept;
		ct state new ct direction original iifname @uplinks fib daddr type local tcp dport @ports ct mark set ct mark | $m
		ct direction original ct mark & $m == $m tcp dport @ports meta mark set meta mark | $m
	}
	chain output {
		type route hook output priority mangle; policy accept;
		ct direction reply ct mark & $m == $m tcp sport @ports meta mark set meta mark | $m accept
		meta mark & $m == $m meta mark set meta mark & 0xefffffff
	}
}"
}

noinbound() { # what inbound_ports puts in, nft's marks first
	nft delete table ip dotdash_inbound 2>/dev/null || true
	del 8994 8995
	ip -4 route flush table 9005 2>/dev/null || true
}

del() { # <pref...>: every rule at each pref, both families
	for fam in $fams; do
		for pref in "$@"; do
			while ip "$fam" rule del pref "$pref" 2>/dev/null; do :; done
		done
	done
}

off() {
	noinbound
	# 8996 to 8999: DNS rules a build before nft's table added.
	del 90 91 92 93 97 98 99 8996 8997 8998 8999 9000 9001 9002
	placed4= placed6=
	nft delete table inet dotdash_bypass 2>/dev/null || true
	for fam in $fams; do
		for table in 9002 9003 9004 9006 9007; do
			ip "$fam" route flush table "$table" 2>/dev/null || true
		done
	done
	nft delete table inet dotdash 2>/dev/null || true
}

rule() { # <pref> <selector...>: the rule at pref, unless one is there
	ip "$fam" rule show pref "$1" | grep -q . || ip "$fam" rule add pref "$@"
}

sync() { # 9000's rules, three per interface that holds a default route, and 9007's way into the dead end by each
	for fam in $fams; do
		want=$(ip "$fam" route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | grep -vx Meta | sort -u)
		[ "$fam" = -6 ] || uplinks=$want
		dead=192.0.2.1
		[ "$fam" = -4 ] || dead=2001:db8::1
		# shellcheck disable=SC2086 # a list
		if [ -z "$want" ]; then
			ip "$fam" route flush table 9007 2>/dev/null || true
		elif [ "$(ip "$fam" route show table 9007 2>/dev/null | grep -o ' dev [^ ]*' | sort -u)" != "$(printf ' dev %s\n' $want)" ]; then
			# shellcheck disable=SC2046 # its words
			ip "$fam" route replace default table 9007 $(printf "nexthop via $dead dev %s onlink " $want) || true
		fi
		rules=$(ip "$fam" rule show pref 9000)
		for dev in $({ printf '%s\n' "$rules" | sed -n 's/.* oif \([^ ]*\).*/\1/p'; printf '%s\n' "$want"; } | sort -u); do
			# Its three in this order, or taken out and put back so: some of
			# them, or an older build's one by the interface alone.
			got=$(printf '%s\n' "$rules" | grep " oif $dev " | sed -e "s/.* fwmark $xray .*/m/" \
				-e 's/.* suppress_prefixlength 0.*/n/' -e 's/.* lookup 9007.*/d/' | tr -d '\n')
			up=$(echo "$want" | grep -x "$dev" || true)
			[ -z "$up" ] || [ "$got" != mnd ] || continue
			while ip "$fam" rule del pref 9000 oif "$dev" 2>/dev/null; do :; done
			[ -n "$up" ] || continue
			ip "$fam" rule add pref 9000 fwmark "$xray" oif "$dev" lookup main
			ip "$fam" rule add pref 9000 oif "$dev" lookup main suppress_prefixlength 0
			ip "$fam" rule add pref 9000 oif "$dev" lookup 9007
		done
	done
}

around() { # bypass: 9006, and the rules that look it up, as they were placed
	nft list table inet dotdash_bypass >/dev/null 2>&1 || printf '%s\n' "${replies}" | nft -f - || true
	for fam in $fams; do
		routes=$(ip "$fam" route show table main | grep -v ' dev Meta\( \|$\)' | sed 's/ linkdown//' || true)
		if [ "$routes" != "$(ip "$fam" route show table 9006 2>/dev/null)" ]; then
			ip "$fam" route flush table 9006 2>/dev/null || true
			# shellcheck disable=SC2086 # a route's words
			echo "$routes" | while read -r route; do
				[ -z "$route" ] || ip "$fam" route replace $route table 9006 || true
			done
		fi
		if [ "$fam" = -4 ]; then
			rule 90 to 198.18.0.0/15 goto 9001
			rule 91 to 192.0.2.53 goto 9001
			rule 93 fwmark 0x20000000/0x20000000 lookup 9006
		else
			rule 91 to 2001:db8::53 goto 9001
		fi
		want=$(printf '%s\n' "$bypass" | sed -n "s/^$fam //p")
		[ -n "$want" ] || continue
		# Placed again when one is gone, not when ip refused one.
		have=$(ip "$fam" rule show pref 92; ip "$fam" rule show pref 97)
		last=$placed4
		[ "$fam" = -4 ] || last=$placed6
		[ -z "$have" ] || [ "$have" != "$last" ] || continue
		for pref in 92 97; do
			while ip "$fam" rule del pref "$pref" 2>/dev/null; do :; done
		done
		# shellcheck disable=SC2086 # a selector's words
		echo "$want" | while read -r sel; do
			ip "$fam" rule add pref 97 $sel unreachable || true
			ip "$fam" rule add pref 92 $sel lookup 9006 || true
		done
		have=$(ip "$fam" rule show pref 92; ip "$fam" rule show pref 97)
		if [ "$fam" = -4 ]; then placed4=$have; else placed6=$have; fi
	done
}

on() { # what is missing, in the order that leaves Xray's own connections working
	sync
	for fam in $fams; do
		rule 9001 lookup main suppress_prefixlength 0
		ip "$fam" route replace unreachable default table 9002
		rule 9002 lookup 9002
		rule 98 fwmark 0x80000/0xff0000 lookup main suppress_prefixlength 0
		rule 99 fwmark 0x80000/0xff0000 lookup 9002
	done
	[ -z "$bypass" ] || around
	# A table nft refuses leaves the rules in place, and the health check says so.
	nft list table inet dotdash >/dev/null 2>&1 || printf '%s\n' "${dns}" | nft -f - || true
	[ -n "$ports" ] || return 0
	# inbound_ports: 9005 and 8995 before nft marks anything. A route 9005
	# refuses is left out, and its replies unreachable.
	# shellcheck disable=SC2086 # a list
	routes=$(ip -4 route show table main | grep -E " dev ($(echo $uplinks | tr ' ' '|'))( |\$)" || true)
	if [ "$routes" != "$(ip -4 route show table 9005 2>/dev/null)" ]; then
		ip -4 route flush table 9005 2>/dev/null || true
		# shellcheck disable=SC2086 # a route's words
		echo "$routes" | sed 's/ linkdown//' | while read -r route; do
			[ -z "$route" ] || ip -4 route replace $route table 9005 || true
		done
	fi
	fam=-4
	rule 8995 fwmark $m/$m unreachable
	rule 8994 fwmark $m/$m lookup 9005
	# shellcheck disable=SC2086 # a list
	table=$(inbound $uplinks)
	if [ "$table" != "${loaded:-}" ] || ! nft list table ip dotdash_inbound >/dev/null 2>&1; then
		printf 'table ip dotdash_inbound {}\ndelete table ip dotdash_inbound\n%s\n' "$table" | nft -f - && loaded=$table || loaded=
	fi
}

trap 'exit 0' TERM INT
case ${1:-run} in
clean)
	off
	echo "killswitch: off; not under the tun profile"
	while :; do
		sleep 3600 &
		wait $! || true
	done
	;;
boot)
	if [ "${DOTDASH_CLIENT_PARAM_KILLSWITCH:-on}" = off ]; then
		off
		echo "killswitch: off from boot (killswitch=off)"
		exit 0
	fi
	# On the host, before its network: systemd-networkd deletes the routing
	# rules it did not add when it starts (ManageForeignRoutingPolicyRules),
	# so this drop-in keeps them, read by the networkd this boot starts. Then
	# the rules, and the DNS table where the host has nft; inbound_ports waits
	# for the service, as it needs the uplinks.
	keep=/etc/systemd/networkd.conf.d/50-dotdash-client-keep-rules.conf
	[ -e "$keep" ] || { mkdir -p "${keep%/*}" && printf '[Network]\nManageForeignRoutingPolicyRules=no\n' >"$keep"; } ||
		echo "killswitch: could not write $keep: systemd-networkd may delete the rules when it starts" >&2
	command -v nft >/dev/null ||
		echo "killswitch: no nft on this host: until the service starts, DNS reaches the LAN's resolvers, and nothing refuses table 9007's dead end" >&2
	ports= bypass=
	on
	echo "killswitch: on from boot, until the service keeps it"
	;;
run)
	if [ "${KILLSWITCH:-on}" = off ]; then
		# The routing rules out; DNS still into TUN while it is up, and to
		# the network's resolvers while it is down, as a Mac's is.
		off
		echo "killswitch: off (killswitch=off); with Xray gone, traffic and DNS leave around dotdash"
		# An older build's table, left by its service, replaced in one go.
		! ip link show Meta >/dev/null 2>&1 ||
			printf 'table inet dotdash {}\ndelete table inet dotdash\n%s\n' "${dns}" | nft -f - || true
		while :; do
			if ip link show Meta >/dev/null 2>&1; then
				nft list table inet dotdash >/dev/null 2>&1 || printf '%s\n' "${dns}" | nft -f - || true
			else
				nft delete table inet dotdash 2>/dev/null || true
			fi
			sleep 5 &
			wait $! || true
		done
	fi
	echo "killswitch: on; nothing leaves around TUN but Xray's own connections"
	# An older build's table, left by its service, replaced in one go.
	printf 'table inet dotdash {}\ndelete table inet dotdash\n%s\n' "${dns}" | nft -f - || true
	del 8996 8997 8998 8999 # as in off
	# bypass as it is now, what it was before taken out.
	del 90 91 92 93 97
	nft delete table inet dotdash_bypass 2>/dev/null || true
	if [ "$bypass" = - ]; then
		echo "killswitch: bypass has a wrong entry, so nothing goes around dotdash" >&2
		bypass=
	elif [ -n "$bypass" ]; then
		echo "killswitch: around dotdash: $(printf '%s\n' "$bypass" | sed -n 's/^-4 //p' | paste -sd ';' - | sed 's/;/; /g')"
	fi
	if [ -n "$ports" ]; then
		echo "killswitch: replies to TCP connections in on ports $ports leave by the uplink"
	else
		noinbound
	fi
	while :; do
		on
		sleep 5 &
		wait $! || true
	done
	;;
off)
	# The killswitch-off task, and on Linux the way out when Xray can't start
	# and so no apply can finish: after `morzer stop`, run on the host from
	# the release (/opt/dotdash-client/current/killswitch/killswitch.sh off),
	# since morzer runs no task while the client is stopped.
	off
	echo "killswitch: off until the killswitch service runs again, which puts it back within 5 s unless sudo morzer stop stopped it; to keep it off: sudo morzer config set killswitch=off"
	;;
bypass)
	# The health hook's check of the value, on the host: its rule lines.
	[ "$bypass" != - ] || exit 1
	[ -z "$bypass" ] || printf '%s\n' "$bypass"
	;;
*) echo "killswitch.sh [run|clean|boot|off|bypass]" >&2; exit 2 ;;
esac
