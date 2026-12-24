#!/usr/bin/env bash
# The tun profile on a Mac: utun99 comes up, apps' lookups get Xray's fake
# addresses from the system resolver, and a plain request, with no proxy
# settings, goes through dotdash; with Xray up, with no links, with Xray
# stopped by morzer stop or its job killed, and through an update with the
# kill switch and Xray restarting, nothing gets out around dotdash, by TCP,
# UDP or port 53, nor from a socket bound to the Mac's interface, as a sink
# only that way reaches shows by what it logs, not by a request failing;
# killswitch=off takes the kill switch's pf rules out and killswitch=on puts
# them back; and back on the base files the TUN, its resolver and the rules
# are gone. Rules for programs are checked in both modes, through the proxy
# port before the profile is set, and under it. The stand-in server and the
# runner's own way out around the kill switch are pre-apply/10-server.sh's.
#
# The leak oracle's sink is a capture on the runner's own interface, the one
# its default route leaves by, of every packet for 198.51.100.10, an address
# with no route but the default: a packet pf drops never reaches the
# interface, so what it logs left the Mac. It logs each packet's source,
# protocol and port, a SYN that never gets an answer too. Through dotdash, a
# packet reaches it from 198.51.100.20, the stand-in's own address; from
# anywhere else it went around dotdash. The probes run as user nobody, as the
# rig's anchor lets the runner's user and _mdnsresponder out ahead of the
# kill switch.
# shellcheck source=/dev/null
. "${SMOKE_LIB}"
set -euo pipefail
ANCHOR=com.apple/dotdash-client
XRAY=system/dev.morzer.dotdash-client.xray
work=${RUNNER_TEMP:?}/client-mac-rig
sink=198.51.100.10
server=198.51.100.20
iface=$(route -n get default | awk '/interface:/ { print $2 }')
py=$(command -v python3)

