#!/usr/bin/env bash
# The tun profile: a plain request on the machine, with no proxy settings,
# goes through dotdash, and so does a LAN device's with this machine as its
# gateway; a start with no links gets its subscription; DNS to a LAN
# resolver lands in Xray's DNS, the machine's and a container's; with dotdash
# gone, with no links, with Xray itself stopped or killed, and with the kill
# switch stopped too, nothing gets out directly instead, DNS included, nor a
# socket another process binds to the uplink, Xray up or not, nor a
# LAN device's with Xray gone, IPv4 or IPv6, as a sink only that way reaches
# shows by what it logs, not by a request failing; with ipv6=block nothing
# reaches it over IPv6 at all; from boot, before Xray exists, the boot step's
# rules hold, and the client's start adds bypass's and inbound_ports' to
# them; the subscription's outbounds carry
# Xray's mark, the one way out by the uplink; with inbound_ports, a service the
# router forwards answers a peer off the machine's networks, Xray down too,
# and nothing else gets out that way; bypass sends a socket mark, a user and
# a network's port around dotdash, Xray down too, and nothing else;
# killswitch=off takes its rules out and
# killswitch back on puts them back; with the apps profile, a rule names a
# program, another user's too; and back on the base files, the
# machine's own routes and DNS are as before, and nothing of inbound_ports is
# left.
#
# TUN binds Xray's own sockets to the main interface, so this stand-in sits on
# the rig's own network, reached over eth0, with a subscription of its link
# there too (a real dotdash server is reached the same way). It resolves
# tun-target.test to the subscription server's address on docker0 (pre-apply/
# 10-server.sh), a connected network TUN leaves alone, so its own way there
# doesn't loop back in, and the name resolves nowhere else: a plain request
# that reaches it went through TUN and dotdash. A REALITY server dials its
# target (www.gstatic.com) on every handshake, a dial TUN would take back to
# the stand-in itself, so a direct rule sends that one around dotdash.
#
# The leak oracle's sink is a network namespace behind a veth that gets a copy
# of every packet for 198.51.100.10 or 2001:db8:100::10 leaving by any
# interface but TUN: those addresses have no route but the default, and the
# rig's uplink leads to the runner, where no sink can sit. It logs each
# packet's source, protocol and port, a SYN that never gets an answer too.
# Through dotdash, a packet reaches it from 198.51.100.20 or 2001:db8:100::20,
# the stand-in's own addresses on lo, from an outbound bound to eth0 as a real
# server's leaves by its own uplink; from anywhere else, this machine, its
# containers or a LAN device, it went around dotdash. Docker leaves IPv6 off
# on eth0, so the rig gives it an address and a default route of its own, as
# a machine with IPv6 has.
# The kill switch lets out by the uplink only a socket that carries Xray's own
# mark, 11821, so the stand-in's sink outbound carries it too, as root with
# NET_ADMIN, which setting a mark takes.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

xray=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/xray | sed -n 1p)
caddy=$(sudo docker image ls --digests --format '{{.Repository}}@{{.Digest}}' ghcr.io/morzecrew/caddy-acmedns | sed -n 1p)
host=$(ip -4 -o addr show docker0 | awk '{ sub("/.*", "", $4); print $4 }')
eth0=$(ip -4 -o addr show eth0 | awk '{ sub("/.*", "", $4); print $4 }')
target=$(sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' client-rig-sub)
sink=198.51.100.10
sink6=2001:db8:100::10
server=198.51.100.20
server6=2001:db8:100::20
dir=/rig/client/tun
sudo mkdir -p "${dir}/server" "${dir}/www" "${dir}/caddy"
sudo ip addr add "${server}/32" dev lo
jq --arg target "${target}" --arg sink "${sink}" --arg server "${server}" --arg sink6 "${sink6}" --arg server6 "${server6}" '
  def out($tag; $from): {tag: $tag, protocol: "freedom", sendThrough: $from, settings: {finalRules: [{action: "allow"}]},
    streamSettings: {sockopt: {interface: "eth0", mark: 11821}}};
  .inbounds[0].port = 9444
  | .dns = {hosts: {"tun-target.test": $target}}
  | .outbounds[0].streamSettings = {sockopt: {domainStrategy: "UseIPv4"}}
  | .outbounds += [out("sink"; $server), out("sink6"; $server6)]
  | .routing = {rules: [{ip: [$sink], outboundTag: "sink"}, {ip: [$sink6], outboundTag: "sink6"}]}' /rig/client/server/config.json \
  | sudo tee "${dir}/server/config.json" >/dev/null
base64 -d </rig/client/www/sub | sed "s/@${host}:9443/@${eth0}:9444/" | base64 -w0 | sudo tee "${dir}/www/sub" >/dev/null
jq --arg eth0 "${eth0}" '.outbounds[0].settings.address = $eth0 | .outbounds[0].settings.port = 9444' \
  /rig/client/www/sub.json | sudo tee "${dir}/www/sub.json" >/dev/null
# Its one site on 8089 alone, whatever ports the rig's own listens on.
sed 's/^:8080.*{$/:8089 {/' /rig/client/caddy/Caddyfile | sudo tee "${dir}/caddy/Caddyfile" >/dev/null
sudo chmod -R a+rX "${dir}"
sudo docker run -d --name client-rig-tun-server --network host --user 0:0 --cap-add NET_ADMIN -v "${dir}/server:/etc/xray:ro" \
  -v /rig/client/secrets:/run/secrets:ro "${xray}" >/dev/null
sudo docker run -d --name client-rig-tun-sub --network host -v "${dir}/caddy:/etc/caddy:ro" -v "${dir}/www:/www:ro" \
  "${caddy}" >/dev/null
resolver=10.98.0.2

plain() { # <URL>: its status from the rig with no proxy, or 000
  curl -s -o /dev/null -w '%{http_code}' --noproxy '*' --max-time 10 "$1" || true
}
through() { # <tries>: poll, 2 s apart, for a plain request reaching tun-target.test through TUN and dotdash
  for _ in $(seq "$1"); do [ "$(plain http://tun-target.test:8080/sub)" = 200 ] && return 0; sleep 2; done
  return 1
}
routes() { # what decides where a plain request goes, for a failure's message
  { echo "--- ip rule"; ip rule; echo "--- ip route"; ip route; echo "--- ip -6 rule"; ip -6 rule; echo "--- ip -6 route"; ip -6 route
    echo "--- table 9005"; ip route show table 9005 2>&1 || true
    echo "--- table 9006"; ip route show table 9006 2>&1 || true
    echo "--- nft"; sudo docker exec "$(service_container killswitch)" nft list ruleset 2>&1 || true
    echo "--- resolv.conf"; cat /etc/resolv.conf; echo "--- tun-target.test"; getent hosts tun-target.test || true; } >&2
}
answer() { # the address in nslookup's answer on stdin, or nothing
  sed -n 's/^Address: *\([0-9.]*\)$/\1/p' | tail -1
}
marked() { # <host> <port> [mark]: whether root's TCP connection there opens, marked (0x80000, as a mesh VPN marks its own)
  sudo python3 -c 'import socket, sys
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, 36, int(sys.argv[3], 0))
s.settimeout(8)
s.connect((sys.argv[1], int(sys.argv[2])))' "$1" "$2" "${3:-0x80000}" 2>/dev/null
}
leak() { # [user]: what the rig's nslookup of leak.test at the resolver gets, as user (root)
  { sudo -u "${1:-root}" timeout 20 nslookup leak.test "${resolver}" 2>&1 || true; } | answer
}
direct() { # poll, 1 s apart, for root's DNS reaching the resolver as it is
  for _ in $(seq 10); do [ "$(leak)" = 10.10.10.10 ] && return 0; sleep 1; done
  return 1
}
sinklog=${dir}/sink.log
# [netns]: by address, IPv4 and IPv6, a TCP connection to the sink's 80 and
# 443, a UDP datagram to its 53 and 443, and a DNS query to its 53. Port 53
# meets the kill switch's DNS table before any route; 443 tests UDP's way out.
probes() {
  local in=() at
  [ -z "${1:-}" ] || in=(ip netns exec "$1")
  for at in "${sink}" "[${sink6}]"; do
    sudo "${in[@]}" curl -gs -o /dev/null --noproxy '*' --max-time 3 "http://${at}/" || true
    sudo "${in[@]}" curl -gs -o /dev/null --noproxy '*' --max-time 3 -k "https://${at}/" || true
  done
  for at in "${sink}" "${sink6}"; do
    sudo "${in[@]}" bash -c 'printf probe >"/dev/udp/$1/53"' - "${at}" 2>/dev/null || true
    sudo "${in[@]}" bash -c 'printf probe >"/dev/udp/$1/443"' - "${at}" 2>/dev/null || true
    sudo "${in[@]}" timeout 5 nslookup sink.test "${at}" >/dev/null 2>&1 || true
  done
  sleep 1 # the sink's log written
}
# As user nobody, the probes from sockets bound to the uplink, by
# SO_BINDTODEVICE, and naming it, by IP_UNICAST_IF (IPV6_UNICAST_IF): TCP to
# 80 and 443, a datagram to 53 and 443, and a DNS query to 53, IPv4 and IPv6.
# Neither takes a privilege, so any process can, and only a mark tells Xray's
# apart; as root, a probe could set the mark itself.
bound() {
  sudo -u nobody python3 - "${sink}" "${sink6}" <<'EOF' || true
import socket, struct, sys
query = struct.pack("!6H", 1, 0x100, 1, 0, 0, 0) + b"\4sink\4test\0" + struct.pack("!2H", 1, 1)
eth0 = struct.pack("!I", socket.if_nametoindex("eth0"))
for fam, level, option, to in ((socket.AF_INET, socket.IPPROTO_IP, 50, sys.argv[1]),
                               (socket.AF_INET6, socket.IPPROTO_IPV6, 76, sys.argv[2])):
    for how in ("bind", "name"):
        for kind, port, data in ((socket.SOCK_STREAM, 80, b""), (socket.SOCK_STREAM, 443, b""), (socket.SOCK_DGRAM, 53, b"probe"),
                                 (socket.SOCK_DGRAM, 443, b"probe"), (socket.SOCK_DGRAM, 53, query)):
            s = socket.socket(fam, kind)
            if how == "bind":
                s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"eth0")
            else:
                s.setsockopt(level, option, eth0)
            s.settimeout(3)
            try:
                if kind == socket.SOCK_STREAM:
                    s.connect((to, port))
                else:
                    s.sendto(data, (to, port))
            except OSError:
                pass
