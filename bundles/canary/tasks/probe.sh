#!/bin/sh
# The canary's checks of every target it checks, round after round, in the
# probe service, for the facts task (facts.sh): it reads the latest of each
# from the probe volume in a moment, rather than running them for a minute.
# A round starts every check_interval seconds (300), or once the last one
# ends, when that ran longer, with the targets secret read again: targets
# four at a time, each one's transports in a random order with up to 3
# seconds between them, so no two rounds look alike on the wire. A round with
# the canary not answering waits for it: it would read the canary
# restarting, not its targets.
#
# A path is up when a fetch of probe_url through it succeeds in up to three
# tries, as hooks/healthy checks, and the freeze checks did not find it
# frozen. That fetch is on a new connection, its handshakes and all (first);
# the same GET again on the connection it kept (fetch -again) is a round
# trip with none, what a device that keeps its connections waits (latency). Those cost far more, so they run on a target's paths that are up
# every freeze_interval seconds (3600), and in its first round. A network's
# DPI may freeze a connection to a hosting address abroad after its first
# 16-20 KB, leaving it open and silent; probe_url's fetch is too small to
# reach that, so a frozen path would still read as up. freeze_url is past it
# (64 KB). A download that stops partway, with no byte for 8 seconds, cut, or
# not done in 40, twice running, makes the path down, and stalled gives the
# bytes it got. One that gets no byte at all says nothing of a freeze
# (freeze_url's own host may be down) and leaves the path up. freeze_up_url
# is the same the other way, for a network that counts what a device sends:
# a 64 KB upload that gets no answer for 8 seconds, twice running, makes the
# path down, named in stalled_up. One that fails sooner (refused, an error
# page) says nothing of a freeze. Both go through the path's probe inbound by
# the Xray image's fetch, which checks an https URL's certificate. What they
# found holds in the rounds between, for each path still up.
#
# Each CDN in front of a relay or a server (its line's cdn=, then door=), by its name, a
# door's path left off, gets the checks a path gets, freeze checks included,
# through the probe inbound for it, which goes out through the CDN as a
# device's CDN link does, every cdn_interval seconds (3600) and in its first
# round: a rented CDN bills what crosses it, where the direct paths cost the
# canary's own line alone. What they found holds in the rounds between. One
# that fails says why: no fetch got through (unreachable), or a download or
# an upload stopped partway (stalled, stalled_up).
#
# Each round also asks udp_target over UDP through each transport, fetches
# ipv6_url through each, tries REALITY with its ClientHello split into TLS
# records, and fetches control_url's sites directly (facts.sh says what each
# tells). It times a plain TCP connect to each target's own address and port,
# directly, the fastest of 3 (hop): the handshake alone, closed with nothing
# sent, which the machine's Xray logs at log_level info or debug alone, as it
# does any stranger's.
#
# Each target's latest goes to /probe/<key> as shell assignments, written
# whole, which facts.sh reads: the line it was checked by, when (measured_at)
# and each check's result, built here of the check names and numbers alone
# (targets.awk holds a CDN's name to letters, digits, dots and dashes), never
# a quote of its own. What its freeze checks found, when they ran, and its
# burst go to /probe/<key>.heavy; control_url's answer to /probe/control. The
# volume is in memory, and emptied at every start: a restart, on a parameter
# or the targets changing, starts every reading over.
set -uf
: "${PROBE_URL:?}"
every=${CHECK_INTERVAL:-60}
freeze_every=${FREEZE_INTERVAL:-600}
cdn_every=${CDN_INTERVAL:-3600}
freeze_url=${FREEZE_URL:-none}
[ "$freeze_url" != none ] || freeze_url=
case $freeze_url in '' | http://* | https://*) ;; *) echo "freeze_url must be http:// or https://, not '$freeze_url'" >&2; exit 2 ;; esac
freeze_up_url=${FREEZE_UP_URL:-none}
[ "$freeze_up_url" != none ] || freeze_up_url=
case $freeze_up_url in '' | http://* | https://*) ;; *) echo "freeze_up_url must be http:// or https://, not '$freeze_up_url'" >&2; exit 2 ;; esac
# A network that freezes a device for a burst drops everything TCP between
# them for about 2 minutes (dotdash-lab, f3): a target the burst froze is not
# checked again for 3, so this canary does not read its own burst as a block.
cool=180

