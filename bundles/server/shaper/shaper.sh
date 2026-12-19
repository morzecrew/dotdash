#!/bin/sh
# The shaper profile's cap (compose/shaper.yaml): everything this machine
# sends out by each device a default route leaves by, IPv4 and IPv6, each
# device once, at SHAPER_RATE Mbit/s (shaper_rate). On each one the root
# queue becomes
#
#   5e7a:    htb, everything into its one class
#   5e7a:1   at the rate, its ceiling the same
#   5e7b:    fq_codel under it, which serves each flow in turn, so a sparse
#            one (a click, a keystroke) goes ahead of a bulk download
#
# Only what leaves is shaped: a server or relay sends on what it receives, so
# that caps both directions of a device's traffic.
#
# It replaces a root only when it is its own (handle 5e7a:) or the kernel's
# default, which the kernel attaches at handle 0: (mq, pfifo_fast, fq_codel,
# fq, or noqueue, a veth's or a bridge's); any other, of a default kind set
# with tc too (8001: and up), is an operator's own, which it leaves, and stays
# unhealthy. Every 10 s it reads the default routes again and puts its queue
# back where it is missing or at another rate. /run/healthy, which the
# healthcheck reads, exists exactly while every listed device carries 5e7a:
# at the rate. On SIGTERM (the profile off, an update, a stop) it deletes the
# root of every device whose root is 5e7a:, and no other, so the kernel's
# default comes back. A hard kill leaves the queue until the next start or a
# reboot. By hand, as root: tc qdisc del dev <device> root handle 5e7a:
set -eu

rate=${SHAPER_RATE:-0}
rate=${rate#"${rate%%[!0]*}"} # no leading zero, which the shell reads as octal
case ${rate} in
'' | *[!0-9]*)
	echo "shaper_rate is 0: set the Mbit/s this machine may send, or turn the shaper profile off" >&2
	exit 1
	;;
esac
# What tc -j prints a class's rate as: bytes per second.
bytes=$((rate * 125000))

devices() { # each device a default route leaves by, once
	{ ip -4 route show default; ip -6 route show default; } 2>/dev/null |
		sed -n 's/.* dev \([^ ]*\).*/\1/p' | sort -u
}

ours() { # <device>: whether 5e7a:1 is there at the rate, with 5e7b: under it
	c=$(tc -j class show dev "$1" classid 5e7a:1 2>/dev/null) || return 1
	case ${c} in *'"leaf":"0x5e7b"'*) ;; *) return 1 ;; esac
	case ${c} in *"\"rate\":${bytes},"*) ;; *) return 1 ;; esac
	case ${c} in *"\"ceil\":${bytes},"*) ;; *) return 1 ;; esac
}

apply() { # <device>
	tc qdisc replace dev "$1" root handle 5e7a: htb default 1 &&
		tc class replace dev "$1" parent 5e7a: classid 5e7a:1 htb rate "${rate}mbit" ceil "${rate}mbit" &&
		tc qdisc replace dev "$1" parent 5e7a:1 handle 5e7b: fq_codel
}

said=
round() {
	healthy=true notes=
	for dev in $(devices); do
		if ! root=$(tc qdisc show dev "${dev}" root 2>&1); then
			healthy=false notes="${notes}tc refused ${dev}: ${root}
"
			continue
		fi
		# qdisc <kind> <handle> root ...
		# shellcheck disable=SC2086 # its words
		set -- ${root}
		case "${3:-} ${2:-}" in
		'5e7a: htb') ! ours "${dev}" || continue ;;
		'5e7a: '* | '0: mq' | '0: pfifo_fast' | '0: fq_codel' | '0: fq' | '0: noqueue') ;;
		*)
			healthy=false notes="${notes}${dev} has a root qdisc of its own (${2:-none}): the shaper leaves it
"
			continue
			;;
		esac
		if err=$(apply "${dev}" 2>&1) && ours "${dev}"; then
			echo "${dev}: capped at ${rate} Mbit/s"
		else
			healthy=false notes="${notes}tc refused ${dev}: ${err:-its queue did not read back at the rate}
"
		fi
	done
	if "${healthy}"; then : >/run/healthy; else rm -f /run/healthy; fi
	# Each note once, until they change.
	[ "${notes}" = "${said}" ] || printf '%s' "${notes}" >&2
	said=${notes}
}

off() { # every root of ours, wherever it is, and no other
	for dev in $(tc qdisc show 2>/dev/null | sed -n 's/^qdisc [^ ]* 5e7a: dev \([^ ]*\) root.*/\1/p'); do
		! tc qdisc del dev "${dev}" root handle 5e7a: || echo "${dev}: the cap is off, the kernel's default back"
	done
	rm -f /run/healthy
}

trap 'off; exit 0' TERM INT
while :; do
	round
	sleep 10 &
	wait $! || true
done
