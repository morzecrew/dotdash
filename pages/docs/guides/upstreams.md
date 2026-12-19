# Upstreams

Every connection leaves through the lines of the `upstreams` secret: proxies,
WireGuard exits and OpenVPN exits, one per line, in order.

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
| `wireguard://…` | a WireGuard exit ([below](#wireguard)) |
| `openvpn://…` | an OpenVPN exit ([below](#openvpn)) |
| `direct` | this server's own address ([below](#no-upstream-this-servers-own-address)) |

| Tag | |
| --- | --- |
| `name=` | lowercase letters, digits and dashes. `doctor`, the gate's log and [`upstream_pin`](#order-and-modes) use it |
| `group=ipv6` | a line for IPv6 destinations ([below](#ipv6)) |
| `warm=<n>` | keeps a proxy's connections ready ([below](#warm-connections)) |

- Tags go before the URL and end in `|`. Tags after the URL also work.
- A password may contain `:` and `@`, unencoded. An IPv6 host goes in
  brackets.
- Blank lines and `#` lines are skipped.
- Proxies with residential exits suit this best.

With every line down, devices get nothing, never the server's own address
([what leaks where](../operate/leaks.md)).

## No upstream: this server's own address

A server on the network traffic should leave from, such as a home line, needs
no proxy. The line `direct` makes its own address a way out:

```text
name=home | direct
```

- Alone, it gives every device this server's address as its exit.
- Beside proxies, it is probed and ordered like any line. First, it has a
  proxy as backup. Last, it is a fallback when every proxy is down, which
  [what leaks where](../operate/leaks.md) otherwise rules out.
- It takes `name=` and `group=ipv6` (the server's own IPv6), not `warm=`.
- It carries UDP, so `upstream_udp` works with it.
- `resolve=gateway` still resolves over `dns_resolver`. `resolve=upstream` is
  refused with a `direct` line.
- The manager never looks the exit up on CleanIP or ipapi.is
  ([why](../operate/server.md#cleanip)).

## Order and modes

The gate fetches `upstream_probe_url` through every line every 10 seconds,
over plain HTTP. Every line sees that URL's host name.

- A line slower than 1.5 seconds counts as down. One failed probe is enough.
- New connections leave a silent line after about 8 seconds on average, 12 at
  most. Open connections on it break, and apps reconnect.
- With no line answering, connections still take the first line.

`upstream_mode` sets how the answering lines share the traffic:

| `upstream_mode` | |
| --- | --- |
| `failover` (default) | the first line while it answers, then the fastest of the rest, then the first again once it answers |
| `fastest` | whichever line answers fastest |
| `balance` | every line that answers, each connection to any of them |

`sudo morzer config set upstream_pin=isp-b` puts that line first, the others
behind it as the mode orders them. `none`, the default, keeps the file's
order.

The exit changes with the line. Lines in one country keep geolocated sites
consistent. Under `balance`, a site may see several exits in one session and
ask for a captcha or a new login.

## IPv6

`ipv6` sets where IPv6 destinations go:

| `ipv6` | |
| --- | --- |
| `allow` (default) | through the lines like any other. Right when every line has IPv6 |
| `separate` | through the lines marked `group=ipv6` alone, with `upstream_mode` applying to them |
| `block` | nowhere. Names resolve to IPv4 only, so dual-stack sites still work |

A proxy carries IPv6 when its host has it. A WireGuard exit does when its
`address` holds an IPv6 address and the exit routes IPv6. An OpenVPN exit does
when its server pushes IPv6. For IPv4-only proxies beside a provider's IPv6
one:

```text
name=isp-a              | socks5://alice:secret@203.0.113.7:1080
name=isp-a6 group=ipv6  | socks5://alice:secret@[2001:db8::7]:1080
```

```sh
sudo morzer config set ipv6=separate
sudo morzer task run exit-check --output
```

- Destinations with an IPv6 address, dual-stack ones included, use the IPv6
  lines. Neither group falls back to the other.
- A dual-stack WireGuard exit can serve both, as `group=upstream,ipv6`.
- `separate` needs `resolve=gateway`, the default.
- A second name in `upstream_pin`, comma-separated, pins the IPv6 group.

## WireGuard

The `wireguard-line` task turns a wg-quick file into its line:

```sh
sudo morzer task run wireguard-line --output --input conf=./wg0.conf
```

```text
wireguard://oIpc…%3D@vpn.example:51820?publickey=n9B5…%3D&address=10.34.0.3%2F32&allowedips=0.0.0.0%2F0%2C::%2F0&keepalive=25
```

- Add it to `upstreams`. It holds the private key, so treat it as the file.
- Use one `[Peer]` per line. Split a file with several first.
- `DNS`, `PostUp` and the like are dropped.
- An app's `wireguard://<key>@host:port?publickey=…&address=…` link works too,
  with `mtu`, `presharedkey`, `keepalive` and `allowedips` (default
  `0.0.0.0/0, ::/0`).

## OpenVPN

Up to 8 OpenVPN exits, one per line, in a container the `openvpn` profile
adds.

1. Put the keys inline in the client config (`<ca>`, `<cert>`, `<key>`,
   `<tls-crypt>`), and a provider's login too:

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

3. Add the line, then turn the profile on. Until then the line leads nowhere.

    ```sh
    sudo morzer secret edit upstreams                       # add the line, with "name=vpn | " before it if you like
    sudo morzer config set installation.profile=openvpn    # with others, all of them: xdns,openvpn
    sudo morzer task run exit-check --output
    ```

- The line holds the keys. Treat it as the config.
- Nothing leaves around a tunnel, even while it connects. A line's traffic
  goes nowhere while its tunnel is down. Every `apply` and `doctor` checks
  this.
- The container runs as root with `NET_ADMIN`, `/dev/net/tun` and
  `DAC_READ_SEARCH`, the only one here that does.
- The server needs Linux 5.7 or newer.
- A config can't run scripts. OpenVPN logs to `docker logs` alone.
- An edit of `upstreams` restarts every tunnel. A tunnel that exits restarts
  within a minute, and the others carry on.
- To drop OpenVPN, turn the profile off first, then remove the lines.

!!! warning "Exits must be outside the restricted network"
    WireGuard and OpenVPN are easy to detect and block. An exit inside the
    restricted network gets blocked.

## Warm connections

A proxy line tagged `warm=<n>` goes through the `warm` profile's container,
which keeps `n` connections to the proxy open and logged in. New connections
skip the proxy's handshake, four round trips for SOCKS5 with a login. In the
lab, a first byte came after 51 ms instead of 203 ms.

Turn the profile on, then tag the line. A tagged line leads nowhere until the
container runs.

```sh
sudo morzer config set installation.profile=warm    # with others, all of them: xdns,warm
sudo morzer secret edit upstreams                   # add warm=4 to the line's tags
```

```text
name=isp-a warm=4 | socks5://alice:secret@203.0.113.7:1080
```

- `n` is 1 to 16. A burst past `n` still saves three round trips of four.
- A provider's limit on open connections counts the ready ones.
- Ready connections are replaced after 90 seconds, or when the proxy closes
  them.
- With [`upstream_udp=true`](#udp), a SOCKS5 line's UDP goes through the
  container too.
- WireGuard and OpenVPN lines take no `warm=`.
- To drop it, remove the tags first, then turn the profile off.
- A server installed from the [manager](../get-started/manager.md) gets the
  `warm` profile with its first `warm=` line, and `openvpn` with its first
  `openvpn://` line.

## UDP

`upstream_udp=true` carries devices' UDP, such as calls and QUIC, through the
lines. Off, the default, UDP is dropped and apps fall back to TCP.

- Every line must carry UDP: WireGuard, OpenVPN, `direct`, or SOCKS5 with UDP
  ASSOCIATE.
- An HTTP or HTTPS proxy line makes every apply, update and `doctor` refuse
  it.
- Whether a SOCKS5 proxy relays UDP shows only by trying. A
  [canary](../get-started/canary.md) reports `udp` per transport in its `facts`.

## What never goes out

- BitTorrent: the handshake Xray recognises, and announces to public trackers.
  Encrypted peer connections still pass, and with `upstream_udp=true` so does
  the DHT.
- Mail on port 25. Mail apps send on 465 or 587, which pass.

## Checking the lines

`exit-check` shows the exit in use. `doctor` passes while any line carries.

Each line's state is in the server's `facts` under `upstreams`, updated each
minute. A dead backup shows there before the first line fails. The
[manager](../operate/monitoring.md#exits) shows them.

| Tag | Line |
| --- | --- |
| `upstream-0` | the first line, after any pin |
| `upstream-b1` and on | the rest, in order |
| `ipv6-0` and on | the IPv6 lines, under `ipv6=separate` |

Each says whether the line answered its last probe, and in how many
milliseconds. That is one round trip through the line plus the upstream's
connect to the site. Beside them, `upstream_mode` names the mode.

## Troubleshooting

- Nothing gets out: run `doctor`. It asks the first lines directly and names
  each failure by the line's `name=`.
- `doctor` finds every line answering directly: the gate is at fault.
- A `direct` line fails: `doctor` fetches `probe_url` from this machine to
  check.
- `exit-check` reports `MISMATCH` under `ipv6=separate` with two providers:
  this is expected.
- The exit-IP check fails when a backup carries: match every line's address in
  `probe_expect`, such as
  `'probe_expect=^(203\.0\.113\.7|198\.51\.100\.9)\s*$'` ([pin the exit
  IP](../operate/server.md#pin-the-exit-ip)).
- Every connection through a `warm=` line fails: the proxy rejects bytes sent
  before its CONNECT reply. Remove the tag.
- An OpenVPN provider moved its server: run `sudo morzer restart vpn`.
- The OpenVPN container refuses to start: it has no line. Turn the profile off
  before removing the last line.
