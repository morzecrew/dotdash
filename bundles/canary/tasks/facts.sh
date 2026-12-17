#!/bin/sh
# This canary's verdict on each target it checks, as JSON, for an authority
# managing several machines: morzer runs it before every fleet publish
# (manifest `published`, refresh: publish). dotdash-manager leaves a relay out
# of devices' links once its canaries get through none of its paths a few
# readings in a row.
#
# It checks nothing itself: the probe service checks every target round
# after round (probe.sh), and this reads the latest of each from the probe
# volume, so it answers in a moment. measured_at is when the target's reading
# began, by this machine's clock. A target with none yet, one older than five
# rounds (check_interval each) and 10 minutes, or one of a line since
# changed, is not read: measured_at null and nothing found, paths {} among
# them, which no manager counts for or against it. One a burst froze is not
# checked again for 3 minutes, and keeps its reading meanwhile.
#
# A target is one machine checked as one group's device, <machine>@<group>:
# a canary/1 line of the targets secret, as the authority renders it, or a
# server's canary-config or a relay's relay-entry prints it. Each one's
# reading goes under targets, by that key; what holds for the canary as a
# whole, checked_at, internet and direct_ms, goes beside.
#
# paths gives each transport, up or not (probe.sh says what up takes):
# stalled the bytes a freeze_url download got before it stopped, stalled_up
# each whose freeze_up_url upload got no answer. cdn gives each CDN in front
# of a relay or a server the same way, by its name, and cdn_why why one failed:
# unreachable, stalled or stalled_up. Devices reach a cdn-only relay by these
# alone.
#
# burst is whether REALITY, through alone, froze after six connections at
# once, at the target's last freeze checks: it then counts as down. Null while
# REALITY fails alone, and with burst_check=false. With REALITY failing,
# blocked_by says what stops it, from this network: its connections frozen
# partway (freeze_url, freeze_up_url: freeze); no TCP connection to the
# server's port at all, a block on its address (ip); a connection, with the
# split hello getting through, a block on its name by SNI (sni); a
# connection, with the split failing too, a block on the TLS or on REALITY
# itself (tls); alone through, frozen by a burst (burst). Null while REALITY
# gets through. reality_split is REALITY with its ClientHello split into TLS
# records. udp is whether the server carries devices' UDP through each
# transport (udp_target answered), ipv6 their IPv6 (ipv6_url fetched).
#
# internet is whether any of control_url's sites answered without dotdash in
# the probe's last round, so a canary whose own network is down is not read
# as its targets blocked; null when control_url is none.
#
# latency_ms gives each path that is up one round trip through it: the
# probe_url GET sent again on the connection the first left open, this
# network's leg, the target's and on to the site, with no handshake, what a
# device that keeps its connections waits; left out for a path whose
# connection did not hold. first_ms is that first fetch, on a new
# connection, its handshakes and all: the one less the other is what
# setting a connection up costs. Both to the millisecond. hop_ms is the
# fastest of 3 plain TCP connects from here to the target's own address and
# port, with no proxy: the network's distance to the entry machine, one for
# all its paths, to the millisecond; left out when none connected. direct_ms
# is the fetch of control_url's first site that answered, without dotdash, on
# a new connection, this network's leg alone, null when none answered or
# control_url is none, to 10 ms (/proc/uptime).
#
# hysteria2_pin is the pin Hysteria2 is checked with (the line's hy2=), or
# none: by it the authority knows this release takes one.
set -euf
str() {
	case $1 in *[[:cntrl:]]*) echo "facts: a value holds a control character" >&2; exit 1 ;; esac
	printf '"%s"' "$(printf '%s' "$1" | sed 's/[\\"]/\\&/g')"
}
fresh=$((5 * ${CHECK_INTERVAL:-60}))
[ "$fresh" -ge 600 ] || fresh=600
now=$(date +%s)

lines=$(awk -f /task/targets.awk /run/secrets/targets)
[ -z "$lines" ] || nc -z -w 2 canary 11000 2>/dev/null || { echo "the canary does not answer: is it running?" >&2; exit 1; }
control_at=0 internet=null direct=null
# shellcheck source=/dev/null # probe.sh's
[ ! -f /probe/control ] || . /probe/control
[ $((now - control_at)) -le "$fresh" ] || internet=null direct=null

