# Upstreams

Every connection leaves through the ways out listed in the `upstreams`
secret: proxies, WireGuard exits and OpenVPN exits, one per line, in order.
A change of provider, a backup or a second exit is one edit of that secret.

## Lines

```sh
sudo morzer secret edit upstreams
```

```text
# [name=<name>] [group=<group>] [warm=<n>] | <url>
name=isp-a | socks5://alice:secret@203.0.113.7:1080
name=isp-b | https://bob:secret@proxy.example.net:443
name=home  | wireguard://<private key>@198.51.100.4:51820?publickey=<base64>&address=10.34.0.3/32
name=vpn   | openvpn://H4sIAAAAAAACA…
socks5://carol:secret@203.0.113.8:1080
```

| A line | Way out |
| --- | --- |
| `socks5://[user:pass@]host:port` | a SOCKS5 proxy |
| `socks5+tls://[user:pass@]host:port` | a SOCKS5 proxy over TLS |
| `http://[user:pass@]host:port` | an HTTP proxy |
| `https://[user:pass@]host:port` | an HTTP proxy over TLS |
| `wireguard://…` | a WireGuard exit, from its wg-quick file ([below](#wireguard)) |
| `openvpn://…` | an OpenVPN exit, from its client config ([below](#openvpn)) |
| `direct` | this server's own address ([below](#no-upstream-this-servers-own-address)) |

- A proxy's password may contain `:` and `@`, and is not percent-encoded.
  An IPv6 host goes in brackets.
- Tags go before the URL, ending in `|`. Tags after the URL also work.
- `name=` is optional: lowercase letters, digits and dashes. `doctor` and
  the gate's log name each line by it, and
  [`upstream_pin`](#order-and-modes) takes it.
- `group=ipv6` marks a line for IPv6 destinations ([below](#ipv6)).
- `warm=<n>` keeps a proxy's connections ready ahead of use
  ([below](#warm-connections)).
- Blank lines and `#` lines are skipped.

Proxies with residential exits suit this best. With every line down, devices
get nothing, never the server's own address ([what leaks where](leaks.md)).

## No upstream: this server's own address

A server that is itself on the network traffic should leave from, such as a
home line with a residential address, needs no proxy. The line `direct`
makes its own address a way out:

```text
name=home | direct
```

- **Alone,** every connection leaves from this server's address, and
  devices see it as their exit.
- **Beside proxies,** it is a line like any other, probed with them and
  ordered by `upstream_mode` and `upstream_pin`: first with a proxy as its
  backup, or last as a fallback. As a fallback, traffic leaves from this
  server's address when every proxy is down, which
  [what leaks where](leaks.md) otherwise rules out.
- It takes `name=` and `group=ipv6` (the server's own IPv6, under
  `ipv6=separate`), not `warm=`. It carries UDP, so `upstream_udp` works
  with it.
- `resolve=gateway` keeps resolving names over `dns_resolver`, now from this
  address. `resolve=upstream` is refused with a `direct` line: this machine
  would resolve devices' names, its own containers' among them, which
  devices could then reach.

## Order and modes

The gate probes every line every 10 seconds, fetching `upstream_probe_url`
over plain HTTP on a new connection each time, so every line sees that URL's
host name. A line's delay is one round trip through it plus the upstream's
connect to the site.

- A line that takes more than 1.5 seconds to answer counts as down.
- One failed probe is enough. A line that goes silent takes new connections
  for about 8 seconds on average, 12 at most, before they move to another.
  Connections open on it break, and apps reconnect.
- When no line answers, connections still take the first one rather than
  none. A wrong verdict, or a single line that is only slow, never stops the
  traffic.

`upstream_mode` decides how the lines that answer share the traffic:

| `upstream_mode` | |
| --- | --- |
| `failover` (default) | the first line while it answers, so the exit stays put; when it doesn't, the fastest of the rest, and back to the first once it answers again |
| `fastest` | whichever line answers fastest |
| `balance` | every line that answers, each connection to any of them |

`sudo morzer config set upstream_pin=isp-b` puts that line first whatever
its place, the others behind it as the mode has them. `none` (the default)
keeps the file's order.

**The exit changes** with the line. Lines in one country keep geolocated
sites behaving the same. Under `balance`, one site may see several exits in
a session, which some sites answer with a captcha or a new login.

## IPv6

`ipv6` decides where IPv6 destinations go:

| `ipv6` | |
| --- | --- |
| `allow` (default) | through the lines like any other: right when every line has IPv6 |
| `separate` | through the lines marked `group=ipv6`, with `upstream_mode` applying to them alone, and never through the others |
| `block` | nowhere: names resolve to IPv4 only, so dual-stack sites still work over IPv4 |

A proxy carries IPv6 when its own host has it, a WireGuard exit when its
`address` holds an IPv6 address and its exit routes IPv6, and an OpenVPN
exit when its server pushes IPv6. For IPv4-only proxies beside a provider's
separate IPv6 one:

```text
name=isp-a              | socks5://alice:secret@203.0.113.7:1080
name=isp-a6 group=ipv6  | socks5://alice:secret@[2001:db8::7]:1080
```

```sh
sudo morzer config set ipv6=separate
sudo morzer task run exit-check --output
```

Destinations with an IPv6 address, dual-stack ones included, leave through
the IPv6 lines, the rest through the others, and neither falls back to the
other. A dual-stack WireGuard exit can serve both: `group=upstream,ipv6`.
`separate` needs `resolve=gateway` (the default). A second name in
`upstream_pin`, comma-separated, pins the IPv6 group. Two providers show as
`MISMATCH` in `exit-check`, as expected.

## WireGuard

The `wireguard-line` task turns a wg-quick file, as a router or a provider
exports it, into its line:

```sh
sudo morzer task run wireguard-line --output --input conf=./wg0.conf
```

```text
wireguard://oIpc…%3D@vpn.example:51820?publickey=n9B5…%3D&address=10.34.0.3%2F32&allowedips=0.0.0.0%2F0%2C::%2F0&keepalive=25
```

- Add it to `upstreams`, with a `name=` if you like. The line holds the
  private key: treat it as the file.
- One `[Peer]` per line: split a file with several first.
- `DNS`, `PostUp` and the like are left out: this server resolves names
  itself and runs no scripts.
- A link an app shares works too: `wireguard://<key>@host:port?publickey=…&address=…`,
  with `mtu`, `presharedkey`, `keepalive` and `allowedips` (all of
  `0.0.0.0/0, ::/0` unless given).
- It runs in the gate, on Xray's own WireGuard, with no extra privilege.

## OpenVPN

Up to 8 OpenVPN exits, one per line, each tunnel on its own device, in a
container the `openvpn` profile adds.

1. Put the exit's keys inline in its client config (`<ca>`, `<cert>`,
   `<key>`, `<tls-crypt>`), and a provider's login too:

    ```text
    <auth-user-pass>
    user
    password
    </auth-user-pass>
    ```

2. Turn the config into its line:

    ```sh
    sudo morzer task run openvpn-line --output --input conf=./client.ovpn
    ```

    ```text
    openvpn://H4sIAAAAAAACA0vOyUzNK-HlSkktUygpzePl…
    ```

3. Add the line, then turn the profile on. Until then the line leads
   nowhere and the other lines carry the traffic:

    ```sh
    sudo morzer secret edit upstreams                       # add the line, with "name=vpn | " before it if you like
    sudo morzer config set installation.profile=openvpn    # with others, all of them: xdns,openvpn
    sudo morzer task run exit-check --output
    ```

- The line holds the keys: treat it as the config.
- **Nothing leaves around a tunnel.** Before OpenVPN starts, the
  container's default route is replaced by routes to the servers in the
  configs. No tunnel takes a default route: each line's traffic leaves
  through its own tunnel alone, and goes nowhere while that tunnel is down.
  Every `apply` and `doctor` checks that the container has no default route
  around the tunnels.
- It runs as root with `NET_ADMIN` and `/dev/net/tun`, the one container
  here that does, and reads the gate's `upstreams` secret with
  `DAC_READ_SEARCH`. The server's kernel must be Linux 5.7 or newer.
- An edit of `upstreams` restarts it, and every tunnel with it. An OpenVPN
  that exits starts again within a minute; nothing leaves through it
  meanwhile, and the other tunnels carry on.
- A config can't run scripts, or send OpenVPN's log anywhere but
  `docker logs`. The servers' addresses are looked up when the container
  starts: after a provider moves its server, `sudo morzer restart vpn`.
- To drop them, turn the profile off, then remove the lines. The other way
  round, the container restarts with no line to run, and refuses.

!!! warning "Exits must be outside the restricted network"
    WireGuard and OpenVPN are easy to detect and block. An exit inside the
    restricted network would be blocked, and would send the traffic back
    where it came from.

## Warm connections

Every new connection pays a proxy's handshake before a site's first byte
leaves: four round trips to a SOCKS5 proxy that takes a login, two to an
HTTP proxy. A proxy line tagged `warm=<n>` goes through the `warm` profile's
container, which keeps `n` connections to the proxy open and logged in, and
a new connection's CONNECT leaves with its first bytes on one of them. From
a server 34 ms from its proxy, a fetch's first byte came after 203 ms
without, and after 51 ms with a connection ready.

Turn the profile on, then tag the line. A tagged line leads nowhere until
the container runs:

```sh
sudo morzer config set installation.profile=warm    # with others, all of them: xdns,warm
sudo morzer secret edit upstreams                   # add warm=4 to the line's tags
```

```text
name=isp-a warm=4 | socks5://alice:secret@203.0.113.7:1080
```

- `n` is 1 to 16. Each new connection takes a ready one, and another opens
  in its place. A burst past `n` sends its greeting, login and CONNECT in
  one go: one round trip instead of four.
- A provider that limits how many connections you hold at once counts the
  ready ones too.
- A ready connection is replaced after 90 seconds, or as soon as the proxy
  closes it. A connection that finds one dead goes again on a new one.
- The proxy must take a connection's first bytes sent right after its
  CONNECT, before it replies. Most do. Through one that doesn't, every
  connection fails: remove the tag, and the line's connections go straight
  from the gate again.
- With [`upstream_udp=true`](#udp), a SOCKS5 line's UDP goes through the
  container too, with UDP associations kept ready once a device first sends
  UDP.
- The container holds the tagged lines' logins, as the gate does, and an
  edit of `upstreams` restarts it. It is on the gate's network alone, never
  beside Xray, which every `apply` and `doctor` checks.
- WireGuard and OpenVPN lines take no `warm=`: they have no handshake per
  connection.
- To drop it, remove the tags, then turn the profile off.

## UDP

`upstream_udp=true` carries devices' UDP, such as calls and QUIC, through
the lines. Off, the default, UDP is dropped here and apps fall back to TCP.

Every line must carry UDP then: a WireGuard, OpenVPN or `direct` line, or a
SOCKS5 proxy with UDP ASSOCIATE. Every apply, update and `doctor` refuses
`upstream_udp=true` with an HTTP or HTTPS proxy line. Whether a SOCKS5
proxy relays UDP shows only by trying it: a [canary](../canary/index.md)
reports `udp` per transport in its `facts`.

## What never goes out

Upstream providers forbid peer-to-peer traffic and mail, so the server
drops both before any line sees them:

- **BitTorrent:** the handshake Xray recognises, and announces to public
  trackers, by the trackers' names, which would put a line's address in a
  public swarm. A torrent app's encrypted peer connections still pass, but
  with the trackers gone it finds few peers, unless `upstream_udp=true` lets
  its DHT through.
- **Mail on port 25.** Mail apps send on 465 or 587, which pass.

## Checking the lines

- `doctor` passes while any line carries. When nothing gets out, it asks
  the first lines directly and names each by its `name=`: one that doesn't
  answer, one that refused the credentials in its line, a WireGuard peer
  that didn't carry it, an OpenVPN tunnel that is down, a `warm=` line whose
  container isn't running. For a `direct` line it fetches `probe_url` from
  this machine. A line that answers when asked directly points at the gate
  instead.
- `exit-check` shows the exit in use. If you
  [pin the exit IP](operations.md#pin-the-exit-ip), match every line's
  address so it stays quiet when another line carries, such as
  `'probe_expect=^(203\.0\.113\.7|198\.51\.100\.9)\s*$'`.
- **Each line's state** is in the server's `facts` under `upstreams`, by its
  tag: `upstream-0` the first line after any pin, `upstream-b1` and on the
  rest in order, `ipv6-0` and on under `ipv6=separate`. Each says whether
  the line answered its last probe and how many milliseconds it took, as of
  the last minute, so a dead backup shows before the first line fails.
  Beside them, `upstream_mode` names the mode. The
  [manager](../manager/monitoring.md#exits) shows them on the server's page.
