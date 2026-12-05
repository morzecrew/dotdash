#!/bin/sh
# hooks/healthy's tries, in the probe service's shell, which has Xray's
# healthcheck and reaches each target's inbounds by the canary's name, as
# probe.sh does. hooks/healthy hands this script over as text, not as
# /task/healthy.sh, so it is always its own release's, and targets.awk's lines
# on stdin: one docker exec for the whole check, where a docker exec for each
# try, four at once, cost the host some 40 MiB each.
#
# Prints "<i> <key>" for each target none of whose paths gets probe_url
# through, each path tried in turn, at least three tries in all; a try times
# out after 7s, and four targets go at once.
set -u
export XRAY_HEALTHCHECK_URL="${PROBE_URL:?}" XRAY_HEALTHCHECK_TIMEOUT=7s

through() { # <i> <key> <check>=<port>...: prints "<i> <key>" unless one of the target's paths gets through
	i=$1 key=$2
	shift 2
	# The paths' ports alone, in their order, become the arguments.
	for c; do
		shift
		case ${c%=*} in reality | xhttp | xhttp-reality | mkcp | hysteria2) set -- "$@" "${c#*=}" ;; esac
	done
	t=0
	while [ "$t" -lt "$#" ] || [ "$t" -lt 3 ]; do
		# A path tried again waits a moment first.
		[ "$t" -lt "$#" ] || sleep 2
		XRAY_HEALTHCHECK_PROXY="http://canary:$1" /opt/xray/xray-entrypoint healthcheck >/dev/null 2>&1 && return 0
		# The next path first, this one last.
		set -- "$@" "$1"
		shift
		t=$((t + 1))
	done
	echo "$i $key"
}

running=0
while read -r i key _ _ _ _ _ checks; do
	# Not on stdin, the lines still to read: a try that read them would leave
	# their targets unchecked, and counted as getting through.
	# shellcheck disable=SC2086 # the line's checks, a word each
	through "$i" "$key" $checks </dev/null &
	running=$((running + 1))
	# shellcheck disable=SC3045 # busybox's ash has it
	[ "$running" -lt 4 ] || { wait -n || :; running=$((running - 1)); }
done
wait
