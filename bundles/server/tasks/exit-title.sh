#!/bin/sh
# The subscriptions' name in the apps that read one: this server's IPv4 exit,
# as the sites devices visit see it, after its country's flag
# ("<flag> 203.0.113.7"), in place of this server's domain. Written to
# /exit/title as it is, at most 24 bytes of UTF-8, and base64-encoded to
# /exit/title.b64, which Caddy sends as Profile-Title on every device's
# subscription: the first to Happ, the second, after "base64:", to every other
# app (caddy/Caddyfile).
#
# Asked through Xray's title-ip and title-info inbounds, each a forward to
# its URL's host, as client traffic leaves, at start and every ten minutes, so an exit that changed (a line failed over) shows at a
# device's next refresh. /exit/title is dated by the ask that last found it,
# so the facts know an exit found before the upstreams last changed, which
# may be the old lines'. Nothing is written until a check answers, and one
# that fails keeps the last title and is asked again in 15 s: Xray, restarted
# with this, may not listen yet. With the subscription parameter off, it asks
# nothing. direct=false leaves it be: the exit is what any site shows a
# device anyway, so the title gives away nothing more. Then the exit's score
# (below), for the facts alone.
set -u
[ "${SUBSCRIPTION:-false}" = true ] || exec sleep 2147483647
ipv4_url=${EXIT_IPV4_URL:-http://api4.ipify.org}
info_url=${EXIT_INFO_URL:-http://ipinfo.io}
# Its network has no other way out: each request goes to Xray's forward for
# its URL's host, named in Host as the URL names it.
get() { # <url> <forward port> [path suffix]: the body
	rest=${1#http://}
	hostport=${rest%%/*}
	path=/
	case $rest in */*) path=/${rest#*/} ;; esac
	[ -z "${3:-}" ] || path=${path%/}$3
	wget -q -O - -T 10 --header "Host: ${hostport}" "http://xray:$2${path}" 2>/dev/null
}

flag() { # <country code>: its flag, the two regional indicator letters, in UTF-8
	# shellcheck disable=SC2046 # one byte value a word
	set -- $(printf '%s' "$1" | tr '[:lower:]' '[:upper:]' | od -An -tu1)
	# shellcheck disable=SC2059 # the format is the bytes
	printf "\\360\\237\\207\\$(printf %o $(($1 + 101)))\\360\\237\\207\\$(printf %o $(($2 + 101)))"
}

# The exit's score, for the facts (facts.sh): what exit_score_url,
# proxycheck.io's v3 API with no key, says of the exit, asked <url>/<address>
# through Xray's title-score inbound, so the service sees only the exit asking
# about itself, with no key or account to link this server to another. Its
# risk (0 to 100), its network's type and its proxy, vpn and hosting flags,
# each as proxycheck names it and left out when missing or malformed, as JSON
# in /exit/score.json, and the exit it is of, with when, in /exit/score.at.
# Asked at a new exit and otherwise once a day, never twice within an hour, so
# a server stays far below the 100 queries a day an address with no key gets,
# even behind an exit that changes at every check. One that fails keeps the
# last score, which the facts carry only while it is the exit's. none asks
# nothing, and drops the last score.
score_url=${EXIT_SCORE_URL:-http://proxycheck.io/v3}
[ "$score_url" != none ] || rm -f /exit/score.json /exit/score.at
# shellcheck disable=SC2016 # jq's variables
picked='def one(f): [f][0];
  .[$ip] | objects | .detections as $d
  | {risk: one($d.risk | numbers | select(. >= 0 and . <= 100) | floor),
     type: one(.network.type | strings | select(test("^[A-Za-z]{1,32}$"))),
     proxy: one($d.proxy | booleans), vpn: one($d.vpn | booleans), hosting: one($d.hosting | booleans)}
  | with_entries(select(.value != null)) | select(length > 0)'
asked=0
score() { # <address>: its score, when one is due
	[ "$score_url" != none ] || return 0
	now=$(date +%s)
	of='' at=0
	[ ! -s /exit/score.at ] || read -r of at </exit/score.at
	if [ "$of" = "$1" ] && [ $((now - at)) -lt 86400 ]; then return 0; fi
	[ $((now - asked)) -ge 3600 ] || return 0
	asked=$now
	json=$(get "$score_url" 10814 "/$1" | /jq/jq -ce --arg ip "$1" "$picked") || return 0
	printf '%s' "$json" >/exit/score.json.new && mv /exit/score.json.new /exit/score.json &&
		printf '%s %s' "$1" "$now" >/exit/score.at
	echo "exit-title: score ${json}"
}

while :; do
	wait=15
	at=$(date +%s)
	ip=$(get "$ipv4_url" 10812 | tr -d ' \r\n')
	if printf '%s' "$ip" | grep -Eqx '[0-9]{1,3}(\.[0-9]{1,3}){3}'; then
		wait=600
		title=$ip
		cc=$(get "$info_url" 10813 "/$ip/country" | tr -d ' \r\n')
		case $cc in [A-Za-z][A-Za-z]) title="$(flag "$cc") $ip" ;; esac
		b64=$(printf '%s' "$title" | base64 | tr -d '\n')
		if [ "$(cat /exit/title.b64 2>/dev/null)" != "$b64" ]; then
			printf '%s' "$b64" >/exit/title.b64.new && mv /exit/title.b64.new /exit/title.b64
		fi
		if [ "$(cat /exit/title 2>/dev/null)" != "$title" ]; then
			printf '%s' "$title" >/exit/title.new && mv /exit/title.new /exit/title
			echo "exit-title: ${title}"
		fi
		touch -d "@$at" /exit/title
		score "$ip"
	fi
	sleep "$wait"
done