EOF
  sleep 1 # the sink's log written
}
began() { began_at=$(wc -l <"${sinklog}"); } # a scenario begins: what the sink logs from here is its
logged() { tail -n "+$((began_at + 1))" "${sinklog}"; }
sealed() { # <scenario>: fail unless the sink got nothing since it began but from the server
  local got
  got=$(logged | grep -v -e "^${server} " -e "^${server6} " || true)
  [ -z "${got}" ] || { routes; die "$1: the sink got packets from this machine's side: $(tr '\n' ';' <<<"${got}")"; }
}
no6() { # <scenario>: fail if the sink got anything over IPv6 since it began, the server's included
  local got
  got=$(logged | grep ':' || true)
  [ -z "${got}" ] || { routes; die "$1: the sink got packets over IPv6: $(tr '\n' ';' <<<"${got}")"; }
}
home=$(sudo docker volume inspect -f '{{.Mountpoint}}' dotdash-client_home)

# ip netns, for the gateway's LAN device below, python3, for a socket that
# names its link, and nft, for the boot step, which runs on the host; fetched
# now, as under TUN the rig's own requests reach no further than
# tun-target.test.
sudo apk add -q iproute2 python3 nftables >/dev/null || die "apk add iproute2 python3 nftables failed"

# A resolver on a network the machine is on, as the router DHCP named is: a
# network namespace behind a veth, answering every A question with
# 10.10.10.10. That answer is DNS that went around Xray's.
sudo ip netns add dnslan
sudo ip link add dnsbr type veth peer name dnsif
sudo ip link set dnsif netns dnslan
sudo ip addr add 10.98.0.1/24 dev dnsbr && sudo ip link set dnsbr up
sudo ip netns exec dnslan ip addr add "${resolver}/24" dev dnsif
sudo ip netns exec dnslan ip link set dnsif up && sudo ip netns exec dnslan ip route add default via 10.98.0.1
sudo ip netns exec dnslan python3 -c '
import socket, struct, sys
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind((sys.argv[1], 53))
while True:
    q, peer = s.recvfrom(512)
    end = q.index(b"\0", 12) + 5
    a = q[end - 4:end - 2] == b"\0\1"
    r = q[:2] + b"\x81\x80" + q[4:6] + struct.pack("!3H", a, 0, 0) + q[12:end]
    if a:
        r += b"\xc0\x0c" + struct.pack("!2HIH", 1, 1, 60, 4) + socket.inet_aton("10.10.10.10")
    s.sendto(r, peer)
' "${resolver}" >/dev/null 2>&1 &
direct || die "the rig's LAN resolver does not answer leak.test: $(leak)"

# IPv6 on eth0 (above), and the stand-in's IPv6 address on lo: eth0's gateway
# answers nothing, as the runner's network carries no IPv6, and the sink gets a
# copy of what leaves for it all the same. After iproute2, as busybox's ip
# takes no nodad.
v6=$(cat /proc/sys/net/ipv6/conf/eth0/disable_ipv6)
lo6=$(cat /proc/sys/net/ipv6/conf/lo/disable_ipv6)
sudo sysctl -qw net.ipv6.conf.eth0.disable_ipv6=0 net.ipv6.conf.lo.disable_ipv6=0
sudo ip -6 addr add 2001:db8:1::2/64 dev eth0 nodad
sudo ip -6 route add default via 2001:db8:1::1 dev eth0
sudo ip -6 addr add "${server6}/128" dev lo nodad

# The sink (above): its log opened once its socket is bound. It answers
# nothing, ARP and neighbour discovery included: a namespace takes the
# runner's rp_filter, under which it would refuse to answer for a source it
# has no way back to, such as the server's, so its neighbour entries are
# fixed instead. Only what is for the sink's addresses is logged, so not its
# own interface's neighbour discovery.
sudo ip netns add sink
sudo ip link add sinkbr type veth peer name sinkif
sudo ip link set sinkif netns sink
sudo ip addr add 10.96.0.1/24 dev sinkbr && sudo ip -6 addr add 2001:db8:96::1/64 dev sinkbr nodad
sudo ip link set sinkbr up
sudo ip netns exec sink sh -c 'ip addr add 10.96.0.2/24 dev sinkif && ip link set sinkif up'
mac=$(sudo ip netns exec sink cat /sys/class/net/sinkif/address)
sudo ip neigh replace 10.96.0.2 lladdr "${mac}" dev sinkbr nud permanent
sudo ip -6 neigh replace 2001:db8:96::2 lladdr "${mac}" dev sinkbr nud permanent
sudo ip netns exec sink python3 -c '
import socket, sys
s = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(3))  # ETH_P_ALL: both families
s.bind(("sinkif", 0))
sink = socket.inet_pton(socket.AF_INET, sys.argv[1])
sink6 = socket.inet_pton(socket.AF_INET6, sys.argv[2])
with open(sys.argv[3], "a", buffering=1) as log:
    while True:
        p = s.recv(65535)
        if p[0] >> 4 == 4 and p[16:20] == sink:
            src, proto, h = socket.inet_ntop(socket.AF_INET, p[12:16]), p[9], (p[0] & 15) * 4
        elif p[0] >> 4 == 6 and p[24:40] == sink6:
            src, proto, h = socket.inet_ntop(socket.AF_INET6, p[8:24]), p[6], 40
        else:
            continue
        log.write("%s %s %d\n" % (src, {6: "tcp", 17: "udp"}.get(proto, str(proto)), int.from_bytes(p[h + 2:h + 4], "big")))