objs=''
while read -r i key server address port pbk pin checks; do
	[ -n "$key" ] || continue
	line='' measured_at=0 burst=null paths='' stalled='' stalled_up='' latency='' first='' hop='' udp='' ipv6='' cdn='' cdn_why='' reality_split=null tcp=''
	# shellcheck source=/dev/null # probe.sh's
	[ ! -f "/probe/$key" ] || . "/probe/$key"
	# shellcheck source=/dev/null
	[ ! -f "/probe/$key.heavy" ] || . "/probe/$key.heavy"
	at=$measured_at
	if [ "$line" != "$i $key $server $address $port $pbk $pin $checks" ] || [ $((now - measured_at)) -gt "$fresh" ]; then
		at=null burst=null paths='' stalled='' stalled_up='' latency='' first='' hop='' udp='' ipv6='' cdn='' cdn_why='' reality_split=null
	fi
	case $paths in
	*'"reality": true'*)
		if [ "$burst" = true ]; then
			paths=$(printf '%s' "$paths" | sed 's/"reality": true/"reality": false/')
			# Its times go too.
			latency=$(printf '%s' "$latency" | sed 's/"reality": [0-9]*\(, \)\{0,1\}//; s/, $//')
			first=$(printf '%s' "$first" | sed 's/"reality": [0-9]*\(, \)\{0,1\}//; s/, $//')
		fi
		;;
	*) burst=null ;;
	esac
	blocked_by=null
	case $paths in *'"reality": false'*)
		case "$burst $stalled $stalled_up" in
		true*) blocked_by='"burst"' ;;
		*'"reality"'*) blocked_by='"freeze"' ;;
		*)
			if [ "$tcp" = false ]; then blocked_by='"ip"'
			elif [ "$reality_split" = true ]; then blocked_by='"sni"'
			else blocked_by='"tls"'; fi ;;
		esac ;;
	esac
	[ -z "$hop" ] || hop=", \"hop_ms\": $hop"
	objs="${objs:+$objs, }$(printf '"%s": {"server": %s, "address": %s, "public_key": %s, "measured_at": %s, "paths": {%s}, "cdn": {%s}, "cdn_why": {%s}, "reality_split": %s, "burst": %s, "blocked_by": %s, "udp": {%s}, "ipv6": {%s}, "stalled": {%s}, "stalled_up": [%s], "latency_ms": {%s}, "first_ms": {%s}%s, "hysteria2_pin": %s}' \
		"$key" "$(str "$server")" "$(str "$address")" "$(str "$pbk")" "$at" "$paths" "$cdn" "$cdn_why" "$reality_split" "$burst" "$blocked_by" "$udp" "$ipv6" \
		"$stalled" "$stalled_up" "$latency" "$first" "$hop" "$(str "$pin")")"
done <<EOF
$lines
EOF

# The host's CPU and memory, as counters, for the authority to chart: from
# /proc/stat's first line, in ticks since boot, total (user through steal),
# idle (with iowait), si (softirq) and steal, and cores, its cpuN lines; from
# /proc/meminfo, MemTotal and MemAvailable, in kB. Neither file is namespaced,
# so under Docker they are the host's. Left out, with a word on stderr, when a
# file or a value is missing.
load=$(awk '
  $1 == "cpu" { for (i = 2; i <= 9; i++) c[i - 1] = $i }
  $1 ~ /^cpu[0-9]+$/ { n++ }
  $1 == "MemTotal:" { mt = $2 }
  $1 == "MemAvailable:" { ma = $2 }
  END {
    for (i = 1; i <= 8; i++) { if (c[i] !~ /^[0-9]+$/) exit; t += c[i] }
    if (!n || mt !~ /^[0-9]+$/ || ma !~ /^[0-9]+$/) exit
    printf "{\"cores\": %d, \"cpu\": {\"total\": %.0f, \"idle\": %.0f, \"si\": %.0f, \"steal\": %.0f}, \"mem\": {\"total\": %.0f, \"available\": %.0f}}",
      n, t, c[4] + c[5], c[7], c[8], mt, ma
  }' /proc/stat /proc/meminfo 2>/dev/null) || load=
if [ -n "$load" ]; then load=", \"load\": $load"; else echo "facts: no load this time" >&2; fi
printf '{"checked_at": %s, "internet": %s, "direct_ms": %s, "targets": {%s}%s}\n' "$now" "$internet" "$direct" "$objs" "$load"
