#!/usr/bin/env bash
# client-config.sh, the server's task, run as the task runs it (the Caddy
# image's shell, the Xray image's binaries, the secrets as files) against a
# matrix of parameters, its links and Xray config checked with jq: what the
# rig's smoke would catch only after an install, in seconds and without one.
# Then the facts task's mark on the exit (exit.direct), in the same setup.
# Last, a wider matrix's whole output (--full, stdout and stderr) against
# client-config.golden beside this file, so a refactor proves it changes
# nothing; a change meant to show runs it with UPDATE_GOLDEN=1, and the
# golden's diff is the change.
# Run from the repository's root: bash .github/tests/client-config.sh
set -euo pipefail

root=$(pwd)
manifest=bundles/server/manifest.yaml
caddy=$(sed -n 's/^  caddy: *//p' "$manifest")
xray=$(sed -n 's/^  xray: *//p' "$manifest")
[ -n "$caddy" ] && [ -n "$xray" ] || { echo "no caddy or xray image in $manifest" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/secrets" "$work/xray"
c=$(docker create "$xray" x)
docker cp "$c:/usr/local/bin/." "$work/xray/" >/dev/null
docker rm "$c" >/dev/null
# Fixed keys, made for this test alone, so the output is the same on every run.
printf eGYJEdI0OAKHLQTuQH5x2-pr38aFxQxjeZZVz_1552g >"$work/secrets/reality_key"
printf 92b7ec15e80f0b2d47ed1493fb8945880044e6601341069a4bd1567027e73aac7c8a956ee2296c3769a88e4c195a5c92fc0e2267cf8a647a3ce43d4a8efb1a0c >"$work/secrets/vless_seed"
printf ab12 >"$work/secrets/reality_short_id"
printf 'aaaa1111bbbb2222' >"$work/secrets/xhttp_path"
printf seedkcp >"$work/secrets/kcp_seed"
printf subkey >"$work/secrets/subscription_key"
printf 0011223344556677889900aa >"$work/secrets/cdn_xhttp_path"
printf 0000000000000000000000000000000000000000000000000000000000000000 >"$work/secrets/relay_seed"
printf '0593b52c-b345-41cb-96b8-134724f6ca65 phone\n1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b laptop mobile\n# a comment\n2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c desk desktop\n' >"$work/secrets/vless_clients"
# hysteria2_key and hysteria2_seed: two of the image's test vectors' keys and
# seeds (platform-images, images/xray/entrypoint/testdata/hysteria2.json).
printf cfd1e43a16cc1f396e255bd80b0f79d33367ea0dda58e15236b1c5c183264a1a >"$work/secrets/hysteria2_key"
printf 45d970499027a062c939533ab9e97f374fbbcf1f879add829a1483a121ea2ad5 >"$work/secrets/hysteria2_seed"
chmod 644 "$work"/secrets/*
# A relay's public key and encryption, in the shapes relay-entry prints.
pbk=_nYApZTt3dznuqLOlXzr0UR_BxEvKRLTLv9dL3qt3Ww
enc=mlkem768x25519plus.native.0rtt.c2VlZA

failed=0
fail() { echo "FAIL: $*" >&2; failed=1; }
cc() { # <env assignments...> -- <client-config arguments...>: its stdout; its stderr in $work/err. SECRET_RELAYS=<lines> goes in the relays secret, as RELAYS=<lines> in the relays parameter
  local envs=()
  rm -f "$work/secrets/relays"
  while [ "$1" != -- ]; do
    case $1 in
    SECRET_RELAYS=*) printf '%s\n' "${1#SECRET_RELAYS=}" >"$work/secrets/relays" ;;
    *) envs+=(-e "$1") ;;
    esac
    shift
  done
  shift
  docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" \
    -v "$root/bundles/server/tasks:/task:ro" -e DOMAIN=s.example.com -e HTTPS_PORT=443 \
    ${envs[@]+"${envs[@]}"} "$caddy" sh /task/client-config.sh "$@" 2>"$work/err"
}
config() { sed -n '/^{$/,/^}$/p'; }
xe() { # <xray-entrypoint arguments...>: the image's own answer, with the secrets at hand
  docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" "$caddy" /opt/xray/xray-entrypoint "$@"
}
links() { grep -E '^(vless|hysteria2)://' || true; }

echo "== plain: links and an Xray config that parses, two local inbounds"
out=$(cc SUBSCRIPTION=false -- --full phone)
[ "$(printf '%s\n' "$out" | links | wc -l)" -ge 2 ] || fail "plain: fewer than two links"
printf '%s\n' "$out" | config | jq -e '.inbounds | length == 2 and .[0].port == 10808 and .[1].port == 10809' >/dev/null ||
  fail "plain: the config does not parse, or its inbounds are not SOCKS 10808 and HTTP 10809"
plain=$(printf '%s\n' "$out" | config)
out_self=$out

echo "== --local-auth: one inbound with a password, the same each run, the rest unchanged"
a=$(cc SUBSCRIPTION=false -- --local-auth phone | config)
b=$(cc SUBSCRIPTION=false -- --local-auth phone | config)
jq -e '.inbounds | length == 1 and .[0].settings.auth == "password" and (.[0].settings.accounts[0].pass | length) == 32' \
  <<<"$a" >/dev/null || fail "--local-auth: not one SOCKS inbound with a 32-character password"
[ "$a" = "$b" ] || fail "--local-auth: another password on another run"
[ "$(jq -S 'del(.inbounds)' <<<"$a")" = "$(jq -S 'del(.inbounds)' <<<"$plain")" ] ||
  fail "--local-auth: the config changed beyond its inbounds"

relay="relay/1 edge 0123456789abcdef 203.0.113.7 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 cdn=cdn.example.net cdnpath=cccc3333dddd4444 origin=o.example.org"
echo "== a relay with a CDN and a door: the CDN's links disguised, the door's plain in 4 KiB"
out=$(cc SUBSCRIPTION=false "RELAYS=$relay" -- --full phone)
cfg=$(printf '%s\n' "$out" | config)
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-relay-1-1") | .streamSettings.xhttpSettings |
    .scMaxEachPostBytes == 8192 and .xPaddingObfsMode == true and .path == "/cccc3333dddd4444"] == [true]' <<<"$cfg" >/dev/null ||
  fail "relay: the CDN's outbound is not disguised, 8 KiB, on the CDN path"
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-relay-1-2") | .settings.address as $a | .streamSettings.xhttpSettings |
    $a == "o.example.org" and .scMaxEachPostBytes == 4096 and .uplinkChunkSize == 4096 and (.xPaddingObfsMode // false) == false
    and .path == "/cccc3333dddd4444"] == [true]' <<<"$cfg" >/dev/null ||
  fail "relay: the door's outbound is not plain, 4 KiB, on the CDN path, to its name"
printf '%s\n' "$out" | links | grep -q '^vless://[^@]*@o\.example\.org:443?.*scMaxEachPostBytes%22%3A4096.*#edge%20%C2%B7%20cdn%202$' ||
  fail "relay: no 4 KiB link through the door, named edge · cdn 2"

echo "== a door with two names: a 4 KiB link and outbound through each, numbered after the CDN's"
out=$(cc SUBSCRIPTION=false "RELAYS=${relay/origin=o.example.org/origin=o.example.org,alt.example.org}" -- --full phone)
cfg=$(printf '%s\n' "$out" | config)
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-relay-1-3") | .settings.address as $a | .streamSettings.xhttpSettings |
    $a == "alt.example.org" and .scMaxEachPostBytes == 4096 and .path == "/cccc3333dddd4444"] == [true]' <<<"$cfg" >/dev/null ||
  fail "two door names: the second's outbound is not plain, 4 KiB, on the CDN path, to its name"
for n in '2 o\.example\.org' '3 alt\.example\.org'; do
  printf '%s\n' "$out" | links | grep -q "^vless://[^@]*@${n#* }:443?.*scMaxEachPostBytes%22%3A4096.*#edge%20%C2%B7%20cdn%20${n%% *}\$" ||
    fail "two door names: no 4 KiB link through ${n#* }, named edge · cdn ${n%% *}"
done
out=$(cc SUBSCRIPTION=false "RELAYS=${relay/origin=o.example.org/origin=o.example.org,,x}" -- --full phone)
grep -q "origin= field of 203.0.113.7 is not <host>\[/<path>\]" "$work/err" || fail "a bad door list: not said"

echo "== a door name with a gateway's path, and cdn_extra: links and outbounds take both; one Xray refuses is said, and left out"
extra='alt.example.org {
  "mode": "packet-up",
  "uplinkHTTPMethod": "GET",
  "xPaddingKey": "_t", "xPaddingObfsMode": true
}
# a comment
scdn.example.net {"uplinkHTTPMethod": "GET", "uplinkChunkSize": 2048}
cdn.example.net {"mode": broken}'
out=$(cc SUBSCRIPTION=false CDN_HOSTS=scdn.example.net "RELAYS=${relay/origin=o.example.org/origin=o.example.org,alt.example.org/e/tok/s/}" \
  "CDN_EXTRA=$extra" "POOLS=p1 phone alt.example.org" -- --full phone)
cfg=$(printf '%s\n' "$out" | config)
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-relay-1-3") | .settings.address as $a | .streamSettings.xhttpSettings |
    $a == "alt.example.org" and .host == "alt.example.org" and .path == "/e/tok/s/" and .extra.xPaddingKey == "_t"
    and .extra.xPaddingObfsMode == true and .scMaxEachPostBytes == null] == [true]' <<<"$cfg" >/dev/null ||
  fail "gateway path: the outbound is not to alt.example.org on /e/tok/s/ with its extra alone"
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-1") | .streamSettings.xhttpSettings.extra.uplinkChunkSize] == [2048]' <<<"$cfg" >/dev/null ||
  fail "cdn_extra: the server's CDN outbound does not carry its extra"
jq -e '[.outbounds[] | select(.tag == "dotdash-cdn-relay-1-1") | .streamSettings.xhttpSettings |
    .xPaddingObfsMode == true and .scMaxEachPostBytes == 8192 and .extra == null] == [true]' <<<"$cfg" >/dev/null ||
  fail "cdn_extra: a refused extra was not left out, the CDN's outbound not disguised as before"
grep -q "Xray refuses the extra for cdn.example.net" "$work/err" || fail "cdn_extra: a refused extra not said"
grep -q "pools: alt.example.org" "$work/err" && fail "pools: a door name with a path not taken as a member"
link=$(printf '%s\n' "$out" | links | grep '^vless://[^@]*@alt\.example\.org:443?.*sni=alt\.example\.org&host=alt\.example\.org&.*path=%2Fe%2Ftok%2Fs%2F&.*#edge%20%C2%B7%20cdn%203$') ||
  fail "gateway path: no link through alt.example.org on its path, named edge · cdn 3"
e=$(printf '%s' "$link" | sed -n 's/.*[?&]extra=\([^&#]*\).*/\1/p')
printf '%b' "${e//%/\\x}" | jq -e '.xPaddingKey == "_t" and .uplinkHTTPMethod == "GET"' >/dev/null ||
  fail "gateway path: the link's extra is not cdn_extra's, percent-encoded"

echo "== a desktop: no CDN link or outbound, the server's or a relay's, and nothing through a cdn-only relay"
only="relay/1 hidden 0123456789abcde1 203.0.113.9 q.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 cdn=cdn2.example.net cdn-only"
envs=(SUBSCRIPTION=false CDN_HOSTS=scdn.example.net "RELAYS=$relay
$only")
out=$(cc "${envs[@]}" -- --full desk)
[ -z "$(printf '%s\n' "$out" | links | grep -E '@(scdn|cdn|cdn2|o)\.example\.(net|org):|@203\.0\.113\.9:')" ] ||
  fail "desktop: a CDN link, or one through the cdn-only relay"
printf '%s\n' "$out" | links | grep -q '^vless://[^@]*@203\.0\.113\.7:443?.*security=reality.*#edge%20%C2%B7%20reality$' ||
  fail "desktop: no REALITY link through the relay"
printf '%s\n' "$out" | config | jq -e '[.outbounds[].tag | select(test("cdn"))] == []' >/dev/null ||
  fail "desktop: a CDN outbound in the config"
out=$(cc "${envs[@]}" -- --full phone)
[ "$(printf '%s\n' "$out" | links | grep -cE '@(scdn|cdn|cdn2|o)\.example\.(net|org):')" = 4 ] ||
  fail "a device of no kind: not every CDN link"

echo "== origin= without cdnpath=: said, and no link through it"
out=$(cc SUBSCRIPTION=false "RELAYS=relay/1 edge 0123456789abcdef 203.0.113.7 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 origin=o.example.org" -- --full phone)
grep -q "names origin= but no cdnpath=" "$work/err" || fail "origin without cdnpath: not said"
printf '%s\n' "$out" | links | grep -q '@o\.example\.org:' && fail "origin without cdnpath: a link through it anyway"

echo "== pools: a device in a pool gets its pool's relay and those in none"
two="relay/1 a 0123456789abcdef 203.0.113.7 a.example.com ${pbk} ab12 ${enc}
relay/1 b 0123456789abcdef 203.0.113.8 b.example.com ${pbk} ab12 ${enc}
relay/1 c 0123456789abcdef 203.0.113.9 c.example.com ${pbk} ab12 ${enc}"
pools="p1 phone 203.0.113.7
p2 laptop 203.0.113.8"
hosts() { config | jq -r '[.outbounds[].settings.address // empty] | unique | join(" ")'; }
p=$(cc SUBSCRIPTION=false "RELAYS=$two" "POOLS=$pools" -- --full phone | hosts)
l=$(cc SUBSCRIPTION=false "RELAYS=$two" "POOLS=$pools" -- --full laptop | hosts)
for h in 203.0.113.7 203.0.113.9; do
  case " $p " in *" $h "*) ;; *) fail "pools: phone lacks $h, its pool's relay or the free one: $p" ;; esac