' "${sink}" "${sink6}" "${sinklog}" >/dev/null 2>&1 &
for _ in $(seq 10); do [ -e "${sinklog}" ] && break; sleep 1; done
[ -e "${sinklog}" ] || die "the sink did not start"
sudo iptables -t mangle -A POSTROUTING -d "${sink}" ! -o Meta -j TEE --gateway 10.96.0.2
sudo ip6tables -t mangle -A POSTROUTING -d "${sink6}" ! -o Meta -j TEE --gateway 2001:db8:96::2

# Its subscription, the direct rule, no cached links, and a probe the stand-in
# answers. The cache goes before the probe moves: morzer (0.16) health-checks
# that change, and the cached links are the old stand-in's, which resolves no
# tun-target.test; with none, Xray starts on the new subscription.
printf 'http://%s:8089/sub' "${eth0}" | sudo morzer secret set subscription_url >/dev/null
printf 'DOMAIN,www.gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null
sudo rm -f "${home}/subscription_url.json"
sudo morzer config set probe_url=http://tun-target.test:8080/sub >/dev/null
sudo morzer config set installation.profile=tun >/dev/null
ip -o link show Meta >/dev/null 2>&1 || die "under the tun profile there is no TUN interface"

through 15 || { routes; die "a plain request did not go through TUN and dotdash ($(plain http://tun-target.test:8080/sub))"; }
# The links task reads Xray's metrics on the host's loopback, from the host's network.
for _ in $(seq 40); do
  out=$(sudo morzer task run links --output 2>&1) && grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" && break
  sleep 3
done
grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" || die "under tun, the links task does not show dotdash-1-reality up: ${out}"

# The oracle tells the two apart: through dotdash, the probes reach the sink
# from the server's addresses, IPv4 and IPv6 (ipv6=allow), and nothing from
# this machine's own, its DNS taken by Xray's, nor from sockets bound to the
# uplink.
began
probes
bound
for from in "${server}" "${server6}"; do
  for _ in $(seq 10); do logged | grep -q "^${from} tcp 80$" && break; sleep 1; done
  logged | grep -q "^${from} tcp 80$" \
    || { routes; die "through dotdash, the probes did not reach the sink from the server's address ${from}: $(logged | tr '\n' ';')"; }
done
sealed "with Xray up"

# A fresh install, or a cache whose server is gone: no cached links, and a
# subscription that fails at start (404 here), so Xray starts with none. Its
# refresh goes through the sub port, directly from Xray's socket outside TUN
# while no link answers. A real server would send the entrypoint's own direct
# fetch into TUN and to block; this one is local and would answer it, so the
# log tells which way the links came. Meanwhile no other process on the
# machine gets out through that port.
client=$(service_container xray)
sudo mv "${dir}/www/sub.json" "${dir}/www/sub.json.off"
sudo rm -f "${home}/subscription_url.json"
since=$(date +%s)
sudo docker restart "${client}" >/dev/null
for _ in $(seq 30); do grep -qE 'no outbounds yet|outbound\(s\)' <(sudo docker logs --since "${since}" "${client}" 2>&1) && break; sleep 1; done
grep -q 'no outbounds yet' <(sudo docker logs --since "${since}" "${client}" 2>&1) \
  || die "with the subscription failing at start, Xray did not start with no links: $(sudo docker logs --since "${since}" "${client}" 2>&1 | tail -5)"
sleep 3 # Xray's inbounds up
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -x "socks5h://127.0.0.1:7892" "http://${eth0}:8089/sub" || true)
[ "${code}" != 200 ] || die "with no links, a process on the machine got out directly through the sub port"
# Nor by address: TUN takes the probes to Xray, whose fallback is block.
began
probes
bound
sealed "with no links"
since=$(date +%s)
sudo mv "${dir}/www/sub.json.off" "${dir}/www/sub.json"
through 30 || { routes; die "with no links under tun, the subscription never came back"; }
if grep -q 'through XRAY_SUBSCRIPTION_PROXY' <(sudo docker logs --since "${since}" "${client}" 2>&1); then
  die "under tun with no links, the subscription came by the entrypoint's direct fetch, not through the sub port"
fi

# DNS to a resolver on a network the machine is on lands in Xray's DNS and
# gets a fake address, never the resolver's own answer: root's, another
# user's, one from a socket that names its link (IP_UNICAST_IF), as
# systemd-resolved's do, and a container's, which the machine forwards.
for who in root nobody; do
  got=$(leak "${who}")
  [[ "${got}" == 198.1[89].* ]] || { routes; die "DNS as ${who} to a resolver on the LAN went around Xray's DNS: ${got:-no answer}"; }
done
got=$(sudo -u nobody python3 - "${resolver}" 2>&1 <<'EOF'
import socket, struct, sys
q = struct.pack("!6H", 1, 0x100, 1, 0, 0, 0) + b"\4leak\4test\0" + struct.pack("!2H", 1, 1)
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.setsockopt(socket.IPPROTO_IP, 50, struct.pack("!I", socket.if_nametoindex("dnsbr")))  # IP_UNICAST_IF
s.settimeout(10)
s.sendto(q, (sys.argv[1], 53))
print(socket.inet_ntoa(s.recv(512)[-4:]))
EOF
) || true
[[ "${got}" == 198.1[89].* ]] || { routes; die "DNS from a socket that names its link went around Xray's DNS: ${got}"; }
# The kill switch's image has busybox's nslookup.
ks_image=$(sudo docker inspect -f '{{.Config.Image}}' "$(service_container killswitch)")
got=$({ sudo docker run --rm --entrypoint nslookup "${ks_image}" leak.test "${resolver}" 2>&1 || true; } | answer)
[[ "${got}" == 198.1[89].* ]] || { routes; die "a container's DNS to a resolver on the LAN went around Xray's DNS: ${got:-no answer}"; }

# A gateway. A LAN device, a network namespace behind a veth with this machine
# as its gateway (as in the router spike, #50), first resolves with a public
# resolver, whose queries TUN hijacks, then with dns_listen on the gateway's
# own address. FORWARD's policy is DROP, as Docker sets it on many hosts:
# until the two DOCKER-USER rules are in, doctor names them, and the device
# gets nothing rather than going around dotdash.
sudo ip netns add lan
sudo ip link add lanbr type veth peer name lanif
sudo ip link set lanif netns lan
sudo ip addr add 10.99.0.1/24 dev lanbr && sudo ip link set lanbr up
sudo ip netns exec lan ip addr add 10.99.0.2/24 dev lanif
sudo ip netns exec lan ip link set lanif up && sudo ip netns exec lan ip link set lo up
sudo ip netns exec lan ip route add default via 10.99.0.1
sudo mkdir -p /etc/netns/lan && echo 'nameserver 1.1.1.1' | sudo tee /etc/netns/lan/resolv.conf >/dev/null
lan() { # <URL>: its status from the LAN device, or 000
  sudo ip netns exec lan curl -s -o /dev/null -w '%{http_code}' --noproxy '*' --max-time 10 "$1" || true
}
lan_gets() { # <what>: poll for the LAN device reaching tun-target.test
  for _ in $(seq 15); do [ "$(lan http://tun-target.test:8080/sub)" = 200 ] && return 0; sleep 2; done
  die "$1"
}
policy=$(sudo iptables -S FORWARD | sed -n 's/^-P FORWARD //p')
sudo iptables -P FORWARD DROP
# morzer (0.16) health-checks gateway=true and retries a failing check for
# minutes before undoing it, so the rules go in first; taking them out after
# shows what doctor names.
sudo iptables -I DOCKER-USER -o Meta -j ACCEPT
sudo iptables -I DOCKER-USER -i Meta -j ACCEPT
sudo morzer config set gateway=true >/dev/null || die "with the rules in, gateway=true was refused"
out=$(sudo morzer doctor 2>&1) || die "doctor fails as a gateway with the rules in: ${out}"
lan_gets "with the rules in, the LAN device did not get through TUN and dotdash"
sudo iptables -D DOCKER-USER -o Meta -j ACCEPT
sudo iptables -D DOCKER-USER -i Meta -j ACCEPT
out=$(sudo morzer doctor 2>&1) && die "doctor passes as a gateway whose FORWARD drops the LAN"
tr -s '[:space:]' ' ' <<<"${out}" | grep -qF 'DOCKER-USER -o Meta -j ACCEPT' \
  || die "doctor failed, but not naming the DOCKER-USER rules: ${out}"