# %.0f, not %d: busybox awk's %d is 32 bits, which uptime in milliseconds
# outgrows after 25 days.
now_ms() { awk '{ printf "%.0f\n", $1 * 1000 }' /proc/uptime; }
rand() { od -An -N2 -tu2 /dev/urandom | tr -d ' '; }
answers() { nc -z -w 2 canary 11000 2>/dev/null; }
keep() { cat >"$1.new" && mv "$1.new" "$1"; } # <file>: stdin into it, whole
# Each check goes through the canary service's inbound for it, by its port
# (targets.awk), on the project's network.
up() { # <port> [url]: prints the milliseconds of the fetch that succeeded, then of the same GET again on its connection, when that came
	for try in 1 2 3; do
		# "<bytes> <ms> [<again ms>]", timed by fetch itself, its own start left out.
		if out=$(/opt/xray/xray-entrypoint fetch -proxy "http://canary:$1" -again -timeout 7s -read-timeout 7s \
			"${2:-$PROBE_URL}" 2>/dev/null); then
			echo "${out#* }"
			return 0
		fi
		[ "$try" = 3 ] || sleep 2
	done
	return 1
}
# fetch prints "<bytes> <ms>" and exits 0 for a whole body, 1 for no byte of
# one, 3 for some bytes, then cut, nothing for -read-timeout, or -timeout.
frozen() { # <port>: prints the bytes and succeeds when freeze_url stops partway twice
	for try in 1 2; do
		rc=0
		got=$(/opt/xray/xray-entrypoint fetch -proxy "http://canary:$1" -read-timeout 8s -timeout 40s "$freeze_url" 2>/dev/null) || rc=$?
		[ "$rc" = 3 ] || return 1
		[ "$try" = 2 ] || sleep 1
	done
	echo "${got% *}"
}
udp_ok() { # <port>: a DNS question sent over UDP to it (a transport's UDP inbound, to udp_target) gets an answer
	for try in 1 2; do
		# example.com, type A, with recursion: 29 bytes, in octal for busybox's printf.
		n=$(printf '\022\064\001\000\000\001\000\000\000\000\000\000\007example\003com\000\000\001\000\001' |
			nc -u -w 5 canary "$1" 2>/dev/null | wc -c)
		[ "$(echo "$n" | tr -d ' ')" -le 12 ] || return 0
		[ "$try" = 2 ] || sleep 1
	done
	return 1
}
frozen_up() { # <port>: succeeds when a 64 KB upload to freeze_up_url gets no answer for 8 seconds, twice
	for try in 1 2; do
		# -read-timeout times a write that blocks as well as the wait for the answer.
		out=$(/opt/xray/xray-entrypoint fetch -proxy "http://canary:$1" -upload 65536 -read-timeout 8s -timeout 40s \
			"$freeze_up_url" 2>/dev/null) && return 1
		[ "${out#* }" -ge 8000 ] || return 1
		[ "$try" = 2 ] || sleep 1
	done
}
# froze, what the freeze checks found, a word per check: <check>=<bytes> for
# a download that stopped partway, <check>=up for an upload unanswered.
freeze() { # <check> <port>: adds what the freeze checks find of it to froze
	if [ -n "$freeze_url" ] && got=$(frozen "$2"); then froze="$froze$1=$got "
	elif [ -n "$freeze_up_url" ] && frozen_up "$2"; then froze="$froze$1=up "; fi
}
found() { case $froze in *" $1="*) w=${froze#*" $1="} && echo "${w%% *}" ;; esac; } # <check>: its word's value
remember() { # <key>: what its freeze checks found (froze), when, by which line, its burst, and its CDNs' last checks, into its .heavy
	printf "froze='%s'\nfroze_at=%s\nfroze_line='%s'\nburst=%s\ncdn_at=%s\ncdn_line='%s'\ncdn_was='%s'\ncdn_why_was='%s'\n" \
		"$froze" "$froze_at" "$froze_line" "$burst" "$cdn_at" "$cdn_line" "$cdn_was" "$cdn_why_was" | keep "/probe/$1.heavy"
}
held() { # <address>: succeeds while a burst froze it (cool)
	for w in $hold; do
		[ "${w%=*}" != "$1" ] || [ "${w##*=}" -le "$round" ] || return 0
	done
	return 1
}

# One target's checks but the burst.
target() { # <i> <key> <server> <address> <port> <public key> <pin> <check>=<port>...
	line=$* key=$2 address=$4 port=$5 at=$(date +%s)
	shift 7
	froze=' ' froze_at=0 froze_line='' burst=null cdn_at=0 cdn_line='' cdn_was='' cdn_why_was=''
	# shellcheck source=/dev/null # this script's, below
	[ ! -f "/probe/$key.heavy" ] || . "/probe/$key.heavy"
	# Due when they are freeze_interval old, or of a line since changed; the
	# CDNs' when they are cdn_interval old.
	heavy=1
	[ "$froze_line" != "$line" ] || [ $((at - froze_at)) -ge "$freeze_every" ] || heavy=
	[ -z "$heavy" ] || froze=' '
	cdns_due=1
	[ "$cdn_line" != "$line" ] || [ $((at - cdn_at)) -ge "$cdn_every" ] || cdns_due=""
	transports='' cdns='' split=
	for c in "$@"; do
		case ${c%=*} in
		reality_split) split=${c#*=} ;;
		cdn:*) cdns="$cdns $c" ;;
		*) transports="$transports $(rand):$c" ;;
		esac
	done
	paths='' stalled='' stalled_up='' latency='' first='' udp='' ipv6='' cdn='' cdn_why='' tcp='' next=
	# The network's distance to the entry machine, once for all its paths.
	case $address in *:*) hop="[$address]:$port" ;; *) hop="$address:$port" ;; esac
	hop=$(/opt/xray/xray-entrypoint dial "$hop" 2>/dev/null) || hop=
	# shellcheck disable=SC2086 # one transport per word
	for c in $(printf '%s\n' $transports | sort -n | cut -d: -f2-); do
		[ -z "$next" ] || sleep $(($(rand) % 4))
		next=1
		svc=${c%=*} p=${c#*=}
		if ms=$(up "$p"); then
			[ -z "$heavy" ] || freeze "$svc" "$p"
			f=$(found "$svc")
			case $f in
			'')
				ok=true first="${first:+$first, }\"$svc\": ${ms%% *}"
				case $ms in *' '*) latency="${latency:+$latency, }\"$svc\": ${ms#* }" ;; esac
				;;
			up) ok=false stalled_up="${stalled_up:+$stalled_up, }\"$svc\"" ;;
			*) ok=false stalled="${stalled:+$stalled, }\"$svc\": $f" ;;
			esac
		else
			ok=false
			# With REALITY failing, whether a TCP connection to its port gets
			# through at all, which a block on the address stops (blocked_by).
			if [ "$svc" = reality ]; then
				if nc -z -w 5 "$address" "$port" </dev/null 2>/dev/null; then tcp=true; else tcp=false; fi
			fi
		fi
		paths="${paths:+$paths, }\"$svc\": $ok"
		# Whether the server carries UDP through this transport (upstream_udp),
		# by its UDP inbound, 10 above its probe.
		if udp_ok $((p + 10)); then u=true; else u=false; fi
		udp="${udp:+$udp, }\"$svc\": $u"
		# Whether the server carries IPv6 through this transport (ipv6_url).
		if [ "${IPV6_URL:-none}" != none ]; then
			if up "$p" "$IPV6_URL" >/dev/null; then v=true; else v=false; fi
			ipv6="${ipv6:+$ipv6, }\"$svc\": $v"
		fi
	done
	if [ -n "$cdns" ] && [ -z "$cdns_due" ]; then
		cdn=$cdn_was cdn_why=$cdn_why_was
	fi
	[ -n "$cdns_due" ] || cdns=''
	for c in $cdns; do
		h=${c%=*} why=
		if ! up "${c#*=}" >/dev/null; then why=unreachable
		else
			# Its own freeze checks, at its own cadence: their word stays out of froze.
			was=$froze froze=' '
			freeze "$h" "${c#*=}"
			case $(found "$h") in '') ;; up) why=stalled_up ;; *) why=stalled ;; esac
			froze=$was
		fi
		if [ -z "$why" ]; then ok=true; else ok=false cdn_why="${cdn_why:+$cdn_why, }\"${h#cdn:}\": \"$why\""; fi
		cdn="${cdn:+$cdn, }\"${h#cdn:}\": $ok"
	done
	# REALITY with its ClientHello split into TLS records: getting through when
	# REALITY itself doesn't is a block on the server's name.
	if up "$split" >/dev/null; then reality_split=true; else reality_split=false; fi
	# A canary that stopped answering on the way read itself: none of it, and
	# the freeze checks run again next round.
	answers || return 0
	if [ -n "$cdns" ]; then
		cdn_at=$at cdn_line=$line cdn_was=$cdn cdn_why_was=$cdn_why
	fi
	if [ -n "$heavy" ]; then
		froze_at=$round froze_line=$line
	fi
	[ -z "$heavy$cdns" ] || remember "$key"
	printf "line='%s'\nmeasured_at=%s\npaths='%s'\nstalled='%s'\nstalled_up='%s'\nlatency='%s'\nfirst='%s'\nhop='%s'\nudp='%s'\nipv6='%s'\ncdn='%s'\ncdn_why='%s'\nreality_split=%s\ntcp=%s\n" \
		"$line" "$at" "$paths" "$stalled" "$stalled_up" "$latency" "$first" "$hop" "$udp" "$ipv6" "$cdn" "$cdn_why" "$reality_split" "$tcp" | keep "/probe/$key"
}

