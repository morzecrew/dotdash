#!/bin/sh
# The gate's verdict on each upstreams line, for the facts (facts.sh), as the
# exit-title service keeps the exit: every minute, from the gate's metrics on
# the observatory network, which reaches nothing but the gate, each line's
# tag with whether it answered its last probe and how many milliseconds that
# took while it does. Written whole to /observatory/upstreams.json, whose
# time is when it was fetched; a fetch that fails writes nothing, so the file
# ages and the facts leave it out. The probe's error, which may name a line's
# address, never leaves this script. This service holds no secret, so
# client-config, which holds them all, needs no network to read the gate.
set -u
# Its tag: a group's name, lowercase letters and digits, and a place
# (upstream-0, upstream-b1), never a line's address or login.
picked='.observatory // {}
  | with_entries(select((.key | test("^[a-z][a-z0-9]{0,15}-(0|b[0-9]{1,3})$")) and (.value | type) == "object")
    | .value |= {alive: (.alive == true), delay_ms: (if .alive == true then .delay // 0 else null end)})'
said=
# A first fetch once the gate has probed each line, every 10 s.
sleep 15
while :; do
	# Braced, so the shell's own word on a wget timed out goes with wget's.
	if vars=$({ timeout 10 wget -q -O - http://gate-metrics:11111/debug/vars; } 2>/dev/null) &&
		printf '%s' "$vars" | /jq/jq -c "$picked" >/observatory/upstreams.json.new 2>/dev/null; then
		mv /observatory/upstreams.json.new /observatory/upstreams.json
		said=
	elif [ -z "$said" ]; then
		echo "observatory: the gate's metrics did not answer; trying every minute" >&2
		said=1
	fi
	sleep 60
done