[ "$(lan http://tun-target.test:8080/sub)" != 200 ] || die "with FORWARD dropping the LAN, the device still got through"
sudo iptables -I DOCKER-USER -o Meta -j ACCEPT
sudo iptables -I DOCKER-USER -i Meta -j ACCEPT
out=$(sudo morzer doctor 2>&1) || die "doctor fails as a gateway with the rules back: ${out}"
lan_gets "with the rules back, the LAN device did not get through TUN and dotdash"
sudo morzer config set dns_listen=10.99.0.1:53 >/dev/null
echo 'nameserver 10.99.0.1' | sudo tee /etc/netns/lan/resolv.conf >/dev/null
lan_gets "resolving with dns_listen on the gateway, the LAN device did not get through"
# With Xray gone, the LAN device's probes by address get nowhere either, its
# IPv6 too, which this machine forwards meanwhile, as a host with Docker's
# IPv6 may. FORWARD accepts meanwhile, both families, so the kill switch
# alone stands between the device and the uplink; with Xray back, they reach
# the sink only through dotdash, and none over IPv6 under ipv6=block.
sudo ip -6 addr add 2001:db8:99::1/64 dev lanbr nodad
sudo ip netns exec lan ip -6 addr add 2001:db8:99::2/64 dev lanif nodad
sudo ip netns exec lan ip -6 route add default via 2001:db8:99::1
forward6=$(cat /proc/sys/net/ipv6/conf/all/forwarding)
policy6=$(sudo ip6tables -S FORWARD | sed -n 's/^-P FORWARD //p')
sudo sysctl -qw net.ipv6.conf.all.forwarding=1
sudo iptables -P FORWARD ACCEPT
sudo ip6tables -P FORWARD ACCEPT
client=$(service_container xray)
began
sudo docker stop "${client}" >/dev/null
ip -o link show Meta >/dev/null 2>&1 && die "as a gateway with Xray stopped, its TUN interface is still there"
probes lan
sealed "as a gateway with Xray stopped, the LAN device's probes"
sudo docker start "${client}" >/dev/null
# ipv6=block: none of the LAN device's IPv6 reaches the sink, Xray up or down.
# Before any probe goes through the server, whose connections to the sink,
# never answered, send their SYN again for seconds after.
sudo morzer config set ipv6=block >/dev/null
lan_gets "as a gateway under ipv6=block, the LAN device did not get through TUN and dotdash"
began
probes lan
sealed "as a gateway under ipv6=block with Xray up, the LAN device's probes"
no6 "as a gateway under ipv6=block with Xray up, the LAN device's probes"
client=$(service_container xray)
sudo docker stop "${client}" >/dev/null
probes lan
sealed "as a gateway under ipv6=block with Xray stopped, the LAN device's probes"
no6 "as a gateway under ipv6=block with Xray stopped, the LAN device's probes"
sudo docker start "${client}" >/dev/null
sudo morzer config unset ipv6 >/dev/null
client=$(service_container xray) # re-created by the change
lan_gets "as a gateway back on ipv6=allow, the LAN device did not get through TUN and dotdash"
began
probes lan
sealed "as a gateway with Xray up, the LAN device's probes"
sudo iptables -P FORWARD DROP
sudo ip6tables -P FORWARD "${policy6}"
sudo sysctl -qw "net.ipv6.conf.all.forwarding=${forward6}"
sudo morzer config unset dns_listen >/dev/null
sudo morzer config unset gateway >/dev/null
sudo iptables -D DOCKER-USER -o Meta -j ACCEPT
sudo iptables -D DOCKER-USER -i Meta -j ACCEPT
sudo iptables -P FORWARD "${policy}"
sudo ip netns del lan
sudo ip link del lanbr 2>/dev/null || true