# Then, a target at a time, for each whose freeze checks ran this round, a
# burst through REALITY: six connections at once, as a page's parallel
# requests make with Vision, which opens one outer connection to the server
# for each, then one more. A network that freezes a device opening more than
# a few connections to one address within a fraction of a second freezes it
# for minutes (dotdash-lab #65), which a check of one connection at a time
# never sets off: REALITY then passes alone and stalls pages. After every
# other check of every target, since it freezes what follows it to that
# address, which a relay checked in two groups shares, and only while REALITY
# got through alone: burst is null otherwise, and with burst_check=false.
bursts() {
	while read -r _ key _ address _ _ _ checks; do
		[ -n "$key" ] && [ -f "/probe/$key.heavy" ] || continue
		froze_at=0 paths=''
		# shellcheck source=/dev/null # target's, above
		. "/probe/$key.heavy"
		[ "$froze_at" = "$round" ] || continue
		# shellcheck source=/dev/null
		. "/probe/$key"
		reality=${checks%% *}
		reality=${reality#*=}
		burst=null
		case "${BURST_CHECK:-true}:$paths" in
		true:*'"reality": true'*)
			if held "$address"; then
				# Frozen already by another of its targets' bursts.
				burst=true
			else
				for _ in 1 2 3 4 5 6; do
					XRAY_HEALTHCHECK_PROXY="http://canary:$reality" XRAY_HEALTHCHECK_URL="$PROBE_URL" XRAY_HEALTHCHECK_TIMEOUT=7s \
						/opt/xray/xray-entrypoint healthcheck >/dev/null 2>&1 &
				done
				wait
				sleep 2
				if up "$reality" >/dev/null; then
					burst=false
				elif answers; then
					burst=true hold="$hold $address=$(($(date +%s) + cool))"
				else
					# The canary went, not REALITY: the target's freeze checks and
					# burst run again next round.
					rm -f "/probe/$key.heavy"
					continue
				fi
			fi
			;;
		esac
		remember "$key"
	done <<EOF
$lines
EOF
}