done
case " $p " in *" 203.0.113.8 "*) fail "pools: phone gets laptop's pool's relay: $p" ;; esac
case " $l " in *" 203.0.113.8 "*) ;; *) fail "pools: laptop lacks its pool's relay: $l" ;; esac

echo "== a standby relay: outside dotdash-, first among the outbounds"
cfg=$(cc SUBSCRIPTION=false "RELAYS=relay/1 a 0123456789abcdef 203.0.113.7 a.example.com ${pbk} ab12 ${enc}
relay/1 b 0123456789abcdef 203.0.113.8 b.example.com ${pbk} ab12 ${enc}" "RELAY_FLAGS=b standby" -- --full phone | config)
jq -e '.outbounds[0].tag | startswith("standby")' <<<"$cfg" >/dev/null || fail "standby: not the first outbound"
jq -e '[.outbounds[].tag | select(startswith("dotdash-relay"))] | length >= 1' <<<"$cfg" >/dev/null ||
  fail "standby: the normal relay's outbound is missing"

echo "== the server's CDN hosts: an 8 KiB GET link and outbound each, disguised on the CDN path"
out=$(cc SUBSCRIPTION=false CDN_HOSTS=cdn1.example.net,cdn2.example.net -- --full phone)
[ "$(printf '%s\n' "$out" | config | jq '[.outbounds[] | select(.tag | startswith("dotdash-cdn-")) | .streamSettings.xhttpSettings |
  select(.scMaxEachPostBytes == 8192 and .uplinkHTTPMethod == "GET" and .path == "/0011223344556677889900aa"
    and .xPaddingObfsMode == true and .sessionIDPlacement == "cookie")] | length')" = 2 ] ||
  fail "cdn_hosts: not two 8 KiB GET outbounds, disguised on the CDN path"
[ "$(printf '%s\n' "$out" | links | grep -c '^vless://[^@]*@cdn[12]\.example\.net:443?.*&path=%2F0011223344556677889900aa&.*xPaddingObfsMode%22%3Atrue.*#server%20%C2%B7%20cdn%20[12]$')" = 2 ] ||
  fail "cdn_hosts: not two links on the CDN path, disguised"
out=$(cc SUBSCRIPTION=false 'CDN_HOSTS=cdn1.example.net,c"x' -- --full phone)
grep -qF 'cdn_hosts: c"x is not a host name; left out' "$work/err" || fail "cdn_hosts: a malformed name not said"
grep -qF 'c"x' <<<"$out" && fail "cdn_hosts: a malformed name not left out"

echo "== cdn_names: a named CDN host's link titled <route> · <name>, by its host whatever its path; the others keep their numbers, every tag its own"
names='# a comment
scdn2.example.net edge a
cdn.example.net  edge-b.1
alt.example.org/e/tok/s/ gw_1
bad_host! x
o.example.org a name longer than thirty-two letters
cdn2.example.net bad#name'
envs=(SUBSCRIPTION=false "CDN_HOSTS=scdn1.example.net,scdn2.example.net" "SECRET_RELAYS=${relay/origin=o.example.org/origin=o.example.org,alt.example.org/e/tok/s/}")
out=$(cc "${envs[@]}" "CDN_NAMES=$names" -- --full phone)
for t in 'scdn1\.example\.net server%20%C2%B7%20cdn%201' 'scdn2\.example\.net server%20%C2%B7%20edge%20a' 'cdn\.example\.net edge%20%C2%B7%20edge-b\.1' \
  'o\.example\.org edge%20%C2%B7%20cdn%202' 'alt\.example\.org edge%20%C2%B7%20gw_1'; do
  [ "$(printf '%s\n' "$out" | links | grep -c "^vless://[^@]*@${t% *}:443?.*#${t#* }\$")" = 1 ] || fail "cdn_names: no one link through ${t% *} titled ${t#* }"
done
[ "$(printf '%s\n' "$out" | config | jq -c '[.outbounds[].tag | select(startswith("dotdash-cdn"))]')" = \
  '["dotdash-cdn-1","dotdash-cdn-2","dotdash-cdn-relay-1-1","dotdash-cdn-relay-1-2","dotdash-cdn-relay-1-3"]' ] ||
  fail "cdn_names: the CDN outbounds' tags changed"
for n in 5 6 7; do
  grep -qx "cdn_names: line $n is not <host> <name>, the name 1 to 32 letters, digits, spaces, dots, underscores and dashes; left out" "$work/err" ||
    fail "cdn_names: malformed line $n not said: $(cat "$work/err")"
done
[ "$(grep -c . "$work/err")" = 3 ] || fail "cdn_names: more said than the malformed lines: $(cat "$work/err")"
[ "$(printf '%s\n' "$out" | config)" = "$(cc "${envs[@]}" -- --full phone | config)" ] || fail "cdn_names: the Xray config changed"
cc "${envs[@]}" "CDN_NAMES=$names" -- --check >/dev/null || fail "cdn_names: --check fails on a malformed line"
[ "$(grep -c '^warning: cdn_names: line [567] ' "$work/err")" = 3 ] || fail "cdn_names: --check does not warn of each malformed line: $(cat "$work/err")"

echo "== cdn_names, a name on several hosts: the k-th of a route's hosts with it <name> k, counted in link order over all of them, as the numbers are"
same="relay/1 r9 0123456789abcdef 203.0.113.7 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 cdn=a.example.net,b.example.net,c.example.net cdnpath=cccc3333dddd4444 origin=d.example.org/e/x/"
names='a.example.net edge
b.example.net edge
d.example.org edge
s1.example.net edge
s2.example.net edge'
envs=(SUBSCRIPTION=false "CDN_HOSTS=s1.example.net,s2.example.net" "SECRET_RELAYS=$same" "CDN_NAMES=$names")
want='a r9%20%C2%B7%20edge
b r9%20%C2%B7%20edge%202
c r9%20%C2%B7%20cdn%203
d r9%20%C2%B7%20edge%203
s1 server%20%C2%B7%20edge
s2 server%20%C2%B7%20edge%202'
got=$(cc "${envs[@]}" -- --full phone | links | sed -n 's/^vless:\/\/[^@]*@\([a-z0-9]*\)\.example\.\(net\|org\):443?.*#\(.*\)$/\1 \3/p')
[ "$got" = "$want" ] || fail "cdn_names, a name on several hosts: the titles are not
$want
but
$got"
# A pool that keeps a.example.net from the device: b keeps its number.
got=$(cc "${envs[@]}" "POOLS=p1 laptop a.example.net" -- --full phone | links | sed -n 's/^vless:\/\/[^@]*@b\.example\.net:443?.*#\(.*\)$/\1/p')
[ "$got" = 'r9%20%C2%B7%20edge%202' ] || fail "cdn_names, a name on several hosts: a pool changed b's title: $got"

echo "== a malformed relays line: left out by its line number, the good lines' output byte-identical"
good="$relay
relay/1 c 0123456789abcdef 203.0.113.9 c.example.com ${pbk} 0123456789abcdef none kcp=9448,wireguard,abcdef,quic hy2=8443"
# The encryption closing its string to set another address, and the same
# with balanced braces adding a dotdash- outbound; then a bad site, key,
# short id, encryption and XHTTP path. Last, so every good line keeps its number.
bad="$good
# bad lines
relay/1 r2 0123456789abcdef 203.0.113.20 r2.example.com ${pbk} ab12 none\",\"address\":\"evil.example
relay/1 r3 0123456789abcdef 203.0.113.21 r3.example.com ${pbk} ab12 none\"},\"streamSettings\":{}},{\"tag\":\"dotdash-evil\",\"protocol\":\"freedom\",\"settings\":{\"x\":\"
relay/1 r4 0123456789abcdef 203.0.113.22 r4.example.com\",\"x\":\"evil.example ${pbk} ab12 ${enc}
relay/1 r5 0123456789abcdef 203.0.113.23 r5.example.com ${pbk}x ab12 ${enc}
relay/1 r6 0123456789abcdef 203.0.113.24 r6.example.com ${pbk} 0123456789abcdef0 ${enc}
relay/1 r7 0123456789abcdef 203.0.113.25 r7.example.com ${pbk} ab12 mlkem.short
relay/1 r8 0123456789abcdef 203.0.113.26 r8.example.com ${pbk} ab12 ${enc} xhttp=aaaa\"evil"
a=$(cc SUBSCRIPTION=false "RELAYS=$good" "RELAY_FLAGS=c off=reality" -- --full phone)
b=$(cc SUBSCRIPTION=false "RELAYS=$bad" "RELAY_FLAGS=c off=reality" -- --full phone)
[ "$a" = "$b" ] || fail "malformed lines: the output changed"
grep -q evil <<<"$b" && fail "malformed lines: an injected value reached the output"
for w in '4: its encryption' '5: its encryption' '6: its site' '7: its public key' '8: its short id' '9: its encryption' '10: its xhttp= path'; do
  grep -qF "relays: line $w is malformed; left out" "$work/err" || fail "malformed lines: line ${w%%:*} not said"
done
out=$(cc SUBSCRIPTION=false "RELAYS=relay/1 c 0123456789abcdef 203.0.113.9 c.example.com ${pbk} 01 none kcp=9448,dtls,abcd\"}]},{\"tag\":\"dotdash-evil
relay/1 d 0123456789abcdef 203.0.113.10 d.example.com ${pbk} 01 none kcp=09448,dtls,abcd" -- --full phone)
[ "$(grep -c 'kcp= field of' "$work/err")" = 2 ] || fail "a kcp= field with more after its seed, or a port from 0: not said"
grep -qE 'evil|#[cd]%20%C2%B7%20kcp' <<<"$out" && fail "a malformed kcp= field still gives an mKCP link"

echo "== an unknown key= in a relays line: said, and ignored"
out=$(cc SUBSCRIPTION=false "RELAYS=$relay cdn_path=cccc3333" -- --full phone)
grep -qF 'relays: line 1: no field is named cdn_path=; ignored' "$work/err" || fail "an unknown key= not said"
[ "$out" = "$(cc SUBSCRIPTION=false "RELAYS=$relay" -- --full phone)" ] || fail "an unknown key= changed the output"

echo "== --check: nothing on a clean list, each bad line by its number, nothing printed but that"
out=$(cc "SECRET_RELAYS=relay/1 edge 0123456789abcdef 203.0.113.7 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 cdn=cdn.example.net cdnpath=cccc3333dddd4444 origin=o.example.org" \
  "POOLS=p1 phone 203.0.113.7" CDN_HOSTS=cdn1.example.net -- --check)
[ -z "$out" ] && [ ! -s "$work/err" ] || fail "--check: output for clean lists: $(cat "$work/err")"
out=$(cc "RELAYS=$relay
relay/1 b 0123456789abcdef 203.0.113.8 b.example.com ${pbk} ab12 ${enc} cdn=bad_name!" "POOLS=p1 phone ghost.example.net" \
  'CDN_EXTRA=cdn.example.net {"mode": broken}' -- --check)
[ -z "$out" ] || fail "--check: something on stdout"
for w in 'relays: line 2: the cdn= field of 203.0.113.8' 'pools: line 1: ghost.example.net is no device name' \
  'cdn_extra: line 1: Xray refuses the extra for cdn.example.net'; do
  grep -qF "$w" "$work/err" || fail "--check: not said: $w"
done
grep -q '^warning: pools: line 1: ghost' "$work/err" || fail "--check: a pool member that names nothing is not a warning"
grep -q '^relays: line 2: the cdn= field' "$work/err" || fail "--check: a dropped field is marked a warning"
# What the lists health check lets through: a field a newer relay's line may
# carry, a pool member that names nothing, the relays parameter in use.
out=$(cc "RELAYS=$relay future=1" "POOLS=p1 phone ghost.example.net" -- --check)
[ -s "$work/err" ] && ! grep -qv '^warning: ' "$work/err" || fail "--check: an unknown field, a stray pool member or the parameter in use is not a warning alone"

echo "== a line of 0.18: refused by its number, and fails --check; a client named as a relay/1 line's relay and the parameter in use, warned of"
old="203.0.113.7 r.example.com ${pbk} ab12 ${enc} own-site aaaa1111bbbb2222 name=edge"
out=$(cc "RELAYS=$old
relay/1 Phone 0123456789abcdef 203.0.113.8 b.example.com ${pbk} ab12 ${enc}" -- --check)
grep -q "^relays: line 1: not a relay/1 line, and lines of 0.18 aren't read any more" "$work/err" || fail "--check: a line of 0.18 not refused, or only warned of"
grep -q "^warning: vless_clients: phone is named as a relay/1 line's relay" "$work/err" || fail "--check: a relay's old client not warned of"
grep -q "^warning: relays: the parameter is read for this release only" "$work/err" || fail "--check: the relays parameter in use, not warned of"
[ "$(grep -c . "$work/err")" = 3 ] || fail "--check, a line of 0.18: more than the refusal and two warnings: $(cat "$work/err")"
out=$(cc SUBSCRIPTION=false "SECRET_RELAYS=$old" -- --full phone)
grep -q '^relays: line 1: not a relay/1 line' "$work/err" || fail "a line of 0.18 not refused without --check"
[ "$out" = "$out_self" ] || fail "a line of 0.18 still gives links"

echo "== servers naming none: this server alone, and said"
[ "$(cc SUBSCRIPTION=false 'SERVERS= , ' -- --full phone)" = "$out_self" ] || fail "servers naming none: not this server alone"
grep -qF 'servers names no server: this one alone' "$work/err" || fail "servers naming none: not said"

echo "== subscriptions on: the URL alone without --full, one per device"
[ "$(cc SUBSCRIPTION=true -- | grep -cE '^https://s\.example\.com/[0-9a-f]{32}$')" = 3 ] || fail "subscription: not one URL per device"

echo "== a relay/1 line: a link per transport through it, named by its name"
v1="relay/1 r1 0123456789abcdef 203.0.113.30 r1.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 kcp=9447,dtls,aa hy2=8443 cdn=cdn-r.example.net cdnpath=cccc3333"
a=$(cc SUBSCRIPTION=true "SECRET_RELAYS=$v1" -- --full phone)
[ ! -s "$work/err" ] || fail "relay/1: said something: $(cat "$work/err")"
printf '%s\n' "$a" | links | grep -q '@203\.0\.113\.30:443?.*#r1%20%C2%B7%20reality$' || fail "relay/1: no REALITY link named r1 · reality"
[ "$(printf '%s\n' "$a" | links | grep -cE '#r1%20%C2%B7%20(xhttp|cdn|reality|hy2|kcp)$')" = 5 ] ||
  fail "relay/1: not an XHTTP, CDN, REALITY, Hysteria2 and mKCP link, each named r1 · <transport>"

echo "== relay_flags, by the relay's name: off= takes its paths, split keeps REALITY in the config, standby puts it last"
v2="relay/1 r2 fedcba9876543210 203.0.113.31 r2.example.com ${pbk} ab12 ${enc}"
a=$(cc SUBSCRIPTION=false "SECRET_RELAYS=$v1
$v2" "RELAY_FLAGS=# flags
r1 off=reality,mkcp split
r2 standby" -- --full phone)
[ ! -s "$work/err" ] || fail "relay_flags: said something: $(cat "$work/err")"
printf '%s\n' "$a" | links | grep -qE '#r1%20%C2%B7%20(reality|kcp)$' && fail "relay_flags: off=reality,mkcp left a link"
printf '%s\n' "$a" | links | grep -q '#r1%20%C2%B7%20xhttp$' || fail "relay_flags: off=reality,mkcp took the XHTTP link too"
printf '%s\n' "$a" | links | tail -n 1 | grep -q '#r2%20%C2%B7%20reality$' || fail "relay_flags: standby did not put r2's links last"
printf '%s\n' "$a" | config | jq -e '.outbounds[0].tag == "standby-relay-2"
  and ([.outbounds[] | select(.tag == "dotdash-relay-1")][0].streamSettings.finalmask.tcp[0].settings.packets == "tlshello")
  and ([.outbounds[].tag | select(. == "dotdash-relay-1-kcp")] == [])' >/dev/null ||
  fail "relay_flags: r2's outbound not first and outside dotdash-, r1's REALITY not kept split, or its mKCP kept"
out=$(cc SUBSCRIPTION=false "RELAYS=$v2 standby off=reality" -- --full phone)
grep -qF 'relays: line 1: standby goes in relay_flags for a relay/1 line; ignored' "$work/err" &&
  grep -qF 'relays: line 1: off goes in relay_flags for a relay/1 line; ignored' "$work/err" ||
  fail "relay_flags: a flag on a relay/1 line not said"
printf '%s\n' "$out" | links | grep -q '#r2%20%C2%B7%20reality$' || fail "relay_flags: a flag on a relay/1 line took effect"
out=$(cc "RELAYS=$v2" "RELAY_FLAGS=ghost standby
r2 fast off=bad!" -- --check)
grep -q '^warning: relay_flags: line 1: no relay in relays is named ghost' "$work/err" &&
  grep -q '^warning: relay_flags: line 2: fast is not standby' "$work/err" &&
  grep -q '^relay_flags: line 2: the off= of r2 is not' "$work/err" ||
  fail "relay_flags: a name, word or off= that is wrong not said as it should be: $(cat "$work/err")"

echo "== relay_flags via=: no link changes; a name of no relay, or its own, said; a malformed one fails; none at all said by --check"
a=$(cc SUBSCRIPTION=false "SECRET_RELAYS=$v1
$v2" -- --full phone)
b=$(cc SUBSCRIPTION=false "SECRET_RELAYS=$v1
$v2" "RELAY_FLAGS=r2 via=r1" -- --full phone)
[ ! -s "$work/err" ] || fail "via=: said something: $(cat "$work/err")"
[ "$a" = "$b" ] || fail "via=: the links or config changed"
cc "SECRET_RELAYS=$v1
$v2" "RELAY_FLAGS=r2 via=r1,r2,ghost
r1 via=r2!" -- --check >/dev/null || true
grep -q '^warning: relay_flags: line 1: r2 goes via itself; ignored' "$work/err" &&
  grep -q '^warning: relay_flags: line 1: r2 goes via ghost, but no relay in relays is named ghost' "$work/err" &&
  grep -q '^relay_flags: line 2: the via= of r1 is not <relay>\[,<relay>\]; ignored' "$work/err" &&
  ! grep -q 'r1, but\|no via=' "$work/err" ||
  fail "via=: a name of no relay, its own, or a malformed via= not said as it should be: $(cat "$work/err")"
cc "SECRET_RELAYS=$v1
$v2" -- --check >/dev/null
grep -q '^warning: relay_flags: no via=, so no relay.s list holds another relay' "$work/err" ||
  fail "via=: two relays and no via= not said by --check: $(cat "$work/err")"
cc "SECRET_RELAYS=$v1
$v2" -- --full phone >/dev/null
! grep -q 'no via=' "$work/err" || fail "via=: no via= said outside --check"

echo "== every path of a relay off in relay_flags (burnt, or a spare held back): no link, and no subscription URL through it"
dark="r1 off=reality,xhttp,mkcp,hysteria2,cdn:cdn-r.example.net"
out=$(cc SUBSCRIPTION=true "RELAYS=$v1" "RELAY_FLAGS=$dark" -- --full phone)
printf '%s\n' "$out" | grep -q 'through the relay r1' && fail "every path off: a subscription URL through the relay"
printf '%s\n' "$out" | links | grep -q '#r1%20' && fail "every path off: a link through the relay"
out=$(cc SUBSCRIPTION=true "RELAYS=$v1" "RELAY_FLAGS=${dark%,cdn:*}" -- phone)
printf '%s\n' "$out" | grep -q 'through the relay r1\.example\.com: ' || fail "a CDN left on: no subscription URL through the relay"
out=$(cc SUBSCRIPTION=true "RELAYS=$v1" "RELAY_FLAGS=$dark split" -- phone)
printf '%s\n' "$out" | grep -q 'through the relay r1\.example\.com: ' || fail "split, REALITY kept: no subscription URL through the relay"
cc SUBSCRIPTION=true "RELAYS=$v1" "RELAY_FLAGS=$dark" -- --relay r1 phone >/dev/null
grep -qF 'phone: no subscription URL through r1' "$work/err" || fail "--relay, every path off: not said"

echo "== malformed relay/1 lines: each left out, by its line number, and fails --check"
cc "RELAYS=relay/1 r3 0123456789abcdeF 203.0.113.32 r3.example.com ${pbk} ab12 ${enc}
relay/1 bad/name 0123456789abcdef 203.0.113.33 r4.example.com ${pbk} ab12 ${enc}
relay/1 r5 0123456789abcdef 203.0.113.34 203.0.113.34 ${pbk} ab12 ${enc}
relay/1 r6 0123456789abcdef 203.0.113.35 r6.example.com ${pbk} ab12
$v2
relay/1 R2 0123456789abcdef 203.0.113.36 r7.example.com ${pbk} ab12 ${enc}
relay/1 Phone 0123456789abcdef 203.0.113.37 r8.example.com ${pbk} ab12 ${enc} xhttp=a/b
relay/1 r9 0123456789abcdef 203.0.113.38 r9.example.com ${pbk} ab12 ${enc}" -- --check >/dev/null || true
for w in '1: its nonce is malformed' '2: its name is malformed' '3: its site is malformed' '4: a relay/1 line starts with 8 fields' \
  "6: its name is an earlier relay/1 line's" '7: its xhttp= path is malformed'; do
  grep -q "^relays: line $w" "$work/err" || fail "malformed relay/1: line ${w%%:*} not said, or said as a warning"
done
printf '0593b52c-b345-41cb-96b8-134724f6ca65 relay-r2\n' >"$work/secrets/vless_clients.alt"
docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/secrets/vless_clients.alt:/run/secrets/vless_clients:ro" \
  -v "$work/xray:/opt/xray:ro" -v "$root/bundles/server/tasks:/task:ro" -e DOMAIN=s.example.com -e HTTPS_PORT=443 \
  -e "RELAYS=$v2" "$caddy" sh /task/client-config.sh --check 2>&1 | grep -q '^relays: line 1: a device in vless_clients is named relay-r2' ||
  fail "a relay/1 line whose client name a device has: not said"

echo "== name: the server's own links named by it, numbered with several servers; a bad one refused"
out=$(cc SUBSCRIPTION=false NAME=s1 CDN_HOSTS=cdn1.example.net -- --full phone)
[ "$(printf '%s\n' "$out" | links | grep -cE '#s1%20%C2%B7%20(xhttp|reality|cdn)$')" = 3 ] || fail "name: the links are not named s1"
printf '%s\n' "$out" | links | grep -q '#server%20' && fail "name: a link still named server"
[ "$(cc SUBSCRIPTION=false NAME=s1 "SERVERS=self,s2.example.com" -- --full phone | links | grep -c '#s1%20[12]%20%C2%B7%20reality$')" = 2 ] ||
  fail "name: several servers not numbered s1 1, s1 2"
for bad in S1 1s s-1 abcdefghijklmnopq; do
  cc NAME=$bad -- --check >/dev/null 2>&1 && fail "name: $bad not refused"
  grep -q '^name is not 1 to 16 lowercase letters and digits' "$work/err" || fail "name: $bad refused unsaid"
done

echo "== --relay: that relay's URL and links alone"
out=$(cc SUBSCRIPTION=true "RELAYS=$v1
$v2" -- --relay r1 phone)
[ "$(printf '%s\n' "$out" | grep -c '^through the relay r1\.example\.com: https://r1\.example\.com/[0-9a-f]\{32\}$')" = 1 ] &&
  ! printf '%s\n' "$out" | grep -qE 'https://s\.example\.com|vless://' || fail "--relay: not the URL through r1 alone"
out=$(cc SUBSCRIPTION=true "RELAYS=$v1
$v2" -- --full --relay r1 phone)
[ -n "$(printf '%s\n' "$out" | links)" ] && ! printf '%s\n' "$out" | links | grep -qv '#r1%20%C2%B7%20' &&
  ! printf '%s\n' "$out" | grep -q '^{$' || fail "--full --relay: not r1's links alone, or a config"
out=$(cc SUBSCRIPTION=true "RELAYS=$v2" -- --relay r2 phone)
grep -qF 'phone: no subscription URL through r2' "$work/err" || fail "--relay: a relay with no site of its own not said"
cc "RELAYS=$v2" -- --relay ghost phone >/dev/null 2>&1 && fail "--relay: an unknown relay not refused"
grep -qF "no relay named 'ghost' in relays" "$work/err" || fail "--relay: an unknown relay refused unsaid"
out=$(cc SUBSCRIPTION=false "RELAYS=$v1
$v2" "POOLS=p1 laptop 203.0.113.30
p2 phone" -- --full --relay r1 phone)
[ -z "$(printf '%s\n' "$out" | links)" ] && grep -qF 'phone: nothing through r1' "$work/err" || fail "--relay: a pooled-out device got links"

echo "== relay-config: the server/1 line, its relay id the vectors' (relay-id.json)"
n=0
while read -r seed name nonce id; do
  n=$((n + 1))
  printf '%s' "$seed" >"$work/secrets/relay_seed"
  line=$(docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" -v "$root/bundles/server/tasks:/task:ro" \
    -e DOMAIN=s.example.com -e HTTPS_PORT=443 -e NAME=s1 -e "SERVERS=self, s2.example.com" -e XHTTP_REALITY_PORT=8443 \
    -e "RELAYS=# a comment
relay/1 ${name} ${nonce} 203.0.113.30 r1.example.com ${pbk} ab12 ${enc}" "$caddy" sh /task/relay-config.sh "$name" 2>"$work/err") ||
    fail "relay-config, vector $n: failed: $(cat "$work/err")"
  set -- $line
  [ "$#" = 9 ] && [ "$1 $2 $3 $4 $6" = "server/1 s1 s.example.com,s2.example.com 443 ab12" ] && [ "$8" = "$id" ] &&
    [ "$9" = xr=8443,aaaa1111bbbb2222 ] && [ "${7#mlkem768x25519plus.}" != "$7" ] ||
    fail "relay-config, vector $n: not server/1 s1 <hosts> 443 <pbk> ab12 <enc> $id xr=8443,<path>: $line"
done < <(jq -r '.vectors[] | "\(.seed) \(.name) \(.nonce) \(.id)"' .github/tests/relay-id.json)
[ "$n" -ge 6 ] || fail "relay-config: fewer than 6 vectors read"
docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" -v "$root/bundles/server/tasks:/task:ro" \
  -e DOMAIN=s.example.com -e HTTPS_PORT=443 -e NAME=s1 -e "RELAYS=$v2" "$caddy" sh /task/relay-config.sh phone >"$work/out" 2>"$work/err" &&
  fail "relay-config: a name with no relay/1 line, and not refused"
[ ! -s "$work/out" ] && grep -qF "no relay/1 line in relays names 'phone': on the relay, sudo morzer task run relay-entry --output" "$work/err" ||
  fail "relay-config: a name with no relay/1 line, refused unsaid or with output"
docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" -v "$root/bundles/server/tasks:/task:ro" \
  -e DOMAIN=s.example.com -e HTTPS_PORT=443 -e "RELAYS=$v2" "$caddy" sh /task/relay-config.sh r2 >/dev/null 2>"$work/err" &&
  fail "relay-config: no name, and not refused"
grep -qF 'this server group has no name' "$work/err" || fail "relay-config: no name, refused unsaid"

echo "== device-pseudonyms: each device's the vectors' (relay-id.json), one by name or pseudonym, a nameless one none"
mkdir -p "$work/ps"
dp() { # <args...>: device-pseudonyms with the secrets in $work/ps
  docker run --rm -v "$work/ps:/run/secrets:ro" -v "$root/bundles/server/tasks:/task:ro" "$caddy" sh /task/device-pseudonyms.sh "$@" 2>"$work/err"
}
n=0
while read -r seed name want; do
  n=$((n + 1))
  printf '%s' "$seed" >"$work/ps/relay_seed"
  printf '0593b52c-b345-41cb-96b8-134724f6ca65 %s mobile\n# a comment\n1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b\n' "$name" >"$work/ps/vless_clients"
  chmod 644 "$work"/ps/*
  [ "$(dp)" = "$want $name" ] || fail "device-pseudonyms, vector $n: not '$want $name': $(dp)"
  [ "$(dp "$want")" = "$want $name" ] && [ "$(dp "$name")" = "$want $name" ] || fail "device-pseudonyms, vector $n: not found by pseudonym and name"
done < <(jq -r '.pseudonyms[] | "\(.seed) \(.name) \(.pseudonym)"' .github/tests/relay-id.json)
[ "$n" -ge 5 ] || fail "device-pseudonyms: fewer than 5 vectors read"
dp ghost >"$work/out" && fail "device-pseudonyms: a name no device has, and not refused"
[ ! -s "$work/out" ] && grep -qF "no device in vless_clients is named 'ghost'" "$work/err" || fail "device-pseudonyms: a name no device has, refused unsaid or with output"

echo "== ids at relays: the vectors' (relay-id.json); every link and outbound through a relay carries the device's, a server's its own"
ar() { # <device id>: its id at relays, as relays.sh derives it from the relay_seed in $work/secrets
  docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$root/bundles/server/tasks:/task:ro" "$caddy" sh -c '. /task/relays.sh; at_relay "$1"' sh "$1"
}
n=0
while read -r seed id want; do
  n=$((n + 1))
  printf '%s' "$seed" >"$work/secrets/relay_seed"
  [ "$(ar "$id")" = "$want" ] || fail "at_relay, vector $n: $(ar "$id"), not $want"
done < <(jq -r '.device_ids[] | "\(.seed) \(.id) \(.at_relay)"' .github/tests/relay-id.json)
[ "$n" -ge 3 ] || fail "at_relay: fewer than 3 vectors read"
printf 0000000000000000000000000000000000000000000000000000000000000000 >"$work/secrets/relay_seed"
phone=0593b52c-b345-41cb-96b8-134724f6ca65
rid=$(ar "$phone")
out=$(cc SUBSCRIPTION=false "RELAYS=$v1 origin=o.example.org" -- --full phone)
who() { links | sed -E 's#^[a-z0-9]+://([^@]*)@.*#\1#' | sort -u; }
[ "$(printf '%s\n' "$out" | grep '#r1%20' | who)" = "$rid" ] || fail "ids at relays: a link through the relay logs in by another id than the device's there"
[ "$(printf '%s\n' "$out" | grep -v '#r1%20' | who)" = "$phone" ] || fail "ids at relays: a server's link logs in by another id than the device's own"
printf '%s\n' "$out" | config | jq -e --arg r "$rid" --arg p "$phone" '[.outbounds[] | select(.tag | test("relay"))] as $at
  | ($at | length) >= 5 and ([$at[] | .settings.id // .streamSettings.hysteriaSettings.auth] | unique) == [$r]
  and ([.outbounds[] | select(.protocol == "vless" and (.tag | test("relay") | not)) | .settings.id] | unique) == [$p]' >/dev/null ||
  fail "ids at relays: the relay's outbounds do not log in by the device's id there alone, or the servers' by its own"

echo "== relays: the secret while the parameter holds no line; the parameter, warned of, while it does"
rs="relay/1 rs 0123456789abcdef 203.0.113.50 rs.example.com ${pbk} ab12 ${enc}"
out=$(cc SUBSCRIPTION=false NAME=s1 "SECRET_RELAYS=$rs" "RELAYS=# a comment" -- --full phone)
grep -q '#rs%20%C2%B7%20reality$' <<<"$out" || fail "relays: the secret's relay gives no link while the parameter holds no line"
! grep -qF 'the parameter is read' "$work/err" || fail "relays: the parameter warned of while it holds no line"
out=$(cc SUBSCRIPTION=false NAME=s1 "SECRET_RELAYS=$rs" "RELAYS=$relay" -- --full phone)
! grep -q '#rs%20' <<<"$out" || fail "relays: the secret read while the parameter holds a line"
grep -qF 'the parameter is read for this release only' "$work/err" || fail "relays: the parameter in use, and not warned of"

echo "== Hysteria2: each device's password derived from its id, under hysteria2_key or a relay's key, as the image derives it"
vec=$(docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$root/bundles/server/tasks:/task:ro" -e DOMAIN=s.example.com -e HTTPS_PORT=443 \
  "$caddy" sh -c '. /task/common.sh; hy2_auth 3F2C1F0E-8A4B-4C1D-9E2F-0A1B2C3D4E5F; hy2_auth 3f2c1f0e-8a4b-4c1d-9e2f-0a1b2c3d4e5f 45d970499027a062c939533ab9e97f374fbbcf1f879add829a1483a121ea2ad5')
[ "$vec" = "6df141e65b482d93ce0947a55a898de0
0ce0232c4255c6d45c1b493b2fe01806" ] || fail "hy2_auth: not the image's vectors: $vec"
phone=0593b52c-b345-41cb-96b8-134724f6ca65
pw=$(xe hysteria2-auth /run/secrets/hysteria2_key "$phone")
rk=$(printf '%064d' 5) rp=$(printf '%064d' 7)
printf %s "$rk" >"$work/rk" && chmod 644 "$work/rk"
# Through a relay, the password derives from the device's id there.
rpw=$(docker run --rm -v "$work/rk:/rk:ro" -v "$work/xray:/opt/xray:ro" "$caddy" /opt/xray/xray-entrypoint hysteria2-auth /rk "$rid")
hy2_relays="relay/1 keyed 0123456789abcdef 203.0.113.40 keyed.example.com ${pbk} ab12 ${enc} xhttp=0a0b hy2=8443,${rk}
relay/1 old 0123456789abcdef 203.0.113.41 old.example.com ${pbk} ab12 ${enc} xhttp=0c0d hy2=8444"
out=$(cc SUBSCRIPTION=false HYSTERIA2_PORT=443 "SECRET_RELAYS=$hy2_relays" -- --full phone)
hy2=$(printf '%s\n' "$out" | links | grep '^hysteria2://')
grep -q "^hysteria2://${pw}@s\.example\.com:443/?sni=s\.example\.com#" <<<"$hy2" || fail "hysteria2: the server's link does not log in with the device's password"
grep -q "^hysteria2://${rpw}@203\.0\.113\.40:8443/?sni=keyed\.example\.com#" <<<"$hy2" || fail "hysteria2: a relay's link does not log in with the password under its key"
grep -q "^hysteria2://${rid}@203\.0\.113\.41:8444/?sni=old\.example\.com#" <<<"$hy2" || fail "hysteria2: a relay from before keys does not take the id at relays"
[ "$(grep -c "^hysteria2://\(${phone}\|${rid}\)@" <<<"$hy2")" = 1 ] || fail "hysteria2: an id logs in somewhere but a relay from before keys"
printf '%s\n' "$out" | config | jq -e --arg s "$pw" --arg r "$rpw" --arg id "$rid" '
  [.outbounds[] | select(.protocol == "hysteria") | {(.tag): .streamSettings.hysteriaSettings.auth}] | add
  == {"dotdash-1-hy2": $s, "dotdash-relay-1-hy2": $r, "dotdash-relay-2-hy2": $id}' >/dev/null ||
  fail "hysteria2: the outbounds do not log in as their links do"

echo "== hysteria2_cert=own: each server's link and outbound pin its own certificate, a relay's its hy2= pin"
p1=$(xe hysteria2-pin /run/secrets/hysteria2_seed s.example.com)
p2=$(xe hysteria2-pin /run/secrets/hysteria2_seed s2.example.com)
[ "$p1" != "$p2" ] && [ ${#p1} = 64 ] || fail "own: the image gave no pins, or one for both: $p1 $p2"
own="relay/1 own 0123456789abcdef 203.0.113.40 own.example.com ${pbk} ab12 ${enc} xhttp=0a0b hy2=8443,${rk},${rp}
relay/1 site 0123456789abcdef 203.0.113.41 site.example.com ${pbk} ab12 ${enc} xhttp=0c0d hy2=8444,${rk}
relay/1 bad 0123456789abcdef 203.0.113.42 bad.example.com ${pbk} ab12 ${enc} xhttp=0e0f hy2=8445,ABCD
relay/1 more 0123456789abcdef 203.0.113.43 more.example.com ${pbk} ab12 ${enc} xhttp=1a1b hy2=8446,${rk},${rp},${rp}"
out=$(cc SUBSCRIPTION=false HYSTERIA2_PORT=443 HYSTERIA2_CERT=own "SERVERS=self,s2.example.com,192.0.2.7" "SECRET_RELAYS=$own" -- --full phone)
hy2=$(printf '%s\n' "$out" | links | grep '^hysteria2://')
grep -q "@s\.example\.com:443/?sni=s\.example\.com&pinSHA256=${p1}#" <<<"$hy2" || fail "own: this server's link does not pin its certificate"
grep -q "@s2\.example\.com:443/?sni=s2\.example\.com&pinSHA256=${p2}#" <<<"$hy2" || fail "own: another server's link does not pin its own certificate"
grep -q '@192\.0\.2\.7:' <<<"$hy2" && fail "own: a server named by its address, which has no certificate of its own, got a Hysteria2 link"
grep -qF 'servers: 192.0.2.7 is no DNS name' "$work/err" || fail "own: a server named by its address not said: $(cat "$work/err")"
grep -q "^hysteria2://${rpw}@203\.0\.113\.40:8443/?sni=own\.example\.com&pinSHA256=${rp}#" <<<"$hy2" || fail "own: a relay's link does not pin its hy2= pin"
grep -q "@203\.0\.113\.41:8444/?sni=site\.example\.com#" <<<"$hy2" || fail "own: a relay with no pin gets a pinned link, or none"
grep -q '@203\.0\.113\.4[23]:' <<<"$hy2" && fail "own: a relay with a malformed hy2= got a Hysteria2 link"
for r in 203.0.113.42 203.0.113.43; do
  grep -qF "the hy2= field of $r is not <port>[,<key>[,<pin>]]; no Hysteria2 link through it" "$work/err" ||
    fail "own: the malformed hy2= of $r not said: $(cat "$work/err")"
done
printf '%s\n' "$out" | config | jq -e --arg s "$p1" --arg s2 "$p2" --arg r "$rp" '
  [.outbounds[] | select(.protocol == "hysteria") | {(.tag): .streamSettings.tlsSettings.pinnedPeerCertSha256}] | add
  == {"dotdash-1-hy2": $s, "dotdash-2-hy2": $s2, "dotdash-relay-1-hy2": $r, "dotdash-relay-2-hy2": null}' >/dev/null ||
  fail "own: the Hysteria2 outbounds do not pin as their links do"
out=$(cc SUBSCRIPTION=false HYSTERIA2_PORT=443 HYSTERIA2_CERT=site "SERVERS=self,s2.example.com" -- --full phone)
printf '%s\n' "$out" | grep -q 'pinSHA256\|pinnedPeerCertSha256' && fail "site: something pinned"
cc HYSTERIA2_PORT=443 HYSTERIA2_CERT=own "SERVERS=self,192.0.2.7" -- --check >/dev/null &&
  grep -qxF 'warning: servers: 192.0.2.7 is no DNS name, which hysteria2_cert=own'"'"'s certificate needs; no Hysteria2 link to it' "$work/err" ||
  fail "own: --check fails on a server named by its address, or doesn't warn of it: $(cat "$work/err")"

echo "== the facts' exit.direct: true while a line of the upstream group is direct, as the gate splits it, or the exit was found less than 60 s after the upstreams last changed"
mkdir -p "$work/exit"
printf 203.0.113.7 >"$work/exit/title"
chmod 644 "$work/exit/title"
mark() { # <want> <seconds the exit was found after the upstreams changed> <upstreams, printf %b> <what>
  local got
  printf '%b' "$3" >"$work/secrets/upstreams"
  chmod 644 "$work/secrets/upstreams"
  touch -d @1800000000 "$work/secrets/upstreams"
  touch -d "@$((1800000000 + $2))" "$work/exit/title"
  got=$(docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" -v "$work/exit:/exit:ro" \
    -v "$root/bundles/server/tasks:/task:ro" -e DOMAIN=s.example.com -e HTTPS_PORT=443 "$caddy" sh /task/facts.sh 2>/dev/null |
    jq -c .exit.direct)
  [ "$got" = "$1" ] || fail "facts: $4: exit.direct is ${got:-absent}, not $1"
}
proxy='socks5://u:p@192.0.2.1:1080 name=a\n'
mark false 60 "$proxy" "a proxy alone, its exit found a minute on"
mark true 59 "$proxy" "an exit found less than a minute after the lines changed, maybe the old lines'"
mark true -600 "$proxy" "an exit found before the lines changed"
mark true 600 "${proxy}name=home | direct\n" "a direct line behind a proxy"
mark true 600 "${proxy}direct name=home\n" "a direct line, its tags after it"
mark false 600 "${proxy}name=home6 group=ipv6|direct\n" "a direct line for IPv6 alone"
mark true 600 "${proxy}group=ipv6,upstream|direct\n" "a direct line in both groups"
mark true 600 'socks5://u:p@192.0.2.1:1080\r\ndirect\r\n' "CRLF line ends"
mark true 600 "${proxy}name=home |\xc2\xa0direct\n" "a non-breaking space before direct"
mark false 600 "${proxy}# name=home | direct\n" "a direct line commented out"
mark false 600 'socks5://u:direct@192.0.2.1:1080\n' "direct as a password"
rm -f "$work/secrets/upstreams"

echo "== the facts' load: the host's CPU and memory counters from /proc/stat and /proc/meminfo (stubs mounted over them), and none, with a word on stderr, when one cannot be read or a value is missing"
printf 'cpu  100 2 30 400 50 6 7 8 9 10\ncpu0 50 1 15 200 25 3 3 4 4 5\ncpu1 50 1 15 200 25 3 4 4 5 5\nintr 1 2\n' >"$work/stat"
printf 'MemTotal:        1003520 kB\nMemFree:            1000 kB\nMemAvailable:     412345 kB\n' >"$work/meminfo"
printf 'MemTotal:        1003520 kB\nMemAvailable:          x kB\n' >"$work/meminfo-nan"
: >"$work/stat-empty"
cp "$work/stat" "$work/stat-unreadable"
chmod 644 "$work/stat" "$work/meminfo" "$work/meminfo-nan" "$work/stat-empty"
chmod 000 "$work/stat-unreadable"
load() { # <want: the load as jq -c prints it, or none> <what> <docker run's mounts>
  local want=$1 what=$2 out
  shift 2
  out=$(docker run --rm -v "$work/secrets:/run/secrets:ro" -v "$work/xray:/opt/xray:ro" -v "$root/bundles/server/tasks:/task:ro" "$@" \
    -e DOMAIN=s.example.com -e HTTPS_PORT=443 "$caddy" sh /task/facts.sh 2>"$work/err") || { fail "facts: $what: the task failed: $(cat "$work/err")"; return; }
  [ "$(jq -r 'if has("load") then .load | tojson else "none" end' <<<"$out")" = "$want" ] || fail "facts: $what: the load is not $want: $out"
  if [ "$want" = none ]; then
    grep -qxF 'facts: no load this time' "$work/err" || fail "facts: $what: no word on stderr: $(cat "$work/err")"
  elif grep -qF 'no load' "$work/err"; then
    fail "facts: $what: a word of no load with the load there"
  fi
}
# total: user through steal (100+2+30+400+50+6+7+8), idle: idle and iowait.
load '{"cores":2,"cpu":{"total":603,"idle":450,"si":7,"steal":8},"mem":{"total":1003520,"available":412345}}' "two cores" \
  -v "$work/stat:/proc/stat:ro" -v "$work/meminfo:/proc/meminfo:ro"
load none "an empty /proc/stat" -v "$work/stat-empty:/proc/stat:ro"
# Run as nobody, whom mode 000 keeps out, as root it would not.
load none "a /proc/stat it cannot read" --user 65534:65534 -v "$work/stat-unreadable:/proc/stat:ro"
load none "a MemAvailable that is no number" -v "$work/meminfo-nan:/proc/meminfo:ro"

echo "== the golden: every transport, profile and relays field, pools, cdn_extra, kinds, direct=false, several servers"
gold() { # <case> <env assignments...> -- <client-config arguments...>: the case's exit code, stdout and stderr, appended to $work/golden
  local name=$1 rc=0
  shift
  cc "$@" >"$work/out" || rc=$?
  { printf '=== %s\n--- exit %s\n' "$name" "$rc"; cat "$work/out"; echo "--- stderr"; cat "$work/err"; } >>"$work/golden"
}
: >"$work/golden"
nonce=0123456789abcdef
relays="# relays: every field
relay/1 a $nonce 203.0.113.1 a.example.com ${pbk} 0123456789abcdef ${enc}
relay/1 edge $nonce 203.0.113.2 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 kcp=9447,dtls,00112233445566778899aabbccddeeff hy2=8443,$(printf '%064d' 3) cdn=cdn-r1.example.net,cdn-r2.example.net cdnpath=cccc3333dddd4444eeee5555 origin=o1.example.org,o2.example.org/e/tok/s/

relay/1 q $nonce 203.0.113.3 q.example.com ${pbk} 01 none kcp=9448,wireguard,abcdef,quic
relay/1 p $nonce 203.0.113.4 p.example.com ${pbk} 02 ${enc} xhttp=0123abcd cdn=cdn-p.example.net kcp=9449,none,ff00
relay/1 hidden $nonce 203.0.113.5 c.example.com ${pbk} 03 ${enc} xhttp=0a0b cdn=cdn-c.example.net cdn-only
relay/1 x $nonce 203.0.113.6 x.example.com ${pbk} 04 ${enc} xhttp=0c0d kcp=9450,srtp,aa hy2=9443
relay/1 y $nonce 203.0.113.7 y.example.com ${pbk} 05 ${enc} xhttp=0e0f kcp=9451,utp,bb hy2=9444
relay/1 z $nonce 203.0.113.8 z.example.com ${pbk} 06 ${enc}
relay/1 spare $nonce 203.0.113.9 s.example.com ${pbk} 07 ${enc} xhttp=1a1b cdn=cdn-s.example.net cdnpath=abab hy2=443 kcp=9452,wechat,cc
relay/1 t $nonce 2001:db8::9 t.example.com ${pbk} 08 ${enc}"
flags="x off=reality,xhttp
y off=mkcp,hysteria2 split
z off=reality split
spare standby
t standby"
# Each said, and left out or cut down to what holds.
bad="relay/1 twin $nonce 203.0.113.10 d.example.com ${pbk} 09 ${enc}
relay/1 TWIN $nonce 203.0.113.11 e.example.com ${pbk} 0a ${enc}
relay/1 f $nonce 203.0.113.12 f.example.com ${pbk} 0b ${enc} kcp=9453,dtls
relay/1 g $nonce 203.0.113.13 g.example.com ${pbk} 0c ${enc} hy2=99999
relay/1 h $nonce 203.0.113.14 h.example.com ${pbk} 0d ${enc} hy2=8443
relay/1 i $nonce 203.0.113.15 i.example.com ${pbk} 0e ${enc} cdn=bad_name!
relay/1 j $nonce 203.0.113.16 j.example.com ${pbk} 0f ${enc} cdn=cdn-j.example.net
relay/1 k $nonce 203.0.113.17 k.example.com ${pbk} 10 ${enc} xhttp=2a2b cdn=cdn-k.example.net cdnpath=not/hex
relay/1 l $nonce 203.0.113.18 l.example.com ${pbk} 11 ${enc} xhttp=3a3b origin=o3.example.org
relay/1 m $nonce 203.0.113.19 m.example.com ${pbk} 12 ${enc} xhttp=4a4b cdnpath=5a5b origin=,bad
relay/1 n $nonce 203.0.113.20 n.example.com ${pbk} 13 ${enc}
relay/1 o $nonce 203.0.113.21 o.example.com ${pbk} 14 ${enc}
relay/1 p2 $nonce 203.0.113.22 p2.example.com ${pbk} 15 ${enc} cdn-only
relay/1 q2 $nonce 203.0.113.23 q2.example.com ${pbk} 16 ${enc} cdn_path=abc
relay/1 bs $nonce 203.0.113.24 bad\"site ${pbk} 17 ${enc}
relay/1 short $nonce 203.0.113.25 short.example.com
203.0.113.26 old.example.com ${pbk} 18 ${enc} own-site 5a5b name=old"
bad_flags="n off=Bad!
o off=reality,foo"
pools="p1 phone 203.0.113.2 cdn-r1.example.net o2.example.org scdn1.example.net
p2 laptop 203.0.113.3 cdn-r2.example.net # a comment
# a pool of nothing
p3 nobody.example.net"
extra='scdn2.example.net {"uplinkHTTPMethod": "GET", "uplinkChunkSize": 2048}
o2.example.org {
  "mode": "packet-up",
  "xPaddingKey": "_t"
}
cdn-r2.example.net {"mode": broken}
bad"host {"a": 1}
cdn-p.example.net notjson'
fleet=("RELAYS=$relays" "RELAY_FLAGS=$flags" "POOLS=$pools" "CDN_HOSTS=scdn1.example.net, scdn2.example.net,bad_x" "CDN_EXTRA=$extra")
profiles=(XHTTP_REALITY_PORT=8443 KCP_PORT=8447 HYSTERIA2_PORT=443 XDNS_DOMAIN=t)
gold "plain" SUBSCRIPTION=false -- --full phone
gold "--local-auth" SUBSCRIPTION=false -- --local-auth phone
gold "subscriptions, the URLs" SUBSCRIPTION=true --
gold "subscriptions, --full, entry_port 8443" SUBSCRIPTION=true ENTRY_PORT=8443 -- --full phone
gold "every profile" "${profiles[@]}" XDNS_TTI=100 "XDNS_RESOLVERS=udp://1.1.1.1:53,https://dns.example/dns-query" -- --full phone
gold "mkcp quic, header none" KCP_PORT=8447 KCP_HEADER=none KCP_OPEN=quic -- --full laptop
gold "several servers, hello split" "SERVERS=self, s2.example.com" HELLO_SPLIT=true \
  XHTTP_REALITY_PORT=8443 KCP_PORT=8447 KCP_OPEN=quic HYSTERIA2_PORT=8448 -- --full phone
gold "the fleet, every device" SUBSCRIPTION=true KCP_PORT=8447 HYSTERIA2_PORT=443 "${fleet[@]}" -- --full
gold "the fleet, several servers and every profile, by uuid" SUBSCRIPTION=true "SERVERS=self,s2.example.com" \
  "${profiles[@]}" "${fleet[@]}" -- --full 2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c
gold "the fleet, the URLs" SUBSCRIPTION=true "${fleet[@]}" --
gold "the fleet, direct=false" SUBSCRIPTION=true DIRECT=false "${profiles[@]}" "${fleet[@]}" -- --full phone
gold "relays lines said, then left out or cut down" "RELAYS=$bad" "RELAY_FLAGS=$bad_flags" -- --full phone
gold "direct=false, nothing else" SUBSCRIPTION=true DIRECT=false -- --full phone
gold "direct=false, no subscriptions" SUBSCRIPTION=false DIRECT=false "CDN_HOSTS=scdn1.example.net" -- --full
gold "the DNS tunnel with a standby relay" XDNS_DOMAIN=tun.example.org \
  "RELAYS=relay/1 a $nonce 203.0.113.1 a.example.com ${pbk} 01 ${enc}
relay/1 t $nonce 2001:db8::9 t.example.com ${pbk} 08 ${enc}" "RELAY_FLAGS=t standby" -- --full phone
gold "servers naming none" "SERVERS= , " -- --full phone
gold "no such client" -- --full nobody
gold "xdns_tti out of range" XDNS_DOMAIN=t XDNS_TTI=5 -- --full phone
gold "a bad xdns_resolvers" XDNS_DOMAIN=t XDNS_RESOLVERS=dns.example -- --full phone
gold "entry_port not a port" ENTRY_PORT=x -- --full phone
gold "--check, the fleet" SUBSCRIPTION=true "${profiles[@]}" "${fleet[@]}" -- --check
gold "--check, every line said" "RELAYS=$bad" "RELAY_FLAGS=$bad_flags" -- --check
# off=cdn:<name>: that CDN's links and outbounds go, under every path of the
# name, the rest keep their numbers, a pool may still name it, and a cdn-only
# relay left with none goes, unsaid.
gold "off= names CDNs" "POOLS=p1 phone a.example.net d1.example.net" "RELAYS=relay/1 r $nonce 203.0.113.2 r.example.com ${pbk} ab12 ${enc} xhttp=aaaa1111bbbb2222 kcp=9447,dtls,aa cdn=a.example.net,b.example.net cdnpath=cccc3333dddd4444eeee5555 origin=o.example.org,o.example.org/e/x/
relay/1 c $nonce 203.0.113.3 c.example.com ${pbk} 01 ${enc} xhttp=0a0b cdn=c.example.net cdn-only
relay/1 d $nonce 203.0.113.4 d.example.com ${pbk} 02 ${enc} xhttp=0c0d cdn=d1.example.net,d2.example.net cdn-only
relay/1 e $nonce 203.0.113.5 e.example.com ${pbk} 03 ${enc}
relay/1 f $nonce 203.0.113.6 f.example.com ${pbk} 04 ${enc}" "RELAY_FLAGS=r off=cdn:a.example.net,cdn:o.example.org,mkcp
c off=cdn:c.example.net
d off=cdn:d1.example.net
e off=reality,cdn:a..b
f off=cdn:Bad_host!" -- --full phone
gold "relay/1 lines, relay_flags, a name" SUBSCRIPTION=true NAME=s1 "SERVERS=self,s2.example.com" KCP_PORT=8447 \
  "RELAYS=$v1
$v2
relay/1 r3 0011223344556677 2001:db8::30 r3.example.com ${pbk} 0a ${enc} xhttp=0a0b cdn=cdn-3.example.net cdn-only" "RELAY_FLAGS=r1 off=hysteria2 split
r2 standby" -- --full
gold "--relay r1, the URLs" SUBSCRIPTION=true NAME=s1 "RELAYS=$v1
$v2" -- --relay r1
gold "hysteria2_cert=own, several servers and relays' pins" SUBSCRIPTION=true HYSTERIA2_PORT=443 HYSTERIA2_CERT=own \
  "SERVERS=self,s2.example.com,192.0.2.7" "SECRET_RELAYS=$own" -- --full phone
golden=.github/tests/client-config.golden
if [ "${UPDATE_GOLDEN:-}" = 1 ]; then
  cp "$work/golden" "$golden"
  echo "client-config: the golden written to $golden"
elif ! diff -u "$golden" "$work/golden" >"$work/golden.diff"; then
  head -n 200 "$work/golden.diff" >&2
  fail "the golden: the output changed (above); if meant, run again with UPDATE_GOLDEN=1 and commit its diff"
fi

echo "== the client smoke's stand-in: this REALITY link and these outbounds, its values left out"
out=$(cc SUBSCRIPTION=false DOMAIN=www.gstatic.com ENTRY_PORT=9443 -- --full phone)
obs=$(printf '%s\n' "$out" | config | jq -c '[.outbounds[] | select(.tag == "dotdash-1-reality" or .protocol == "dns")]')
blank=$(jq -r '.[0] | "s/\(.settings.id)/{id}/g; s/\(.settings.encryption)/{enc}/g; s/\(.streamSettings.realitySettings.password)/{pbk}/g"' <<<"$obs")
got=$(printf '%s\n%s\n' "$(printf '%s\n' "$out" | links | grep '#server%20%C2%B7%20reality$')" "$obs" | sed "$blank
  s/@www\.gstatic\.com:/@{host}:/; s/\"address\":\"www\.gstatic\.com\"/\"address\":\"{host}\"/; s/sid=ab12&/sid={sid}\&/; s/\"shortId\":\"ab12\"/\"shortId\":\"{sid}\"/")
[ "$got" = "$(cat .github/client-smoke.d/pre-apply/server.txt)" ] ||
  fail "the client smoke's stand-in is not client-config's; .github/client-smoke.d/pre-apply/server.txt should read:
$got"

[ "$failed" = 0 ] && echo "client-config: all cases pass"
exit "$failed"
