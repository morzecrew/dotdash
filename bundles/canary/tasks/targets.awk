# The targets secret, read as the image's $canary reads it, for facts.sh,
# measure.sh and hooks/healthy, which reach each check by its port: a
# canary/1 line per target, blank lines and # comments skipped, fields split
# on spaces and tabs.
#
#   canary/1 <key> <server> <address> <port> <public key> <short id> <encryption> <id> [<token>=<value> ...]
#
# Prints a line per target, in their order:
#
#   <i> <key> <server> <address> <port> <public key> <pin> <check>=<port>...
#
# The checks are reality and reality_split, then xhttp, xhttp-reality, mkcp
# and hysteria2 where its token names them, then cdn:<host> for each cdn=
# host and door= host (its path left off). Target i's listen from
# 11000 + 100 * i: the transports at +0 to +5, the split at +1, cdn= hosts at
# +40 and door= hosts at +70, each transport's UDP twin 10 above it (the
# image's layout). pin is hy2='s, or none.
#
# The image refuses a file it can't read, and so does this, but more simply:
# it holds every value to the shape the image does only where a value reaches
# a port, a name in the JSON facts.sh writes or a word a shell splits. The
# file is a credential: a refusal names the line by its number and its key,
# never a value, and the id, short id, encryption, paths, seed and password
# are never printed.
function fail(why) { print "targets line " NR why > "/dev/stderr"; bad = 1; exit 1 }
function port(p) { return p ~ /^[0-9]+$/ && p + 0 >= 1 && p + 0 <= 65535 }
function host(h) { return h ~ /^[A-Za-z0-9.-]+$/ }
{ sub(/\r$/, "") }
/^[ \t]*(#|$)/ { next }
{
	if ($1 != "canary/1" || NF < 9) fail(": not a canary/1 line of 9 fields or more")
	at = index($2, "@")
	if ($2 !~ /^[a-z0-9][a-z0-9-]*@[a-z][a-z0-9]*$/ || at > 33 || length($2) - at > 16)
		fail(": the key is not <machine>@<group>")
	key = " (" $2 ")"
	if ($2 in line) fail(key ": the key is the one on line " line[$2])
	line[$2] = NR
	for (f = 1; f <= NF; f++)
		if ($f ~ /["\\{}]/ || $f ~ /[[:cntrl:]]/) fail(key ": field " f " holds a quote, a backslash, a brace or a control character")
	if (!host($3) || $4 !~ /^[A-Za-z0-9.:-]+$/ || $6 !~ /^[A-Za-z0-9_-]+$/)
		fail(key ": the server, address or public key is not one")
	if (!port($5)) fail(key ": the port is not a number from 1 to 65535")
	if (++n > 50) fail(key ": target 51, where 50 is the most")
	split("", tok)
	for (f = 10; f <= NF; f++) {
		k = substr($f, 1, index($f, "=") - 1)
		if (k !~ /^(xhttp|xr|kcp|hy2|cdn|door|cdnpath)$/ || k in tok) fail(key ": field " f " is no token, or one twice")
		tok[k] = substr($f, length(k) + 2)
	}
	b = 11000 + 100 * (n - 1)
	checks = "reality=" b " reality_split=" (b + 1)
	if ("xhttp" in tok) checks = checks " xhttp=" (b + 2)
	if ("xr" in tok) {
		if (!port(tok["xr"])) fail(key ": xr= is not a port")
		checks = checks " xhttp-reality=" (b + 3)
	}
	if ("kcp" in tok) {
		if (split(tok["kcp"], v, ",") != 4 || !port(v[1])) fail(key ": kcp= is not <port>,<header>,<open>,<seed>")
		checks = checks " mkcp=" (b + 4)
	}
	pin = "none"
	if ("hy2" in tok) {
		if (split(tok["hy2"], v, ",") != 3 || !port(v[1]) || v[3] !~ /^[0-9A-Fa-f:]+$|^none$/)
			fail(key ": hy2= is not <port>,<auth>,<pin>")
		pin = v[3]
		checks = checks " hysteria2=" (b + 5)
	}
	for (t = 1; t <= 2; t++) {
		k = t == 1 ? "cdn" : "door"
		if (!(k in tok)) continue
		m = split(tok[k], v, ",")
		if (m > 30) fail(key ": " k "= holds more than 30 hosts")
		for (j = 1; j <= m; j++) {
			h = v[j]
			sub(/\/.*/, "", h)
			if (!host(h)) fail(key ": " k "= is not hosts, comma-separated")
			checks = checks " cdn:" h "=" (b + (t == 1 ? 40 : 70) + j - 1)
		}
	}
	print (n - 1), $2, $3, $4, $5, $6, pin, checks
}
END { if (bad) exit 1 }