# Whether any of control_url's sites answers without dotdash, and how long
# the first that did took. busybox wget checks no certificate: this asks only
# whether anything answers.
control() {
	direct=null internet=null
	for u in $(printf '%s' "${CONTROL_URL:-none}" | tr ',' ' '); do
		[ "$u" != none ] || continue
		internet=false start=$(now_ms)
		if wget -q -T 10 -O /dev/null "$u" 2>/dev/null; then
			internet=true direct=$(($(now_ms) - start))
			break
		fi
	done
	printf 'control_at=%s\ninternet=%s\ndirect=%s\n' "$round" "$internet" "$direct" | keep /probe/control
}

# Whatever a probe before this one left: a reading under other settings.
set +f
rm -f /probe/*
set -f
hold='' said=
while :; do
	round=$(date +%s)
	hold=$(for w in $hold; do [ "${w##*=}" -le "$round" ] || printf '%s ' "$w"; done)
	# A refusal is facts' and hooks/healthy's to tell: here, nothing to check.
	lines=$(awk -f /task/targets.awk /run/secrets/targets 2>/dev/null) || lines=
	if [ -n "$lines" ] && ! answers; then
		[ -n "$said" ] || echo "probe: the canary does not answer; trying every 5 seconds" >&2
		said=1
		sleep 5
		continue
	fi
	said=
	control
	running=0
	while read -r i key server address rest; do
		[ -n "$key" ] || continue
		! held "$address" || continue
		# shellcheck disable=SC2086 # the line's words, split on purpose
		target "$i" "$key" "$server" "$address" $rest &
		running=$((running + 1))
		# shellcheck disable=SC3045 # busybox's ash has it
		[ "$running" -lt 4 ] || { wait -n || :; running=$((running - 1)); }
	done <<EOF
$lines
EOF
	wait
	bursts
	left=$((round + every - $(date +%s)))
	[ "$left" -le 0 ] || sleep "$left"
done
