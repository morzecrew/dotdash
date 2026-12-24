# The whole Linux machine

On Linux, the `tun` profile sends every connection on the machine through
dotdash, containers and IPv6 included, with no proxy settings. The proxy port
and the [rules](rules.md) stay. A Mac and Windows have a `tun` profile too, set
up another way: see [On a Mac](mac.md) and
[On Windows](windows.md#the-whole-pc). What the kill switch guarantees on each
system is [compared below](#what-the-kill-switch-guarantees).

```sh
sudo morzer config set installation.profile=tun
sudo morzer config unset installation.profile     # back to the proxy port alone
```

## How it works

- Xray answers all DNS with fake addresses and resolves names through
  dotdash.
- `dns_server` (`1.1.1.1`) answers directly for dotdash's servers, the direct
  rules, and `.lan`, `.local` and `.home.arpa` names. Set it to your router
  for LAN names, or where public resolvers fail:

    ```sh
    sudo morzer config set dns_server=192.168.1.1
    ```

- A [kill switch](#the-kill-switch) lets only Xray and the LAN out, even
  while Xray is down, updated or stopped.
- The server and subscription must be reachable over the main interface.
- Xray runs as root with `NET_ADMIN`, `DAC_OVERRIDE` and `NET_BIND_SERVICE`,
  on the host's network, with `/dev/net/tun` and a read-only root. The
  [`apps` profile](rules.md#on-linux-the-apps-profile), for rules that name a
  program, gives it more.

### The clock

Time requests (NTP, UDP port 123) to well-known time servers go directly, not
through dotdash, on Linux, a Mac and Windows alike. Many upstream providers
block that port, and without it the clock drifts. A server refuses REALITY
links from a device more than two minutes off.

- **Which servers:** those that systems ask by default:

    | System | Time servers |
    | --- | --- |
    | Linux | `pool.ntp.org` and every name under it; `ntp.ubuntu.com`, `1` to `4.ntp.ubuntu.com` and `ntp-bootstrap.ubuntu.com`; `time.cloudflare.com`; `time.google.com` and `time1` to `time4.google.com` |
    | Mac, iPhone, iPad | `time.apple.com`, `time.euro.apple.com`, `time.asia.apple.com`, `time-macos.apple.com`, `time-ios.apple.com` |
    | Windows | `time.windows.com`, `time.nist.gov` |
    | Android | `time.android.com` |

    The phones' are for devices that use this machine as [their
    gateway](#a-gateway-for-the-lan).

- **What it reveals:** your network sees an ordinary time request, and the time
  server sees this machine's own address. Nothing else gets out this way: what
  a program sends after a time request, wherever to, reaches that time server
  alone.
- **Your rules come first.** For time through dotdash, if your upstream carries
  it, add `DST-PORT,123` to `proxy_rules`.
- **While Xray is down**, time requests stop too, behind the kill switch.

## The kill switch

The kill switch keeps routing rules, and an nftables table that sends DNS
into TUN. It runs as root with `NET_ADMIN` alone, on the host's network.

- Its rules stay when it stops, so a stopped client leaves only the LAN.
- Only Xray's own connections carry the mark that lets them out by the
  network interface. A program that binds its sockets to the interface
  itself reaches only the LAN.
- Leaving the profile takes them out. After a reboot they are back before
  the network comes up ([From boot](#from-boot)).
- `doctor` checks they are in place.

To turn it off and on:

```sh
sudo morzer config set killswitch=off    # traffic leaves directly while Xray is down
sudo morzer config set killswitch=on
```

With it off, DNS still goes into TUN while TUN is up, and to the network's
resolvers while it is down.

When Xray can't start, so no `apply` finishes, stop the client first, as the
running kill switch puts its rules back within 5 seconds. morzer runs no task
while the client is stopped, so take the rules out with the release's own
script:

```sh
sudo morzer stop
sudo /opt/dotdash-client/current/killswitch/killswitch.sh off    # until the client starts again
```

!!! warning
    Leave the profile, or run those two commands, before removing
    dotdash-client. Otherwise the machine reaches nothing but its LAN.

### What the kill switch guarantees

**Tested** means the client's tests check it on every change. A check that
nothing leaks records any packet that leaves around dotdash, rather than
waiting for a request to fail. **Designed** means the kill switch is built
for it, but no test checks it.

| Under `tun` | Linux | Linux, as a gateway | Mac | Windows |
|---|---|---|---|---|
| Xray up: every connection and DNS query goes through Xray | tested | tested | tested | tested |
| Xray stopped | tested | tested | tested | tested |
| Xray killed | tested | — | tested | tested |
| No links in the subscription | tested | — | tested | tested |
| The kill switch and Xray both restarting, as in an update | tested | — | tested | tested |
| From boot, before Xray starts | tested | — | designed | designed |
| DNS to any resolver while Xray is down | tested | tested | tested | tested |
| IPv6 | tested | tested | designed | tested |
| A mesh VPN's own traffic while Xray is down | tested | — | tested | tested |
| `bypass` lets around only what it names | tested | — | tested | tested |
| `killswitch=off`, then on again | tested | — | tested | tested |
| A program that binds its sockets to the network interface | tested | — | tested | tested |
| WSL2 | — | — | — | tested |

- From boot is tested by running the step morzer runs at boot by hand, not
  by rebooting: that it runs before the network comes up is designed.
- From the network coming up at boot until the client starts, a program that
  binds its sockets to the network interface is not held. The kill switch
  holds it within 5 seconds of the client starting.
- On Linux, `bypass`'s `mark:`, `uid:` and `net:` entries are tested, and
  `tailscale` is designed: the tests have no Tailscale to let around.
- On a Mac, from boot is designed: launchd loads the kill switch at boot
  before anything else, but the tests don't reboot the Mac.
- On a Mac, IPv6 is designed: the TUN takes IPv4 only and the kill switch
  drops IPv6 going out, but the tests' Mac has no IPv6 route to check it on.
- On Windows, from boot is designed: the tests check that the filters are in
  place for the next boot, but don't reboot. Cold boots of a Windows 11
  virtual machine, recorded from outside it, let nothing out but the LAN's own
  traffic.
- On Windows, `bypass`'s `tailscale` is tested with stand-ins for Tailscale's
  daemon and network.
- On Windows, WSL2 is tested: through dotdash while Xray is up, IPv4 alone, and
  nowhere while it's stopped or killed. A virtual machine on the Default Switch
  gets out the same way: tried by hand, not by the tests. The
  [Windows guide](windows.md#virtual-machines-wsl-and-a-hotspot) says how fast
  they stop, and what the kill switch can't hold.

### From boot

Under `tun`, morzer runs the kill switch's rules at every boot, before the
network comes up, and the client keeps them from when Docker starts it.

- The step first runs at the next boot, not during the update that adds it.
- It writes `/etc/systemd/networkd.conf.d/50-dotdash-client-keep-rules.conf`,
  so systemd-networkd keeps the rules when it starts. The file stays after
  you leave the profile.
- Without `nft` on the host, DNS reaches the LAN's resolvers until the client
  starts.
- Where the initrd brings the network up, as Ubuntu 26.04's cloud images do,
  the step runs after it. `morzer doctor` warns, and
  [morzer's guide](https://morzecrew.github.io/morzer/authoring/hooks/#the-gap-before-network-cannot-close)
  has the opt-out.

A unit you added by hand for this before is no longer needed:

```sh
sudo systemctl disable dotdash-killswitch.service
sudo rm /etc/systemd/system/dotdash-killswitch.service /etc/dotdash-killswitch.nft
```

### A mesh VPN

Tailscale beside dotdash-client under `tun`, with the kill switch on:

- **Its own traffic goes through dotdash.** Its connections to its control
  server, relays and peers enter TUN, so its peers beyond the LAN are reached
  through Tailscale's relays, by way of dotdash, and peers on the LAN
  directly.
- **It stops while Xray is down**, as everything else does. Tailscale marks
  its own sockets so they skip routing it sets up for itself; the kill
  switch's rules 98 and 99 catch that mark before Tailscale's own rules can
  send it out the uplink.
- **Its names resolve.** DNS to its resolver, `100.100.100.100`, is left as
  it is, so names under `ts.net` work. Where Tailscale holds all of the
  machine's DNS, its own mode without systemd-resolved, every name gets a
  real answer from it rather than one of dotdash's fake addresses.

ZeroTier binds its sockets to the network interface itself, so with the kill
switch on it reaches only peers on the LAN. Where it runs as a user of its
own, `bypass` with `uid:<its id>` sends it around dotdash.

## Around dotdash

On Linux, `bypass` names traffic that goes around dotdash, out of the
machine's own network, with Xray up or down. A mesh VPN keeps its direct
connections to peers, and keeps working while Xray is down.

### Turning it on

1. Find the uplink, the default route's interface (`eth0` below):

    ```sh
    ip route show default
    ```

2. Let `rp_filter` read the mark the kill switch puts on replies, now and
   after a reboot:

    ```sh
    echo net.ipv4.conf.eth0.src_valid_mark=1 | sudo tee /etc/sysctl.d/90-dotdash-bypass.conf
    sudo sysctl --system
    ```

3. Name what goes around, one entry per line:

    ```sh
    printf 'tailscale\n' | sudo morzer config set --set-file bypass=-
    ```

4. Check it:

    ```sh
    sudo morzer doctor
    ```

`sudo morzer config edit` changes it with the rest of the settings, and
`sudo morzer config unset bypass` sends nothing around dotdash again.

**Why step 2.** With Xray down, `rp_filter`, which most distributions turn
on, finds no way back to a reply's sender and drops the reply, so a bypassed
connection never opens. The kill switch marks those replies with a way back
through the uplink, and `src_valid_mark` lets `rp_filter` read that mark.
Skip it and `config set bypass` is undone, with doctor naming the interface.
A machine with `rp_filter` off (`0`) needs nothing; one already set up for
`inbound_ports` has it.

### Entries

`#` starts a comment.

| Entry | Goes around dotdash |
|---|---|
| `tailscale` | Tailscale's own traffic: its relays, its peers, its control server by address |
| `mark:<value>[/<mask>]` | Sockets with that mark, such as `mark:0x1bd00` for a NetBird peer |
| `uid:<n>[-<m>]` | Processes of that user, or range of users; not root's |
| `net:<address>[/<bits>] [port <p>,<p>]` | Connections to that network, on those ports if named |

What stays inside:

- **Names.** A bypassed service's DNS still goes to dotdash, and a
  connection to a name it looked up goes through dotdash. Only connections
  by address go around, and with `tailscale`, connections to Tailscale's own
  names under `tailscale.com` and `tailscale.io`, which get real addresses.
- **Everything else.** Root's other processes, and unmarked sockets, still
  go through dotdash and stop while Xray is down.

What it reveals: the mesh's control server, relays and peers see this
machine's own address, and its network sees the mesh's traffic. A mark or a
user is only as narrow as the service that owns it; `net:` lets any process
reach that network directly.

On a Mac, `bypass` takes `tailscale`, for the open-source `tailscaled` in
group `_tailscale`, and `group:<name>`: see [a mesh VPN](mac.md#a-mesh-vpn).

## A service the router forwards

Under `tun`, a forwarded service such as SSH can't answer peers outside the
LAN. List its local TCP ports in `inbound_ports` to answer them around TUN:

```sh
sudo morzer config set inbound_ports="22 443"
sudo morzer config unset inbound_ports     # none again
```

- Separate ports by spaces or commas, 1 to 65535.
- List the port the service listens on, not the router's: 2222 forwarded to
  22 takes `22`.
- Only replies to connections in on the default route's interface go around
  TUN. It opens no port.
- Removing a port stops its open connections' replies too.
- It covers one default route, IPv4 and TCP. Not UDP, IPv6 or container
  ports. With no default route, replies are dropped.

### rp_filter

`eth0` below stands for the default route's interface
(`ip route show default`). Set these so replies keep going while Xray
restarts:

```sh
printf '%s\n' net.ipv4.tcp_fwmark_accept=1 net.ipv4.conf.eth0.src_valid_mark=1 \
  | sudo tee /etc/sysctl.d/90-dotdash-inbound.conf
sudo sysctl --system
```

`tcp_fwmark_accept` hands any connection its first packet's mark. Nothing
else marks incoming packets, unless your own firewall does.

### Checking it

From outside the LAN, such as a phone off Wi-Fi, run
`nc 203.0.113.7 2222` against the router. It shows the SSH banner. A test
from the LAN proves nothing. On the machine:

```sh
ip rule show pref 8994          # fwmark 0x10000000/0x10000000 lookup 9005
ip route show table 9005        # the default route's interface's routes, never Meta's
sudo docker exec $(sudo docker ps -qf name=killswitch) nft list table ip dotdash_inbound
```

## A gateway for the LAN

Under `tun`, the machine can be the LAN's gateway. It sits beside the main
router, with one interface, and carries IPv4 only. The main router keeps the
internet link and DHCP. To replace the router, use a system such as OpenWrt
instead.

`192.168.1.10` below stands for this machine's LAN address (`hostname -I`).

1. **Turn it on**, so `doctor` checks the host:

    ```sh
    sudo morzer config set gateway=true
    ```

2. **Let the host forward** IPv4:

    ```sh
    echo net.ipv4.ip_forward=1 | sudo tee /etc/sysctl.d/90-dotdash-gateway.conf
    sudo sysctl --system
    ```

    Docker's `FORWARD` policy often drops LAN traffic. Accept it in
    `DOCKER-USER`:

    ```sh
    sudo iptables -I DOCKER-USER -o Meta -j ACCEPT
    sudo iptables -I DOCKER-USER -i Meta -j ACCEPT
    ```

    These rules don't survive a reboot. Add them to your firewall restore, or
    to a unit after `docker.service`.

3. **Answer the LAN's DNS**, if devices should ask this machine. Don't use
   `0.0.0.0:53`, which clashes with systemd-resolved:

    ```sh
    sudo morzer config set dns_listen=192.168.1.10:53
    ```

4. **Turn IPv6 off** before pointing devices at it: on the main router, or
   its router advertisements. Failing that, on each device. Then check:

    ```sh
    ip -6 route show default     # prints nothing once the main router stops advertising
    ```

5. **Point devices at it:** hand out `192.168.1.10` as gateway and DNS from
   the main router's DHCP, or set it on each device.

6. **Check from a device:** an IP checker shows the dotdash exit. An IPv6
   test (`curl -6 https://api6.ipify.org`) fails.

## Troubleshooting

- **The clock drifts:** `timedatectl timesync-status` shows `Packet count: 0`.
  The client asks [well-known time servers](#the-clock) directly. On release
  0.42 or earlier, or for another time server, add it to `direct_rules`
  yourself, with `sudo morzer config edit direct_rules`:

    ```text
    AND,((DOMAIN-SUFFIX,pool.ntp.org),(DST-PORT,123))
    AND,((DOMAIN-SUFFIX,ntp.ubuntu.com),(DST-PORT,123))
    ```

    Then run `sudo systemctl restart systemd-timesyncd`. `timesync-status` also
    names the server this machine asks. If the count stays at 0, your own network
    blocks port 123. Take the lines out once you update: they come before the
    client's own rules, which [let less out](#the-clock).

- **No internet, or no names, with dotdash-client gone or Docker down:** the
  kill switch's rules remain. Remove them (`nft` is in the nftables package):

    ```sh
    for p in 98 99 9001 9002; do sudo ip rule del pref $p; sudo ip -6 rule del pref $p; done
    while sudo ip rule del pref 9000; do :; done; while sudo ip -6 rule del pref 9000; do :; done
    sudo ip route flush table 9007; sudo ip -6 route flush table 9007
    sudo nft delete table inet dotdash
    # and with inbound_ports set
    for p in 8994 8995; do sudo ip rule del pref $p; done
    sudo ip route flush table 9005
    sudo nft delete table ip dotdash_inbound
    ```

- **The desktop shows limited connectivity under `tun`:** NetworkManager's
  connectivity check binds to the network interface, so the kill switch
  keeps it to the LAN. Traffic through dotdash is unaffected. To turn the
  check off:

    ```sh
    printf '[connectivity]\nenabled=false\n' | sudo tee /etc/NetworkManager/conf.d/90-dotdash.conf
    sudo systemctl reload NetworkManager
    ```

- **`doctor` fails on `rp_filter`:** a strict `rp_filter` on the interface
  (`1`, the greater of `net.ipv4.conf.all.rp_filter` and the interface's)
  drops forwarded connections. Set `src_valid_mark=1` to keep it strict, or
  `rp_filter=2`.
- **Forwarded replies stop while Xray restarts:** set the
  [rp_filter](#rp_filter) sysctls.
- **`doctor` names a missing gateway rule:** add the `DOCKER-USER` rules or
  `ip_forward` from step 2.
- **`ip -6 route show default` shows `proto ra`:** the LAN still gets IPv6
  from the main router.
