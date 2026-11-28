#!/bin/sh
# The subscriptions' name in the apps that read one: this server's IPv4 exit,
# as the sites devices visit see it, after its country's flag
# ("<flag> 203.0.113.7"), in place of this server's domain. Written to
# /exit/title as it is, at most 24 bytes of UTF-8, and to /exit/title.ascii
# with the country's code in place of its flag ("ZZ 203.0.113.7"), which
# Caddy sends as Profile-Title on every device's subscription, the UTF-8 one
# to Happ alone (caddy/Caddyfile).
#
# Asked through Xray's title-ip and title-info inbounds, each a forward to
# its URL's host, as client traffic leaves, at start and every ten minutes, so an exit that changed (a line failed over) shows at a
# device's next refresh. Nothing is written until a check answers, and one
# that fails keeps the last title and is asked again in 15 s: Xray, restarted
# with this, may not listen yet. With the subscription parameter off, it asks
# nothing. direct=false leaves it be: the exit is what any site shows a
# device anyway, so the title gives away nothing more.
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

while :; do
	wait=15
	ip=$(get "$ipv4_url" 10812 | tr -d ' \r\n')
	if printf '%s' "$ip" | grep -Eqx '[0-9]{1,3}(\.[0-9]{1,3}){3}'; then
		wait=600
		title=$ip ascii=$ip
		cc=$(get "$info_url" 10813 "/$ip/country" | tr -d ' \r\n')
		case $cc in [A-Za-z][A-Za-z])
			title="$(flag "$cc") $ip"
			ascii="$(printf '%s' "$cc" | tr '[:lower:]' '[:upper:]') $ip"
			;;
		esac
		if [ "$(cat /exit/title.ascii 2>/dev/null)" != "$ascii" ]; then
			printf '%s' "$ascii" >/exit/title.ascii.new && mv /exit/title.ascii.new /exit/title.ascii
		fi
		if [ "$(cat /exit/title 2>/dev/null)" != "$title" ]; then
			printf '%s' "$title" >/exit/title.new && mv /exit/title.new /exit/title
			echo "exit-title: ${title}"
		fi
	fi
	sleep "$wait"
done