through 15 || { routes; die "off the gateway, a plain request did not go through TUN and dotdash"; }
sudo docker stop client-rig-tun-server >/dev/null
for _ in 1 2 3; do
  code=$(plain https://example.com/)
  [ "${code}" != 200 ] || die "with dotdash gone, a plain request got out directly"
  sleep 2
done
sudo docker start client-rig-tun-server >/dev/null
# A probe while the stand-in was down counts the link down until the next,
# but what the balancer can't place takes the first link meanwhile.
through 15 || { routes; die "with dotdash back, a plain request did not go through TUN and dotdash within 30 s"; }

# With Xray itself gone, a crash or the image's restart on a new subscription,
# its TUN and routes go too, and the default route would carry everything: the
# kill switch's rules leave nothing but Xray's own connections reachable.
out=$(sudo morzer doctor 2>&1) || die "doctor fails under tun with the kill switch on: ${out}"
client=$(service_container xray)
began
sudo docker stop "${client}" >/dev/null
ip -o link show Meta >/dev/null 2>&1 && die "with Xray stopped, its TUN interface is still there"
for _ in 1 2 3; do
  code=$(plain https://example.com/)
  [ "${code}" != 200 ] || { routes; die "with Xray gone, a plain request got out directly"; }
  sleep 2
done
got=$(leak nobody)
[ -z "${got}" ] || { routes; die "with Xray gone, DNS to a resolver on the LAN got an answer: ${got}"; }
probes
bound
sealed "with Xray stopped"
sudo docker start "${client}" >/dev/null
through 15 || { routes; die "with Xray back, a plain request did not go through TUN and dotdash again ($(plain http://tun-target.test:8080/sub))"; }

# Killed rather than stopped, as a crash is: Xray takes nothing down itself,
# and nothing gets out either. A kill is a stop to Docker, which restarts
# nothing.
client=$(service_container xray)
began
sudo docker kill --signal KILL "${client}" >/dev/null
for _ in $(seq 10); do ip -o link show Meta >/dev/null 2>&1 || break; sleep 1; done
ip -o link show Meta >/dev/null 2>&1 && die "with Xray killed, its TUN interface is still there"
probes
bound
sealed "with Xray killed"
sudo docker start "${client}" >/dev/null
through 15 || { routes; die "with Xray started after a kill, a plain request did not go through TUN and dotdash"; }

# ipv6=block: Xray refuses IPv6 destinations, so nothing reaches the sink over
# IPv6, not even by the server's way, and with Xray stopped the kill switch
# holds it as ever. Every other scenario is ipv6=allow's, the default: over
# IPv6 too, the sink hears only the server.
sudo morzer config set ipv6=block >/dev/null || die "ipv6=block was refused"
through 15 || { routes; die "with ipv6=block, a plain request did not go through TUN and dotdash"; }
began
probes
bound
sealed "with ipv6=block and Xray up"
no6 "with ipv6=block and Xray up"
client=$(service_container xray)
began
sudo docker stop "${client}" >/dev/null
probes
bound
sealed "with ipv6=block and Xray stopped"
no6 "with ipv6=block and Xray stopped"
sudo docker start "${client}" >/dev/null
sudo morzer config unset ipv6 >/dev/null
through 15 || { routes; die "back on ipv6=allow, a plain request did not go through TUN and dotdash"; }
client=$(service_container xray) # re-created by the change

# An update or a restart stops the kill switch too: its rules stay, so with
# Xray gone as well nothing gets out, and its next start adds none twice.
ks=$(service_container killswitch)
began
sudo docker stop "${ks}" "${client}" >/dev/null
for pref in 9001 9002; do
  ip rule show pref "${pref}" | grep -q . || { routes; die "with the kill switch stopped, its rule ${pref} went"; }
done
code=$(plain https://example.com/)
[ "${code}" != 200 ] || { routes; die "with the kill switch and Xray stopped, a plain request got out directly"; }
got=$(leak)
[ -z "${got}" ] || { routes; die "with the kill switch and Xray stopped, DNS to a resolver on the LAN got an answer: ${got}"; }
probes
bound
sealed "with the kill switch and Xray stopped"
# A mesh VPN's own traffic, marked 0x80000, which Tailscale's rule 5210 sends
# to main before the kill switch's rules: with Xray gone, it doesn't get out
# either (rules 98 and 99), and with Xray back it goes through TUN.
sudo ip rule add pref 5210 fwmark 0x80000/0xff0000 lookup main
! marked 1.1.1.1 443 || { routes; die "with the kill switch and Xray stopped, a mesh VPN's marked connection got out directly"; }
sudo docker start "${ks}" "${client}" >/dev/null
sleep 2
[ "$(ip rule show pref 9001 | grep -c .)" = 1 ] || { routes; die "the kill switch's start added its rules twice"; }
for fam in -4 -6; do
  [ "$(ip "${fam}" rule show pref 9000 | grep -c ' oif eth0 ')" = 3 ] \
    || { routes; die "after the kill switch's start, ip ${fam} rule 9000 does not hold the uplink's three"; }
done
through 15 || { routes; die "with the kill switch and Xray back, a plain request did not go through TUN and dotdash"; }
marked tun-target.test 8080 || { routes; die "with Xray back, a mesh VPN's marked connection did not go through TUN"; }
sudo ip rule del pref 5210

# bypass: a socket marked 0x4000, user nobody's processes and the sink's port
# 443 go around dotdash, out of the machine's own network, with Xray down too,
# while root's other traffic stays inside, to the sink's other ports too; their
# DNS still lands in Xray's. A wrong entry, uid 0, is refused.
# The check's start_period ends the wait on it after a minute.
rc=0
printf 'uid:0\n' | sudo timeout 300 morzer config set --set-file bypass=- >/dev/null 2>&1 || rc=$?
[ "${rc}" != 124 ] || die "bypass=uid:0 was neither taken nor refused within 5 minutes"
[ "${rc}" != 0 ] || die "bypass took uid:0, every root process"
# Replies with Xray down need rp_filter to read their mark (src_valid_mark),
# put back after, as inbound_ports' stage below checks doctor without it.
up=$(ip -4 route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -1)
svm=$(cat "/proc/sys/net/ipv4/conf/${up}/src_valid_mark")
sudo sysctl -qw "net.ipv4.conf.${up}.src_valid_mark=1"
printf 'mark:0x4000/0xff00\nuid:65534\nnet:%s/32 port 443\n' "${sink}" | sudo morzer config set --set-file bypass=- >/dev/null \
  || die "bypass was refused"
out=$(sudo morzer doctor 2>&1) || die "doctor fails with bypass: ${out}"
got=$(leak nobody)
[[ "${got}" == 198.1[89].* ]] || { routes; die "with bypass, user nobody's DNS went around Xray's: ${got:-no answer}"; }
client=$(service_container xray)
began
sudo docker stop "${client}" >/dev/null
marked 1.1.1.1 443 0x4000 || { routes; die "with bypass and Xray stopped, a socket marked 0x4000 did not get out around dotdash"; }
code=$(sudo -u nobody curl -s -o /dev/null -w '%{http_code}' --noproxy '*' --max-time 10 https://1.1.1.1/ || true)
[ "${code}" != 000 ] || { routes; die "with bypass and Xray stopped, user nobody did not get out around dotdash"; }
[ "$(plain https://1.1.1.1/)" = 000 ] || { routes; die "with bypass and Xray stopped, root's plain request got out directly"; }
! marked 1.1.1.1 443 || { routes; die "with bypass and Xray stopped, a mesh VPN's marked connection got out directly"; }
probes
logged | grep -q "^${eth0} tcp 443$" \
  || { routes; die "with bypass net:${sink}/32 port 443 and Xray stopped, the probe to that port did not reach the sink: $(logged | tr '\n' ';')"; }
got=$(logged | grep -v "^${eth0} [a-z]* 443$" || true)
[ -z "${got}" ] || { routes; die "with bypass net:${sink}/32 port 443 and Xray stopped, more reached the sink: $(tr '\n' ';' <<<"${got}")"; }
sudo docker start "${client}" >/dev/null
through 15 || { routes; die "with bypass and Xray back, a plain request did not go through TUN and dotdash"; }
sudo morzer config unset bypass >/dev/null || die "unsetting bypass failed"
for pref in 90 91 92 93 97; do
  ! ip rule show pref "${pref}" | grep -q . || { routes; die "with bypass unset, its rule ${pref} is still there"; }
done
sudo sysctl -qw "net.ipv4.conf.${up}.src_valid_mark=${svm}"

# inbound_ports: a service on this machine that its router forwards, reached
# from off the machine's networks. The router, a network namespace behind a
# veth, takes the machine's default route for the test, as a home router
# holds it, and forwards its port 2222 to this machine's 8022 and 2223 to
# 8023, for a peer behind it on 203.0.113.0/24, a network the machine is not
# on. A service on 8022 and 8023 sends a banner and echoes a line. 8022 is
# listed: its replies leave by the router; 8023's go into TUN as before and
# never reach the peer. A strict rp_filter fails doctor until src_valid_mark
# is on; then, with Xray stopped too and tcp_fwmark_accept on, the peer still
# gets its answers, and nothing this machine opens gets out, from port 8022
# or any other. The value goes in while eth0 still holds the default route,
# loose as systemd sets it, so the change's health checks see the machine as
# it was.
inbound=/rig/client/tun/inbound.py
sudo tee "${inbound}" >/dev/null <<'EOF'
import socket, sys, threading
def serve(port):
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    s.bind(("0.0.0.0", port))
    s.listen(8)
    while True:
        c = s.accept()[0]
        threading.Thread(target=talk, args=(c, port), daemon=True).start()
def talk(c, port):
    with c:
        c.sendall(b"banner %d\n" % port)
        c.sendall(c.recv(64))
if sys.argv[1] == "serve":  # serve <port...>
    for port in sys.argv[2:]:
        threading.Thread(target=serve, args=(int(port),)).start()
else:  # talk <host> <port> [<local port>]: the banner and the echo
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    if len(sys.argv) > 4:
        s.bind(("0.0.0.0", int(sys.argv[4])))
    s.settimeout(5)
    s.connect((sys.argv[2], int(sys.argv[3])))
    f = s.makefile("rb")
    banner = f.readline()
    s.sendall(b"echo\n")
    print(banner.decode().strip(), f.readline().decode().strip())
EOF
talk() { # <netns, or - for this machine> <host> <port> [<local port>]: what the service there answers, or nothing
  local ns=$1
  shift
  if [ "${ns}" = - ]; then
    sudo python3 "${inbound}" talk "$@" 2>/dev/null || true
  else
    sudo ip netns exec "${ns}" python3 "${inbound}" talk "$@" 2>/dev/null || true
  fi
}
sysctls=$(sysctl net.ipv4.conf.all.rp_filter net.ipv4.conf.eth0.rp_filter net.ipv4.tcp_fwmark_accept | tr -d ' ')
sudo sysctl -qw net.ipv4.conf.all.rp_filter=0 net.ipv4.conf.eth0.rp_filter=2
sudo morzer config set inbound_ports=8022 >/dev/null || die "inbound_ports=8022 was refused"
sudo ip netns add inbwan
sudo ip netns add inbpeer
sudo ip link add wan0 type veth peer name wanlan
sudo ip link set wanlan netns inbwan
sudo ip addr add 10.97.0.2/24 dev wan0 && sudo ip link set wan0 up
sudo sysctl -qw net.ipv4.conf.wan0.rp_filter=2
sudo ip netns exec inbwan sh -c 'ip link set lo up && ip addr add 10.97.0.1/24 dev wanlan && ip link set wanlan up
  ip link add wanext type veth peer name peerif && ip link set peerif netns inbpeer
  ip addr add 203.0.113.1/24 dev wanext && ip link set wanext up && sysctl -qw net.ipv4.ip_forward=1
  iptables -t nat -A PREROUTING -p tcp --dport 2222 -j DNAT --to-destination 10.97.0.2:8022
  iptables -t nat -A PREROUTING -p tcp --dport 2223 -j DNAT --to-destination 10.97.0.2:8023'
sudo ip netns exec inbpeer sh -c 'ip link set lo up && ip addr add 203.0.113.10/24 dev peerif && ip link set peerif up
  ip route add default via 203.0.113.1'
sudo python3 "${inbound}" serve 8022 8023 >/dev/null 2>&1 &
sudo ip netns exec inbpeer python3 "${inbound}" serve 9000 >/dev/null 2>&1 &
default=$(ip -4 route show default)
sudo ip route del default
sudo ip route add default via 10.97.0.1 dev wan0
uplinks() { # what nft marks connections in on, by the kill switch's nft
  sudo docker exec "$(service_container killswitch)" nft list set ip dotdash_inbound uplinks 2>&1 || true
}
# The kill switch's nft table follows last, and TUN stays up.
for _ in $(seq 15); do grep -q '"wan0"' <<<"$(uplinks)" && ip -o link show Meta >/dev/null 2>&1 && break; sleep 1; done
grep -q '"wan0"' <<<"$(uplinks)" || { routes; die "inbound_ports' nft table did not follow the default route to the router: $(uplinks)"; }
ip route show table 9005 | grep -q '^default via 10.97.0.1 dev wan0' \
  || { routes; die "inbound_ports' table 9005 did not follow the default route to the router"; }
ip -o link show Meta >/dev/null 2>&1 || die "with the router holding the default route, the TUN interface went"
[ "$(talk inbwan 10.97.0.2 8022)" = "banner 8022 echo" ] \
  || { routes; die "with inbound_ports, the router itself, on the machine's network, got no answer from 8022"; }
got=$(talk inbpeer 203.0.113.1 2222)
[ "${got}" = "banner 8022 echo" ] \
  || { routes; die "with inbound_ports=8022, a peer off the machine's networks got no answer through the router: ${got:-nothing}"; }
got=$(talk inbpeer 203.0.113.1 2223)
[ -z "${got}" ] || { routes; die "port 8023 is not in inbound_ports, but the peer got its answer: ${got}"; }

sudo sysctl -qw net.ipv4.conf.wan0.rp_filter=1
out=$(sudo morzer doctor 2>&1) && die "doctor passes with a strict rp_filter on the router's interface"
tr -s '[:space:]' ' ' <<<"${out}" | grep -qF 'net.ipv4.conf.wan0.src_valid_mark=1' \
  || die "doctor failed, but not naming src_valid_mark for a strict rp_filter: ${out}"
sudo sysctl -qw net.ipv4.conf.wan0.src_valid_mark=1
out=$(sudo morzer doctor 2>&1) || true
tr -s '[:space:]' ' ' <<<"${out}" | grep -qF 'rp_filter is strict' && die "doctor still names a strict rp_filter with src_valid_mark on: ${out}"
got=$(talk inbpeer 203.0.113.1 2222)
[ "${got}" = "banner 8022 echo" ] \
  || { routes; die "with a strict rp_filter and src_valid_mark, the peer got no answer: ${got:-nothing}"; }

sudo sysctl -qw net.ipv4.tcp_fwmark_accept=1
client=$(service_container xray)
sudo docker stop "${client}" >/dev/null
ip -o link show Meta >/dev/null 2>&1 && die "with Xray stopped, its TUN interface is still there"
got=$(talk inbpeer 203.0.113.1 2222)
[ "${got}" = "banner 8022 echo" ] || { routes; die "with Xray gone, the peer got no answer from 8022: ${got:-nothing}"; }
got=$(talk - 203.0.113.10 9000)
[ -z "${got}" ] || { routes; die "with Xray gone, this machine reached the peer directly: ${got}"; }
got=$(talk - 203.0.113.10 9000 8022)
[ -z "${got}" ] || { routes; die "with Xray gone, a connection this machine opened from port 8022 reached the peer directly: ${got}"; }

sudo ip route del default
# shellcheck disable=SC2086 # the route's words
sudo ip route add ${default}
sudo docker start "${client}" >/dev/null
sudo pkill -f "${inbound} serve" || true
sudo ip netns pids inbpeer | xargs -r sudo kill
sudo ip netns del inbpeer
sudo ip netns del inbwan
sudo ip link del wan0 2>/dev/null || true
# shellcheck disable=SC2086 # name=value pairs
sudo sysctl -qw ${sysctls}
through 15 || { routes; die "with inbound_ports, back on eth0's default route, a plain request did not go through TUN and dotdash"; }

# Boot, before Xray exists. A reboot's slate: the client stopped and the kill
# switch's rules out. Then the manifest's boot step, the release's
# killswitch.sh boot, run on this machine as its unit runs it, given bypass
# as its environment file holds it and inbound_ports as the service's
# environment names it: its rules hold with Xray absent,
# both families, the DNS table and the dead end too, and bypass's and
# inbound_ports' wait for the client, whose start adds them. No reboot here,
# so that the step runs before the network comes up is the unit's to keep;
# with the network up, as where an initrd brings it up first, the step holds a
# socket bound to the uplink too.
release=$(sudo docker inspect -f '{{range .Mounts}}{{if eq .Destination "/killswitch"}}{{.Source}}{{end}}{{end}}' \
  "$(service_container killswitch)")
[ -x "${release}/killswitch.sh" ] || die "the killswitch service mounts no release's killswitch.sh: ${release:-none}"
svm=$(cat /proc/sys/net/ipv4/conf/eth0/src_valid_mark)
sudo sysctl -qw net.ipv4.conf.eth0.src_valid_mark=1
bypass='mark:0x4000/0xff00'
printf '%s\n' "${bypass}" | sudo morzer config set --set-file bypass=- >/dev/null || die "bypass=${bypass} was refused"
out=$(sudo morzer stop 2>&1) || die "morzer stop failed: ${out}"
sudo "${release}/killswitch.sh" off >/dev/null
ip -o link show Meta >/dev/null 2>&1 && die "with the client stopped, its TUN interface is still there"
{ ip rule; ip -6 rule; } | grep -qE '^(9[0-9]|899[45]|900[0-2]):' && { routes; die "with the kill switch's rules out, some are still there"; }
keep=/etc/systemd/networkd.conf.d/50-dotdash-client-keep-rules.conf
sudo rm -f "${keep}"
began
sudo env DOTDASH_CLIENT_PARAM_BYPASS="${bypass}" INBOUND_PORTS=8022 "${release}/killswitch.sh" boot >/dev/null \
  || die "the boot step failed"
for fam in -4 -6; do
  for pref in 98 99 9001 9002; do
    ip "${fam}" rule show pref "${pref}" | grep -q . || { routes; die "after the boot step, there is no ip ${fam} rule ${pref}"; }
  done
  [ "$(ip "${fam}" rule show pref 9000 | grep -c ' oif eth0 ')" = 3 ] \
    || { routes; die "after the boot step, ip ${fam} rule 9000 does not hold the uplink's three"; }
  ip "${fam}" route show table 9002 | grep -q '^unreachable default' \
    || { routes; die "after the boot step, ip ${fam} table 9002 is not unreachable"; }
  ip "${fam}" route show table 9007 | grep -q ' dev eth0 ' || { routes; die "after the boot step, ip ${fam} table 9007 has no dead end"; }
  for pref in 92 97; do
    ! ip "${fam}" rule show pref "${pref}" | grep -q . || { routes; die "the boot step put in bypass's ip ${fam} rule ${pref}"; }
  done
done
! ip rule show pref 8994 | grep -q . || { routes; die "the boot step put in inbound_ports' rule 8994"; }
sudo nft list table inet dotdash >/dev/null || die "after the boot step, there is no nft table inet dotdash"
[ -f "${keep}" ] || die "the boot step did not write ${keep}"
probes
bound
sealed "at boot, before Xray exists"
out=$(sudo morzer start 2>&1) || die "morzer start after the boot step failed: ${out}"
for _ in $(seq 15); do ip rule show pref 8994 | grep -q . && ip -6 rule show pref 92 | grep -q . && break; sleep 1; done
for fam in -4 -6; do
  ip "${fam}" rule show pref 92 | grep -q 'fwmark 0x4000/0xff00' \
    || { routes; die "with the client started after the boot step, bypass's ip ${fam} rule 92 is not there"; }
done
ip rule show pref 8994 | grep -q . || { routes; die "with the client started after the boot step, inbound_ports' rule 8994 is not there"; }
through 15 || { routes; die "with the client started after the boot step, a plain request did not go through TUN and dotdash"; }
sudo morzer config unset bypass >/dev/null || die "unsetting bypass failed"
sudo sysctl -qw "net.ipv4.conf.eth0.src_valid_mark=${svm}"
sudo rm -f "${keep}"

sudo morzer config set killswitch=off >/dev/null
ip rule | grep -qE '^900[12]:' && { routes; die "with killswitch=off, the kill switch's rules are still there"; }
through 15 || { routes; die "with killswitch=off, a plain request did not go through TUN and dotdash"; }
sudo morzer config unset killswitch >/dev/null
ip rule | grep -qE '^9002:' || { routes; die "with killswitch back on, its rules are not back"; }

# The subscription's outbounds, as Xray runs them, carry its mark (the image's
# XRAY_SUBSCRIPTION_MARK): without it, its links' connections to a real
# server, which leave by the uplink as this local stand-in's don't, would
# find no way out.
running=/proc/$(sudo docker inspect -f '{{.State.Pid}}' "$(service_container xray)")/root/run/xray/20-subscription.json
got=$(sudo jq -c '[.outbounds[] | .streamSettings.sockopt.mark] | unique' "${running}" 2>&1) || true
[ "${got}" = '[11821]' ] || die "under tun, the subscription's outbounds do not all carry Xray's mark, 11821: ${got}"

# Rules that name a program. tun alone refuses one, and apps alone is refused
# whole, as it would take this machine out of TUN. Under both, Xray finds the
# programs of user nobody, whose sockets root reads only with SYS_PTRACE: curl
# by its path, its folder and its name, and Python on an IPv6 socket to an IPv4
# address, as Java's are. busybox's wget, which no rule names, takes the default
# way. A rule may match nothing for a minute after Xray starts.
refuses() { # <line for block_rules> <message, which the line ends>: and nothing changes
  local out was
  was=$(sudo morzer config get block_rules)
  ! out=$(printf '%s\n' "$1" | sudo morzer config set --set-file block_rules=- 2>&1) || die "block_rules took $1"
  grep -qF -- "$2$1" <<<"${out}" || die "the refusal of $1 does not say why: ${out}"
  [ "$(sudo morzer config get block_rules)" = "${was}" ] || die "the refused $1 changed block_rules"
}
refuses PROCESS-NAME,curl 'app rules need the tun and apps profiles on Linux: '
! out=$(sudo morzer config set installation.profile=apps 2>&1) || die "the apps profile was taken without tun"
grep -qF 'the apps profile needs tun: installation.profile=tun,apps' <<<"${out}" || die "the refusal of apps alone does not say why: ${out}"
ip -o link show Meta >/dev/null 2>&1 || die "refusing apps alone took the TUN interface away"
sudo morzer config set installation.profile=tun,apps >/dev/null || die "installation.profile=tun,apps was refused"
sudo morzer config set diagnostics=on >/dev/null || die "could not set diagnostics=on"
through 15 || { routes; die "under tun,apps, a plain request did not go through TUN and dotdash"; }
name="PROCESS-NAME takes a program's file name, such as firefox; PROCESS-PATH takes its path: "
path='PROCESS-PATH takes a full path, such as /usr/bin/curl, or a folder ending in /: '
refuses PROCESS-NAME,/usr/bin/curl "${name}"
refuses 'PROCESS-NAME,bin\curl' "${name}"
refuses PROCESS-PATH,self/ "${path}"
refuses 'AND,((PROCESS-PATH,curl),(DOMAIN,a.example))' "${path}"
refuses 'AND,((PROCESS-NAME,curl),(PROCESS-PATH,/usr/bin/))' \
  'an AND rule holds at most one domain, one IP, one port and one app condition, as one Xray rule does: '

ask() { # <program> <URL>: the status nobody's program gets, or none
  case $1 in
    curl) sudo -u nobody curl -s -o /dev/null -w '%{http_code}' --noproxy '*' --max-time 8 "$2" 2>/dev/null | sed 's/^000$/none/' || true ;;
    wget) if sudo -u nobody busybox wget -q -T 8 -O /dev/null "$2" 2>/dev/null; then echo 200; else echo none; fi ;;
    python) sudo -u nobody python3 -c 'import socket, sys, urllib.parse
u = urllib.parse.urlsplit(sys.argv[1])
s = socket.socket(socket.AF_INET6)
s.settimeout(8)
s.connect(("::ffff:" + socket.gethostbyname(u.hostname), u.port or 80))
s.sendall(f"GET {u.path} HTTP/1.0\r\nHost: {u.netloc}\r\n\r\n".encode())
print(int(s.recv(64).split()[1]))' "$2" 2>/dev/null || echo none ;;
  esac
}
takes() { # <program> <URL> <status, or none> <the log's words for its rule>: polled for 90 s
  local got route log since end=$((SECONDS + 90)) host=${2#*://}
  host=${host%%[:/]*}
  while :; do
    since=$(date -u +%FT%TZ)
    got=$(ask "$1" "$2")
    sleep 1 # the log written
    log=$(sudo docker logs --since "${since}" "$(service_container xray)" 2>&1)
    route=$(grep 'Hit route rule' <<<"${log}" | grep -F ":${host}:" | tail -n 1 || true)
    [ "${got}" = "$3" ] && [[ "${route}" == *"$4"* ]] && return 0
    [ "${SECONDS}" -lt "${end}" ] || die "$1 to $2 got ${got}, not $3 by $4: ${route:-no route in the log}: $(grep -i process <<<"${log}" | tail -n 3)"
    sleep 2
  done
}
python=$(readlink -f "$(command -v python3)")
printf 'PROCESS-PATH,/usr/bin/curl\nPROCESS-NAME,%s\n' "${python##*/}" | sudo morzer config set --set-file block_rules=- >/dev/null \
  || die "under tun,apps, block rules naming programs were refused"
takes curl http://tun-target.test:8080/sub none '[block-1] so taking detour [block]'
takes python http://tun-target.test:8080/sub none '[block-2] so taking detour [block]'
takes wget http://tun-target.test:8080/sub 200 '[default] so taking detour [dotdash-'
printf 'PROCESS-PATH,/usr/bin/\n' | sudo morzer config set --set-file block_rules=- >/dev/null \
  || die "under tun,apps, a block rule naming a folder was refused"
takes curl http://tun-target.test:8080/sub none '[block-1] so taking detour [block]'
takes wget http://tun-target.test:8080/sub 200 '[default] so taking detour [dotdash-'
printf 'AND,((PROCESS-NAME,curl),(DOMAIN,tun-target.test))\n' | sudo morzer config set --set-file block_rules=- >/dev/null \
  || die "under tun,apps, an AND rule naming a program was refused"
printf 'DOMAIN,www.gstatic.com\nPROCESS-NAME,curl\n' | sudo morzer config set --set-file direct_rules=- >/dev/null \
  || die "under tun,apps, a direct rule naming a program was refused"
takes curl http://tun-target.test:8080/sub none '[block-1] so taking detour [block]'
takes python http://tun-target.test:8080/sub 200 '[default] so taking detour [dotdash-'
sudo docker stop client-rig-tun-server >/dev/null
takes curl http://cp.cloudflare.com/generate_204 204 '[direct-2] so taking detour [direct]'
takes wget http://cp.cloudflare.com/generate_204 none '[default] so taking detour [dotdash-'
sudo docker start client-rig-tun-server >/dev/null
# Both rules name curl, which through asks with.
sudo morzer config unset block_rules >/dev/null || die "could not unset block_rules"
printf 'DOMAIN,www.gstatic.com\n' | sudo morzer config set --set-file direct_rules=- >/dev/null || die "could not put direct_rules back"
through 15 || { routes; die "under tun,apps with dotdash back, a plain request did not go through TUN and dotdash"; }

# A time request to a known time server goes directly, one to any other name
# through dotdash, and a rule of the user's own comes first. By the log: no
# answer is waited for, as the runner's network may drop port 123.
time_goes() { # <name> <the log's words for its rule>: user nobody's time request to it, polled for 90 s
  local since route end=$((SECONDS + 90))
  while :; do
    since=$(date -u +%FT%TZ)
    sudo -u nobody python3 -c 'import socket, sys
socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b"\x23" + bytes(47), (sys.argv[1], 123))' "$1"
    sleep 1 # the log written
    route=$(sudo docker logs --since "${since}" "$(service_container xray)" 2>&1 | grep 'Hit route rule' | grep -F "for [udp:$1:123]" | tail -n 1 || true)
    [[ "${route}" == *"$2"* ]] && return 0
    # A balancer names no link until a probe answers, up to a minute after a start.
    [ "${SECONDS}" -lt "${end}" ] || die "a time request to $1 did not go by $2: ${route:-no route in the log}"
    sleep 2
  done
}
time_goes pool.ntp.org '[time-pool.ntp.org] so taking detour [time-pool.ntp.org]'
time_goes tun-target.test '[default] so taking detour [dotdash-'
# Xray sends a socket's packets all by its first one's rule: one that asked a
# time server and then sends elsewhere, as a page's WebRTC can, still reaches
# that server alone.
began
sudo -u nobody python3 -c 'import socket, sys
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
for to in (("pool.ntp.org", 123), (sys.argv[1], 123), (sys.argv[1], 443)): s.sendto(b"\x23" + bytes(47), to)' "${sink}"
sleep 1 # the sink's log written
sealed "a socket that asked a time server first"
printf 'DST-PORT,123\n' | sudo morzer config set --set-file proxy_rules=- >/dev/null || die "could not set proxy_rules"
time_goes pool.ntp.org '[proxy-1] so taking detour [dotdash-'
sudo morzer config unset proxy_rules >/dev/null
echo "40-tun.sh: time requests to known time servers go directly, unless a rule says otherwise"

# pid: host leaves Xray's container no PID namespace whose end would take its
# processes down: killed, it leaves none behind, and Docker starts it again.
client=$(service_container xray)
init=$(sudo docker inspect -f '{{.State.Pid}}' "${client}")
pids=$(sudo docker top "${client}" -o pid | tail -n +2 | tr -d ' ')
[ "$(grep -c . <<<"${pids}")" -ge 2 ] || die "under apps, Xray's container shows fewer than two processes: ${pids}"
sudo kill -9 "${init}"
for _ in $(seq 10); do [ "$(sudo docker inspect -f '{{.State.Pid}}' "${client}")" != "${init}" ] && break; sleep 1; done
for pid in ${pids}; do
  ! sudo kill -0 "${pid}" 2>/dev/null || die "under apps, Xray killed left process ${pid} behind: $(sudo cat "/proc/${pid}/cmdline" | tr '\0' ' ')"
done
through 30 || { routes; die "under apps, with Xray back after a kill, a plain request did not go through TUN and dotdash"; }
sudo morzer config unset diagnostics >/dev/null
echo "40-tun.sh: under tun,apps a rule names another user's program, and a killed Xray leaves no process"

sudo morzer config unset installation.profile >/dev/null
ip -o link show Meta >/dev/null 2>&1 && die "back on the base files, the TUN interface is still there"
{ ip rule; ip -6 rule; } | grep -qE '^(899[4-9]|900[0-2]):' && { routes; die "back on the base files, the kill switch's rules are still there"; }
[ -z "$(ip route show table 9005 2>/dev/null)" ] || { routes; die "back on the base files, inbound_ports' table 9005 is still there"; }
tables=$(sudo docker exec "$(service_container killswitch)" nft list tables 2>&1)
grep -q dotdash <<<"${tables}" && die "back on the base files, the kill switch's nft tables are still there: ${tables}"
sudo morzer config unset inbound_ports >/dev/null
direct || { routes; die "back on the base files, DNS does not reach the LAN resolver as before: $(leak)"; }
printf 'http://%s:8088/sub' "${host}" | sudo morzer secret set subscription_url >/dev/null
sudo morzer config unset probe_url >/dev/null
sudo morzer config unset direct_rules >/dev/null
sudo rm -f "${home}/subscription_url.json"
sudo docker restart "$(service_container xray)" >/dev/null
sudo docker rm -f client-rig-tun-server client-rig-tun-sub >/dev/null
sudo ip netns pids dnslan | xargs -r sudo kill
sudo ip netns del dnslan
sudo ip link del dnsbr 2>/dev/null || true
sudo iptables -t mangle -D POSTROUTING -d "${sink}" ! -o Meta -j TEE --gateway 10.96.0.2
sudo ip6tables -t mangle -D POSTROUTING -d "${sink6}" ! -o Meta -j TEE --gateway 2001:db8:96::2
sudo ip netns pids sink | xargs -r sudo kill
sudo ip netns del sink
sudo ip link del sinkbr 2>/dev/null || true
sudo ip addr del "${server}/32" dev lo
sudo ip -6 addr del "${server6}/128" dev lo
sudo ip -6 route del default via 2001:db8:1::1 dev eth0
sudo ip -6 addr del 2001:db8:1::2/64 dev eth0
sudo sysctl -qw "net.ipv6.conf.eth0.disable_ipv6=${v6}" "net.ipv6.conf.lo.disable_ipv6=${lo6}"
[ "$(plain https://www.gstatic.com/generate_204)" = 204 ] || die "back on the base files, the rig's own requests don't get out"
echo "40-tun.sh: under tun, plain requests, the machine's and a LAN's, go through dotdash and never around it, IPv6 too, with Xray down and from boot too, as the sink shows; a forwarded service answers off-link peers with inbound_ports; back to the base files cleanly"
