# The whole machine

The `tun` profile sends every connection on the machine through dotdash,
with no proxy settings: its Docker containers' and IPv6 included. The proxy
port and the [rules](rules.md) stay as they are. It is Linux-only: a
[Mac](mac.md) refuses it, as TUN there would route Docker Desktop's VM.

```sh
sudo morzer config set installation.profile=tun
sudo morzer config unset installation.profile     # back to the proxy port alone
```

- DNS answers with fake addresses, and the names go to dotdash, which
  resolves them. Questions to any resolver not on this machine, such as the
  router DHCP named, get those answers too, whoever asks: any user,
  systemd-resolved, a container. While Xray is down they go nowhere.
  `dns_server` (`1.1.1.1`), asked directly, answers only for
  dotdash's server names, the direct rules, and `.lan`, `.local` and
  `.home.arpa` names. Set it to your router's address for the LAN's own
  names, or where public resolvers don't answer:

    ```sh
    sudo morzer config set dns_server=192.168.1.1
    ```

- With dotdash out of reach, nothing gets out around it. Nor while Xray
  itself is down, after a crash or on the restart for a new subscription,
  nor while dotdash-client is updated or stopped: a
  [kill switch](#the-kill-switch) keeps routing rules that let only Xray's
  own connections and the LAN out then. `sudo morzer doctor` checks they are
  in place, IPv6's too.
- Networks the machine is directly on, such as its LAN, stay reachable
  directly. A service the router forwards to this machine answers the
  internet with [`inbound_ports`](#a-service-the-router-forwards).
- The subscription and the dotdash server must be reachable over the
  machine's main interface, as they normally are. With no link that
  answers, as on a first start, the subscription's fetch alone goes
  directly, from Xray.

Xray then runs as root with `NET_ADMIN`, `DAC_OVERRIDE` and
`NET_BIND_SERVICE`, on the host's network, with `/dev/net/tun`: a TUN
interface takes nothing less. Its root filesystem stays read-only.

## The kill switch

The kill switch runs beside Xray as root with `NET_ADMIN` alone, on the
host's network. It keeps routing rules, and an nftables table that sends DNS
into TUN. They stay when it stops, so an update, a restart or
`sudo morzer stop` never opens the machine: stopped, it reaches nothing but
its LAN until dotdash-client starts again. Leaving the profile takes them
out: the base files run the same service, which removes them and then idles.

They live in the kernel alone, so a reboot takes them out too. If the machine
reaches nothing but its LAN, or resolves no name, with dotdash-client gone,
removed or with Docker down, take them out by hand (`nft` is in the
nftables package):

```sh
for p in 9001 9002; do sudo ip rule del pref $p; sudo ip -6 rule del pref $p; done
sudo nft delete table inet dotdash
# and with inbound_ports set
for p in 8994 8995; do sudo ip rule del pref $p; done
sudo ip route flush table 9005
sudo nft delete table ip dotdash_inbound
```

Remove dotdash-client only after leaving the profile, or run that after.

### From boot

At boot the rules come back with dotdash-client, once Docker starts it, and
until then the machine gets out directly. A unit that puts them in before the
network comes up closes that gap. It takes `nft`, and the kill switch's DNS
table word for word, so the kill switch keeps it:

```text title="/etc/dotdash-killswitch.nft"
table inet dotdash {
	chain output {
		type nat hook output priority dstnat; policy accept;
		meta skgid 65531 return
		fib daddr type local return
		meta l4proto { tcp, udp } th dport 53 dnat ip to 192.0.2.53
		meta l4proto { tcp, udp } th dport 53 dnat ip6 to 2001:db8::53
	}
	chain prerouting {
		type nat hook prerouting priority dstnat; policy accept;
		fib daddr type local return
		meta l4proto { tcp, udp } th dport 53 dnat ip to 192.0.2.53
		meta l4proto { tcp, udp } th dport 53 dnat ip6 to 2001:db8::53
	}
}
```

```ini title="/etc/systemd/system/dotdash-killswitch.service"
[Unit]
Description=dotdash kill switch rules, before the network
DefaultDependencies=no
Wants=network-pre.target
Before=network-pre.target shutdown.target
Conflicts=shutdown.target

[Service]
Type=oneshot
# The kill switch's rules, IPv4's and IPv6's ($$ is systemd's $).
ExecStart=-/bin/sh -c 'for f in -4 -6; do ip $$f rule add pref 9001 lookup main suppress_prefixlength 0; ip $$f route replace unreachable default table 9002; ip $$f rule add pref 9002 lookup 9002; done'
ExecStart=-/usr/sbin/nft -f /etc/dotdash-killswitch.nft

[Install]
WantedBy=sysinit.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable dotdash-killswitch.service
```

Xray's own connections get out seconds after Docker starts dotdash-client,
once the kill switch adds the rule that lets them (pref 9000), and so do
[`inbound_ports`](#a-service-the-router-forwards)' replies: the unit adds
none of their rules. Off the
profile, the base files' service takes the unit's rules out at each boot;
disable the unit before removing dotdash-client:

```sh
sudo systemctl disable dotdash-killswitch.service
```

## A service the router forwards

A service on this machine that the router forwards from the internet, such
as SSH, gets no answer under `tun` to a peer off the machine's networks: the
kill switch sends the replies into TUN, where they go nowhere. The LAN's own
connections are answered as before. `inbound_ports` lists the local TCP
ports whose connections are answered the way they came:

```sh
sudo morzer config set inbound_ports="22 443"
sudo morzer config unset inbound_ports     # none again
```

Ports go by spaces or commas, from 1 to 65535; anything else fails the
change. They are the ports the service listens on here, not the router's: a
router that forwards its port 2222 to this machine's 22 takes `22`.

- **Replies alone.** A connection that comes in on the interface of the
  machine's default route, to a listed port of the machine itself, is marked
  as it opens, and its replies leave by that interface, around TUN. Nothing
  else does: not a connection this machine opens, from that port or any
  other, whatever the user or program, nor one in through TUN, a container's
  bridge or loopback. It opens no port, adds no firewall rule that accepts
  anything, and leaves the router's forwarding to you.
- **Taking a port off the list**, or unsetting it, stops its open
  connections' replies too.
- **One uplink, IPv4, TCP.** One default route, on the interface the router
  is on, and a router that forwards to the machine's own address, as a home
  router's port forwarding does. Not covered: UDP, IPv6, several default
  routes, and ports Docker publishes for a container, whose connections go
  to the container's address rather than the machine's.
- **With no default route**, the replies are unreachable, never sent
  another way.

### rp_filter

A strict `rp_filter` on that interface (`1`, the greater of
`net.ipv4.conf.all.rp_filter` and the interface's) drops a connection from
off the machine's networks before it is marked, as the way back it finds is
TUN. `doctor` fails then, and names the fix: `src_valid_mark=1` has the check
look with the connection's mark, and keeps it strict; `rp_filter=2` makes it
loose. `eth0` below stands for the interface of the default route
(`ip route show default`).

While Xray is down, after a crash or on its restart for a new subscription,
a reply finds no route before it can be marked, and a loose `rp_filter`
drops the connection too. Two settings keep the replies going then, open
connections' and new ones': `tcp_fwmark_accept`, so the service's socket
takes the mark from the connection's first packet, and `src_valid_mark`
where `rp_filter` is on. Without them, the replies stop with everything else
until Xray is back. `tcp_fwmark_accept` hands any connection its first
packet's mark; nothing but this marks packets coming in, unless your own
firewall does.

```sh
printf '%s\n' net.ipv4.tcp_fwmark_accept=1 net.ipv4.conf.eth0.src_valid_mark=1 \
  | sudo tee /etc/sysctl.d/90-dotdash-inbound.conf
sudo sysctl --system
```

### Checking it

Connect from off the machine's networks, such as a phone off Wi-Fi, to the
router's address and forwarded port: `nc 203.0.113.7 2222` shows the SSH
server's banner. From the LAN, a connection to the router's own address may
be answered by the router itself (hairpin NAT), and proves nothing.
`sudo morzer doctor` checks the rules and the `rp_filter`, and names the
settings Xray's restarts need. On the machine:

```sh
ip rule show pref 8994          # fwmark 0x10000000/0x10000000 lookup 9005
ip route show table 9005        # the default route's interface's routes, never Meta's
sudo docker exec $(sudo docker ps -qf name=killswitch) nft list table ip dotdash_inbound
```

## A gateway for the LAN

Under `tun`, the machine can be its LAN's gateway: devices whose gateway is
its address go through dotdash too, with nothing to set up on them.

It is a gateway beside the main router, on the same LAN: one network
interface, and the main router keeps the internet link and hands out
addresses. It doesn't replace the router. Making this machine the LAN's only
router, with two interfaces, its own DHCP server and NAT, is host setup that
dotdash leaves to you; a router system such as OpenWrt suits that better.

It carries IPv4 only. IPv6 from the LAN can't go through it, so step 4 turns
IPv6 off around it, before any device is pointed at it.

!!! note
    `192.168.1.10` below stands for this machine's LAN address
    (`hostname -I` shows it): use yours.

1. **Turn it on**, so `doctor` checks the host for it:

    ```sh
    sudo morzer config set gateway=true
    ```

2. **Let the host forward.** It must forward IPv4:

    ```sh
    echo net.ipv4.ip_forward=1 | sudo tee /etc/sysctl.d/90-dotdash-gateway.conf
    sudo sysctl --system
    ```

    Docker sets the host's `FORWARD` policy to `DROP` on many machines, which
    drops the LAN's traffic before TUN sees it (dropped, never sent around
    dotdash). Two rules in Docker's `DOCKER-USER` chain let it through:

    ```sh
    sudo iptables -I DOCKER-USER -o Meta -j ACCEPT
    sudo iptables -I DOCKER-USER -i Meta -j ACCEPT
    ```

    They don't outlive a reboot by themselves: add them to whatever restores
    the host's firewall, or to a systemd unit that runs after
    `docker.service`. `doctor` names whichever is missing.

3. **Answer the LAN's DNS**, if devices are to ask this machine:

    ```sh
    sudo morzer config set dns_listen=192.168.1.10:53
    ```

    Not `0.0.0.0:53`, which clashes with systemd-resolved's stub.

4. **Turn IPv6 off around it.** A main router that advertises IPv6 gives
   every device a second way out, straight past this machine. Turn off IPv6,
   or its router advertisements, on the main router; failing that, on each
   device. Then check on this machine:

    ```sh
    ip -6 route show default     # prints nothing once the main router stops advertising
    ```

    A line with `proto ra` there means the LAN still has IPv6 from the main
    router.

5. **Point devices at it:** hand out `192.168.1.10` as the gateway (and DNS
   server) from the main router's DHCP, or set it on each device.

6. **Check from a device:** an IP checker shows the dotdash exit, and an IPv6
   test (`curl -6 https://api6.ipify.org`) fails rather than showing the
   device's own address.