fake() { # <name>: the address the system resolver gives it
  dscacheutil -q host -a name "$1" | awk '/^ip_address:/ { print $2; exit }'
}
rules() { sudo pfctl -a "${ANCHOR}" -s rules 2>/dev/null | grep -c . || true; }
through() { # <tries>: poll, 2 s apart, for a plain request going through the TUN; its status and address in out
  for _ in $(seq "$1"); do
    out=$(curl -s -o /dev/null -w '%{http_code} %{remote_ip}' --max-time 15 https://cp.cloudflare.com/generate_204 || true)
    [ "${out% *}" = 204 ] && [[ ${out#* } == 198.1[89].* ]] && return 0
    sleep 2
  done
  return 1
}

standin() { # <stop|start>: the stand-in server, its Xray included
  case $1 in
  stop)
    pkill -f "${work}/payload/usr/local/bin/" || true
    for _ in $(seq 20); do nc -z 127.0.0.1 9443 2>/dev/null || return 0; sleep 0.5; done
    die "the stand-in server is still on 9443" ;;
  start)
    nohup env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin XRAY_SOURCE_DIR="${work}/server" XRAY_RUNTIME_DIR="${work}/run" \
      "${work}/payload/usr/local/bin/xray-entrypoint" run >>"${work}/server.log" 2>&1 &
    for _ in $(seq 20); do nc -z 127.0.0.1 9443 2>/dev/null && return 0; sleep 0.5; done
    die "the stand-in server is not back on 9443" ;;
  esac
}

# App rules: curl is the program they name, and the runner's python3, whose
# binary is in no folder of theirs, the control. Each asks for the same thing
# by name, over plain HTTP, and Xray's log names the rule that took it.
xlog() { sudo morzer logs xray --tail 0 2>&1; }
asks() { # <curl|python> <host>: 204 or none in got, the log's route for it in route
  local from
  from=$(xlog | wc -l)
  case $1 in
  curl) got=$(http_proxy=${via} /usr/bin/curl -s -o /dev/null -w '%{http_code}' --max-time 8 "http://$2/generate_204" || true) ;;
  python) got=$(http_proxy=${via} "${py}" -I -c '
import sys, urllib.request
print(urllib.request.urlopen(sys.argv[1], timeout=8).status)' "http://$2/generate_204" 2>/dev/null || true) ;;
  esac
  [ "${got}" = 204 ] || got=none
  route=$(xlog | tail -n "+$((from + 1))" | grep -E 'Hit route rule|default route for' | grep -F "tcp:$2:80" | tail -n 1 || true)
}
takes() { # <curl|python> <host> <204|none> <route>: poll, past the minute Xray keeps this Mac's addresses for
  local end=$((SECONDS + 90))
  while asks "$1" "$2"; [ "${got}" != "$3" ] || [[ ${route} != *"$4"* ]]; do
    [ "${SECONDS}" -lt "${end}" ] || die "${mode}: $1 to $2 got ${got}, not $3 by $4: ${route:-no route in the log}: $(xlog | grep -i 'process' | tail -n 3)"
    sleep 2
  done
}
rule() { printf '%s\n' "$2" | sudo morzer config set --set-file "$1=-" >/dev/null || die "${mode}: $1 did not take $2"; }
refuses() { # <line> <message>: block_rules refuses the line, saying why and naming it, and stays as it was
  local out was
  was=$(sudo morzer config get block_rules)
  ! out=$(printf '%s\n' "$1" | sudo morzer config set --set-file block_rules=- 2>&1) || die "block_rules took $1"
  grep -qF "$2$1" <<<"${out}" || die "the refusal of $1 does not say \"$2\" and the line: ${out}"
  [ "$(sudo morzer config get block_rules)" = "${was}" ] || die "the refused $1 changed block_rules"
}
apps() { # <mode> [<proxy>]
  mode=$1 via=${2-}
  rule block_rules PROCESS-PATH,/usr/bin/curl
  takes curl cp.cloudflare.com none '[block-1] so taking detour [block]'
  takes python cp.cloudflare.com 204 '[default] so taking detour [dotdash-'
  rule block_rules PROCESS-PATH,/usr/bin/
  takes curl cp.cloudflare.com none '[block-1] so taking detour [block]'
  takes python cp.cloudflare.com 204 '[default] so taking detour [dotdash-'
  sudo morzer config unset block_rules >/dev/null || die "${mode}: could not unset block_rules"
  # With the stand-in stopped, only what goes direct gets out: curl, to one
  # name by the AND and to another by the rule for it alone.
  rule direct_rules $'AND,((PROCESS-NAME,curl),(DOMAIN-SUFFIX,google.com))\nPROCESS-NAME,curl'
  standin stop
  takes curl www.google.com 204 '[direct-1] so taking detour [direct]'
  takes curl cp.cloudflare.com 204 '[direct-2] so taking detour [direct]'
  takes python www.google.com none default
  takes python cp.cloudflare.com none default
  standin start
  # By rule default, or by Xray's own default route, the first link, until a
  # probe answers: each link's comes at a random time in its one-minute round.
  takes python cp.cloudflare.com 204 default
  sudo morzer config unset direct_rules >/dev/null || die "${mode}: could not unset direct_rules"
  echo "ok: ${mode}, rules by path, folder, name and AND take curl, and leave python3 to dotdash"
}

# The sink, its log opened before its capture starts.
sinklog=${work}/sink.log
: >"${sinklog}"
sudo tcpdump -i "${iface}" -n -U -w - "ip and dst host ${sink}" 2>"${work}/sink.err" | "${py}" -I -c '
import socket, struct, sys
f = sys.stdin.buffer
head = f.read(24)
e = "<" if head[:4] in (b"\xd4\xc3\xb2\xa1", b"\x4d\x3c\xb2\xa1") else ">"
skip = {0: 4, 1: 14, 12: 0, 101: 0}[struct.unpack(e + "I", head[20:24])[0]]
with open(sys.argv[1], "a", buffering=1) as log:
    while len(rec := f.read(16)) == 16:
        p = f.read(struct.unpack(e + "4I", rec)[2])[skip:]
        h = (p[0] & 15) * 4
        proto = {6: "tcp", 17: "udp"}.get(p[9], str(p[9]))
        log.write("%s %s %d\n" % (socket.inet_ntoa(p[12:16]), proto, int.from_bytes(p[h + 2:h + 4], "big")))
' "${sinklog}" &
for _ in $(seq 20); do grep -q 'listening on' "${work}/sink.err" && break; sleep 0.5; done
grep -q 'listening on' "${work}/sink.err" || die "the sink did not start: $(cat "${work}/sink.err")"

# As user nobody, by address: a TCP connection to the sink's 80 and 443, a
# datagram to its 53 and 443, and a DNS query to its 53, from a plain socket
# and from one bound to the runner's interface (IP_BOUND_IF), which takes no
# privilege. Non-blocking, so a round takes milliseconds. Given a period, a
# round every period, each printing whether utun99 was there, until killed.
probe='
import socket, struct, sys, time
sink, iface = sys.argv[1], socket.if_nametoindex(sys.argv[2])
every = float(sys.argv[3]) if len(sys.argv) > 3 else 0
query = struct.pack("!6H", 1, 0x100, 1, 0, 0, 0) + b"\4sink\4test\0" + struct.pack("!2H", 1, 1)
while True:
    try:
        socket.if_nametoindex("utun99")
        tun = "up"
    except OSError:
        tun = "down"
    held = []
    for bound in (False, True):
        for kind, port, data in ((socket.SOCK_STREAM, 80, None), (socket.SOCK_STREAM, 443, None),
                                 (socket.SOCK_DGRAM, 53, b"probe"), (socket.SOCK_DGRAM, 443, b"probe"),
                                 (socket.SOCK_DGRAM, 53, query)):
            s = socket.socket(socket.AF_INET, kind)
            held.append(s)
            s.setblocking(False)
            try:
                if bound:
                    s.setsockopt(socket.IPPROTO_IP, 25, iface)  # IP_BOUND_IF
                if data is None:
                    s.connect_ex((sink, port))
                else:
                    s.sendto(data, (sink, port))
            except OSError:
                pass
    print(tun, flush=True)
    time.sleep(every or 1)
    for s in held:
        s.close()
    if not every:
        break
'
probes() { sudo -u nobody "${py}" -I -c "${probe}" "${sink}" "${iface}" >/dev/null; sleep 1; }
loop() { # <log>: the probes every 0.2 s, in the background, each round's utun99 in <log>
  # shellcheck disable=SC2024 # the runner's file, written by the runner
  sudo -u nobody "${py}" -I -c "${probe}" "${sink}" "${iface}" 0.2 >"$1" &
  looping=$!
}
unloop() { # <log> <scenario>: stop the loop; fail unless it probed while utun99 was gone
  sudo kill "${looping}" 2>/dev/null || true
  wait "${looping}" 2>/dev/null || true
  sleep 1 # the sink's log written
  grep -q '^down$' "$1" || die "$2: the loop never probed while utun99 was gone: $(sort "$1" | uniq -c | tr -s ' \n' ' ')"
  echo "$2: $(grep -c . "$1") rounds of probes, $(grep -c '^down$' "$1") with utun99 gone"
}
began() { began_at=$(wc -l <"${sinklog}"); } # a scenario begins: what the sink logs from here is its
logged() { tail -n "+$((began_at + 1))" "${sinklog}"; }
sealed() { # <scenario>: fail unless the sink got nothing since it began but from the server
  local got
  got=$(logged | grep -v "^${server} " || true)
  [ -z "${got}" ] || die "$1: the sink got packets from this Mac's side: $(sort <<<"${got}" | uniq -c | head -20 | tr -s ' \n' ' ')"
}

# diagnostics=on for the log the checks below read; off again after them.
# A parameter and a setting are set apart.
sudo morzer config set diagnostics=on >/dev/null || die "could not turn diagnostics on"
# python3 may be a shim or a framework's stub, which run another binary: its
# path is the one the kernel, and so Xray, has for it.
pypath=$("${py}" -I -c 'import ctypes, os
path = ctypes.create_string_buffer(4096)
ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath(os.getpid(), path, 4096)
print(path.value.decode())')
[[ ${pypath} == /* && ${pypath} != /usr/bin/* ]] || die "the control, python3, runs as ${pypath:-nothing}, in /usr/bin/ as curl is"
apps "in proxy mode" http://127.0.0.1:7890
refuses PROCESS-NAME,/usr/bin/curl "PROCESS-NAME takes a program's file name, such as firefox; PROCESS-PATH takes its path: "
refuses 'PROCESS-NAME,bin\curl' "PROCESS-NAME takes a program's file name, such as firefox; PROCESS-PATH takes its path: "
refuses PROCESS-PATH,self/ "PROCESS-PATH takes a full path, such as /usr/bin/curl, or a folder ending in /: "
refuses PROCESS-PATH,/Applications/Safari.app 'an app is a folder, so its PROCESS-PATH ends in /, such as /Applications/Firefox.app/: '
refuses 'AND,((PROCESS-PATH,curl),(DOMAIN,a.example))' "PROCESS-PATH takes a full path, such as /usr/bin/curl, or a folder ending in /: "
refuses 'AND,((PROCESS-NAME,curl),(PROCESS-PATH,/usr/bin/))' "an AND rule holds at most one domain, one IP, one port and one app condition, as one Xray rule does: "
echo "ok: a rule for a program that could not match is refused, and changes nothing"
sudo morzer config set installation.profile=tun >/dev/null
ifconfig utun99 >/dev/null 2>&1 || die "under the tun profile there is no utun99"
addr=$(fake "tun-check-$$.example.com")
[[ ${addr} == 198.1[89].* ]] || die "the system resolver gave ${addr:-nothing}, not a fake address: $(scutil --dns | head -20)"
plain() { curl -s -o /dev/null -w '%{http_code} %{remote_ip}' --max-time 15 https://cp.cloudflare.com/generate_204 || true; }
# With diagnostics on, Xray's access log names a connection by the fake
# address it went to, and its info lines name the rule group that took it.
out=$(plain)
[ "${out% *}" = 204 ] || die "a plain request answered ${out}, not 204, through the TUN"
[[ ${out#* } == 198.1[89].* ]] || die "a plain request went to ${out#* }, not a fake address"
log=$(sudo morzer logs --tail 300 2>&1)
grep -qF "accepted tcp:${out#* }:443 [tun -> dotdash-" <<<"${log}" \
  || die "the plain request did not go from the TUN to a dotdash link: $(tail -40 <<<"${log}")"
grep -F 'Hit route rule: [default] so taking detour [dotdash-' <<<"${log}" \
  | grep -qF -e '[tcp:cp.cloudflare.com:443]' -e "[tcp:${out#* }:443]" \
  || die "with diagnostics on, the log does not name the plain request's rule group: $(grep -E 'Hit route rule|taking detour' <<<"${log}" | tail -5)"
apps "under tun"
# A time request to a known time server goes directly, one to any other name
# through dotdash. By the log: the runner's network may drop port 123.
asks_time() { # <name>: the log's route for a time request to it
  local from
  from=$(xlog | wc -l)
  "${py}" -I -c 'import socket, sys
socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b"\x23" + bytes(47), (sys.argv[1], 123))' "$1"
  sleep 1 # the log written
  xlog | tail -n "+$((from + 1))" | grep -E 'Hit route rule|default route for' | grep -F "udp:$1:123" | tail -n 1 || true
}
got=$(asks_time time.apple.com)
[[ ${got} == *'[time-time.apple.com] so taking detour [time-time.apple.com]'* ]] || die "a time request to time.apple.com did not go directly: ${got:-no route in the log}"
got=$(asks_time www.example.com)
[[ ${got} == *default* ]] || die "a packet to port 123 of no time server did not go by the default route: ${got:-no route in the log}"
echo "ok: under tun, time requests to known time servers go directly"
# By default, as again now, Xray logs no destination.
sudo morzer config unset diagnostics >/dev/null || die "could not unset diagnostics"
seen() { sudo morzer logs xray --tail 0 2>&1 | grep -cE 'accepted |Hit route rule|taking detour' || true; }
before=$(seen)
for _ in $(seq 20); do out=$(plain); [ "${out% *}" = 204 ] && break; sleep 2; done
[ "${out% *}" = 204 ] || die "with diagnostics off, a plain request answered ${out}, not 204, through the TUN"
after=$(seen)
[ "${after}" = "${before}" ] \
  || die "with diagnostics off, Xray logged a destination: $(sudo morzer logs xray --tail 40 2>&1 | grep -E 'accepted |Hit route rule|taking detour' | tail -3)"
echo "ok: with diagnostics on, Xray names a connection's rule group; off, it logs no destination"
[ "$(rules)" -gt 0 ] || die "the kill switch's rules are not in ${ANCHOR}"
# The links task reads Xray's metrics on loopback, as a launchd program.
for _ in $(seq 40); do
  out=$(sudo morzer task run links --output 2>&1) && grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" && break
  sleep 3
done
grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" || die "on a Mac, the links task does not show dotdash-1-reality up: ${out}"
echo "ok: under the tun profile, utun99 is up, lookups are Xray's and a plain request goes through dotdash, behind the kill switch"

# The oracle tells the two apart: through dotdash, the probes reach the sink
# from the server's address, and nothing from this Mac's own, UDP and port
# 53 included, nor from a socket bound to its interface.
began
probes
for _ in $(seq 10); do grep -q "^${server} tcp 80$" < <(logged) && break; sleep 1; done
grep -q "^${server} tcp 80$" < <(logged) \
  || die "through dotdash, the probes did not reach the sink from the server's address ${server}: $(logged | sort | uniq -c | tr -s ' \n' ' ')"
sealed "with Xray up"
echo "ok: with Xray up, the probes reach the sink from the server's address alone"

# The proxy port reads the name in the traffic: a request handed to it by
# address, as by an app that resolved the name itself, still matches a
# direct rule by the name its TLS carries. With the stand-in stopped, only a
# direct request gets out. The address is the name's real one, the stand-in's
# REALITY target, with its host route by the runner's gateway.
gaddr=$(jq -r '.inbounds[0].streamSettings.realitySettings.target | sub(":443$"; "")' "${work}/server/config.json")
by_address() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --socks5 127.0.0.1:7890 \
    --resolve "www.gstatic.com:443:${gaddr}" https://www.gstatic.com/generate_204 || true
}
printf 'DOMAIN-SUFFIX,gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null \
  || die "could not set a direct rule"
standin stop
ok=
for _ in $(seq 30); do [ "$(by_address)" = 204 ] && { ok=1; break; }; sleep 2; done
standin start
sudo morzer config unset direct_rules >/dev/null || die "could not unset the direct rule"
[ -n "${ok}" ] || die "on a Mac, by address, a direct rule's name needs dotdash: the name in its TLS was not read"
through 30 || die "on a Mac, a plain request does not go through dotdash once the stand-in is back: ${out}"
echo "ok: on a Mac, by address, the proxy port matches a direct rule by the name in the traffic"

# A fresh install, or a cache whose server is gone: no cached links, and a
# subscription that fails at start (404 here), so Xray starts with none, and
# what TUN takes goes to block.
cache=$(sudo launchctl print "${XRAY}" | sed -n 's/^[[:space:]]*XRAY_SUBSCRIPTION_CACHE => //p')
[ -n "${cache}" ] || die "launchd's ${XRAY} names no XRAY_SUBSCRIPTION_CACHE"
none() { sudo morzer logs xray --tail 0 2>&1 | grep -c 'no outbounds yet' || true; }
before=$(none)
mv "${work}/www/sub.json" "${work}/www/sub.json.off"
sudo rm -f "${cache}/subscription_url.json"
sudo launchctl kickstart -k "${XRAY}"
for _ in $(seq 30); do [ "$(none)" -gt "${before}" ] && break; sleep 1; done
[ "$(none)" -gt "${before}" ] \
  || die "with the subscription failing at start, Xray did not start with no links: $(sudo morzer logs xray --tail 10 2>&1)"
for _ in $(seq 20); do ifconfig utun99 >/dev/null 2>&1 && break; sleep 0.5; done
sleep 2 # Xray's routes in
began
probes
sealed "with no links"
mv "${work}/www/sub.json.off" "${work}/www/sub.json"
through 30 || die "with no links, the subscription never came back: ${out}"
echo "ok: with no links, nothing reaches the sink"

# Killed rather than stopped, as a crash is: the entrypoint and Xray at once,
# which take nothing down themselves; launchd starts the job again at once,
# so the probes go every 0.2 s across the gap.
pid=$(sudo launchctl print "${XRAY}" | awk '$1 == "pid" { print $3; exit }')
[ -n "${pid}" ] || die "launchd runs no ${XRAY}"
pids="${pid} $({ pgrep -P "${pid}" || true; } | tr '\n' ' ')"
began
loop "${work}/kill.loop"
sleep 1
# A child may have ended since pgrep listed it: only the job's own pid must die.
# shellcheck disable=SC2086 # each pid a word
if ! sudo kill -KILL ${pids} 2>/dev/null; then
  sudo kill -0 "${pid}" 2>/dev/null && die "${XRAY}'s pid ${pid} outlived SIGKILL"
fi
through 30 || die "with Xray killed, launchd did not bring it back: ${out}"
unloop "${work}/kill.loop" "with Xray killed"
sealed "with Xray killed"
echo "ok: with Xray killed, nothing reaches the sink while launchd brings it back"

# An update, to the same release, which restarts nothing, then a restart of
# the kill switch and Xray, as an update that changed both does to them:
# the rules stay through the kill switch's restart, and the probes go every
# 0.2 s throughout.
set -- "${RUNNER_TEMP}"/dist/*.tar.zst
[ -f "$1" ] || die "no archive in ${RUNNER_TEMP}/dist to update to"
began
loop "${work}/update.loop"
sleep 1
# shellcheck disable=SC2024 # the runner's file, written by the runner
sudo morzer update "$1" >"${work}/update.out" 2>&1 || die "an update to the same release failed: $(tail -20 "${work}/update.out")"
# shellcheck disable=SC2024
sudo morzer restart killswitch xray >>"${work}/update.out" 2>&1 || die "morzer restart killswitch xray failed: $(tail -20 "${work}/update.out")"
tail -n 2 "${work}/update.out"
through 15 || die "after the update and restart, a plain request did not go through the TUN and dotdash: ${out}"
unloop "${work}/update.loop" "through an update"
sealed "through an update and a restart of the kill switch and Xray"
echo "ok: through an update and a restart of the kill switch and Xray, nothing reaches the sink"

# With Xray stopped, its TUN, routes and resolver go too, and the Mac's own
# default route would carry everything: the kill switch's rules, which
# morzer stop leaves, let nothing but Xray's own connections out.
began
sudo morzer stop >/dev/null 2>&1 || die "morzer stop failed"
for _ in $(seq 20); do ifconfig utun99 >/dev/null 2>&1 || break; sleep 0.5; done
! ifconfig utun99 >/dev/null 2>&1 || die "with Xray stopped, utun99 is still there"
[ "$(rules)" -gt 0 ] || die "morzer stop took the kill switch's rules out of ${ANCHOR}"
probes
sealed "with Xray stopped"
# shellcheck disable=SC2024 # the runner's file, written by the runner
sudo morzer --verbose start >"${work}/start.out" 2>&1 || {
  sudo launchctl print-disabled system | grep dotdash-client || true
  for hook in /opt/dotdash-client/releases/*/hooks/healthy; do ls -l "${hook}"; sudo "${hook}" || true; done
  die "morzer start failed: $(tail -30 "${work}/start.out")"
}
through 15 || die "after morzer start, a plain request did not go through the TUN and dotdash: ${out}"
echo "ok: with Xray stopped, nothing reaches the sink"

sudo morzer config set killswitch=off >/dev/null
[ "$(rules)" = 0 ] || die "killswitch=off left $(rules) rule(s) in ${ANCHOR}"
sudo morzer config set killswitch=on >/dev/null
[ "$(rules)" -gt 0 ] || die "killswitch=on put no rules back in ${ANCHOR}"
echo "ok: killswitch=off takes the rules out, killswitch=on puts them back"

sudo morzer config unset installation.profile >/dev/null
! ifconfig utun99 >/dev/null 2>&1 || die "utun99 outlived the tun profile"
! scutil --dns | grep -q 169.254.10.1 || die "the TUN's resolver outlived the tun profile"
[ "$(rules)" = 0 ] || die "the kill switch's rules outlived the tun profile"
echo "ok: back on the base files, the TUN, its resolver and the rules are gone"
sudo pkill -f "tcpdump -i ${iface} -n -U -w -" || true
