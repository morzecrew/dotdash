# Relay reference

The relay's parameters, site, profiles, secrets, lines and tasks.

## Parameters

Set one with `sudo morzer config set <name>=<value>`. A
[manager](../guides/manager-cdns.md) sets `cdn_hosts`, `http_origin_from`,
`http_origin_host` and `cdn_only` from its CDNs and the relay's settings.

| Name | Default | |
| --- | --- | --- |
| `name` | none, given at `init` | 1 to 24 letters, digits, dots, dashes or underscores, unique among each group's relays; heads the relay's line, makes its id with `nonce`, and shows in links (`r1 · reality`) |
| `cover` | `pages` | what the site serves past your files in `/srv/dotdash-relay` (readable by uid 65532): `pages`, the bundled page, or your [app](../guides/cover-site.md#an-app-instead-of-pages)'s URL, such as `http://cover-app:8080` on `dotdash-relay_edge` or `http://host.docker.internal:8080` |
| `tunnel_host` | `none` | one host a cover app may call at `http://caddy:8090`, sent on as HTTPS through the tunnel ([cover site](../guides/cover-site.md#an-app-installed-with-morzer)) |
| `tunnel_group` | empty | the groups `tunnel_host` goes through, by name, comma-separated, such as `b,a`: the fastest, else the first named group's first server; empty for the first line's group |
| `cert_issuer` | `acme` | `acme` (Let's Encrypt, over port 80), `acme-dns` (a [wildcard](../guides/certificates.md) over DNS-01, with the `acme_dns` secret) or `internal` (Caddy's own CA, for a machine the internet can't reach) |
| `entry_host` | `none` | the address devices reach the relay at, such as its IP; `none` is its domain |
| `cdn_hosts` | `none` | names of [local CDNs](../guides/cdn.md#in-front-of-a-relay) in front of the relay, comma-separated; a word that is no host name is undone. Under a manager, `config set` needs `--force` |
| `http_origin_port` | `8880` | with `http-origin`, the door's host TCP port, published at `listen`, for a [CDN that fetches in plain HTTP](../guides/cdn.md#a-cdn-that-fetches-in-plain-http) |
| `http_origin_from` | `none` | with `http-origin`, the IPs or CIDR ranges the door answers, comma-separated; `any` for all, `none` for no one; any other word is undone. Over IPv6 or behind your own proxy, only `any` works. Under a manager, `config set` needs `--force` |
| `http_origin_host` | `none` | with `http-origin`, the names devices reach that CDN at, comma-separated, each `<name>/<path>` where the CDN adds a path; `relay-entry` also prints the `xhttpSettings` to give the CDN |
| `cdn_only` | `false` | `true`: devices get only the relay's CDN links, so it stays the [CDNs' origin](../guides/cdn.md#the-cdns-origin-only); needs `cdn_hosts` |
| `server_link` | `xhttp-reality` | how the relay reaches servers: `xhttp-reality` (XHTTP with REALITY on the line's `xr=`, connections shared, about 100 ms sooner to first byte for about twice the CPU on both ends) or `reality` (REALITY with Vision, a connection per device's); a line without `xr=` keeps REALITY |
| `via_link` | `reality` | how the relay reaches those in `via`: `reality` (REALITY with Vision) or `xhttp` (XHTTP through each one's site, connections shared; each line needs `xhttp=<path>`) |
| `via_fingerprint` | `chrome` | with `via_link=xhttp`, the TLS hello shown: `chrome`, `firefox`, `safari`, `edge`, `ios`, `android`; `random`, a browser per connection; `none`, Xray's own Go TLS, like a server-side client |
| `probe_url` | `https://www.gstatic.com/generate_204` | what the relay fetches through each server every 30 seconds to pick the fastest; any 2xx counts |
| `gateway_interval` | `60` | seconds between fetches of every group's device list; a device added or deleted on a server reaches the relay within it |
| `tcp_congestion` | `bbr` | toward devices: `bbr`, or `cubic` for a kernel without `tcp_bbr`, where `bbr` fails the apply and morzer rolls it back |
| `network_mtu` | unset | for an [uplink below 1500](../operate/relay.md#an-uplink-below-1500), 1280 to 1500, such as `1450`, for `dotdash-relay_default` and `dotdash-relay_edge`; unset is 1500, `0` is refused. Restarts Xray and Caddy |
| `shaper_rate` | `0` | with `shaper`, the Mbit/s the relay sends out at most, everything it sends included; `0` fails the apply ([how to pick it](../operate/monitoring.md#cap-what-one-device-can-take)) |
| `log_level` | `error` | `debug`, `info`, `warning`, `error` or `none`; no access log. `info` and `debug` log destinations, so use them only to debug |
| `reality_max_time_diff` | `120000` | milliseconds a REALITY hello may be off this machine's clock; outside it, the device gets the site. `0` takes any. Keep the clock in sync |
| `ipv6` | `allow` | `block`: IPv6 destinations stop at the relay; names still go on |
| `https_port` | `443` | host port for REALITY; devices always dial 443, so change it only behind [your own web server](../guides/shared-machine.md) |
| `http_port` | `80` | host port for the ACME HTTP-01 check |
| `listen` | empty | host address for `https_port` and `http_port`: empty for all, `0.0.0.0` for IPv4 alone, `127.0.0.1` behind your own web server |
| `metrics_textfile` | `/var/lib/prometheus/node-exporter` | with `metrics`, the textfile directory, writable by 65532 ([Metrics](../operate/relay.md#metrics)) |
| `kcp_port` | `8447` | with `mkcp`, its UDP port |
| `kcp_header` | `dtls` | with `mkcp`, as the server's [`kcp_header`](../guides/transports/mkcp.md) |
| `kcp_open` | `none` | with `mkcp`, as the server's `kcp_open`: `quic` sends a QUIC-Initial-shaped packet first |
| `hysteria2_port` | `443` | with `hysteria2`, its UDP port |
| `hysteria2_cert` | `site` | with `hysteria2`: `site`, the site's certificate, or `own`, a self-signed one devices pin ([Hysteria2](#hysteria2)) |

### What changes the relay's line

After changing any of these, run `relay-entry` and replace the line on every
server. A manager does it on its next round.

- **Parameters:** `entry_host` (or the address after `--`), `kcp_port`,
  `kcp_header`, `kcp_open`, `hysteria2_port`, `hysteria2_cert`, `cdn_hosts`,
  `http_origin_host`, `cdn_only` and `name`.
- **The relay's domain**, and the `mkcp`, `hysteria2` and `http-origin`
  profiles.
- **A rotated secret:** `reality_key`, `reality_short_id`, `vless_seed`,
  `xhttp_path`, `cdn_xhttp_path`, `kcp_seed`, `nonce`, `hysteria2_key`, or
  `hysteria2_seed` under `hysteria2_cert=own`.

A new `name` or `nonce` also changes each server's `relay-config` line. Other
parameters change nothing on the servers.

## The site

The relay serves its own site under its domain (`--domain` at `init`, or
`installation.domains`), on 443 and 80. REALITY hands it every connection
without the relay's keys. It also serves:

- devices' subscriptions, fetched from their servers through the tunnel. An
  unknown token gets the site's own answer.
- XHTTP, on the secret path `xhttp_path`.
- with `cdn_hosts`, XHTTP for CDNs on their own path, `cdn_xhttp_path`
  ([CDN in front of a relay](../guides/cdn.md#in-front-of-a-relay)).

A cover app sees each visitor's address in `X-Forwarded-For`. Visitors over
Hysteria2's HTTP/3 show Xray's address instead. Where Docker relays the port
itself, as for IPv6 or behind your own web server, all show Docker's bridge
address.

## Profiles

Set them in `installation.profile`, comma-separated. Any combine.

| Profile | |
| --- | --- |
| `mkcp` | [mKCP](../guides/transports/mkcp.md) on UDP `kcp_port`, under the relay's `kcp_seed`; devices get a `r1 · kcp` link |
| `hysteria2` | [Hysteria2](../guides/transports/hysteria2.md) on UDP `hysteria2_port`; devices get a `r1 · hy2` link ([below](#hysteria2)) |
| `http-origin` | a plain-HTTP door for a [CDN that fetches in plain HTTP](../guides/cdn.md#a-cdn-that-fetches-in-plain-http) ([below](#http-origin)) |
| `metrics` | the relay's [metrics](../operate/relay.md#metrics) |
| `device-traffic` | bytes per device, by [pseudonym](../guides/relay-groups.md#pseudonyms), in the facts, for the [manager](../get-started/devices.md#leaked-links); servers see the relay as one client |
| `device-addresses` | addresses per device, counts only, in the facts ([Devices at several addresses](../operate/relay.md#devices-at-several-addresses)) |
| `shaper` | a [cap](../operate/monitoring.md#cap-what-one-device-can-take) at `shaper_rate` on everything the relay sends, shared flow by flow |
| `own-site` | deprecated, does nothing; keep it while you may [roll back to 0.28](../operate/relay.md#roll-back-to-028) |

After turning on `mkcp` or `hysteria2`, open the UDP port in the provider's
firewall. Then replace the relay's line on the servers. Under
`device-traffic` or `device-addresses`, `facts` and `relay-entry` start Xray
if it is down.

### Hysteria2

Each device's Hysteria2 password here derives from its id and the relay's
`hysteria2_key`. It opens nothing else.

Under `cert_issuer=acme-dns`, every relay under the parent holds the same
wildcard. A seized relay can then pass for this one on Hysteria2, and read
devices' passwords and destinations. `hysteria2_cert=own` prevents that with a
certificate devices pin
([Its own certificate](../guides/transports/hysteria2.md#its-own-certificate)):

```sh
sudo morzer config set hysteria2_cert=own
sudo morzer task run relay-entry --output
```

Replace the line on every server. The manager does it from the facts.

!!! warning
    Until devices fetch their next subscription, their Hysteria2 link through
    the relay fails. Hiddify pins nothing, so it loses that link for good.

### http-origin

Caddy also listens in plain HTTP on `http_origin_port`. The door answers only
`http_origin_from`, on the CDNs' path. Everyone else gets a 404.

- Devices get a `r1 · cdn` link through each name in `http_origin_host`:
  `cdn 1`, `cdn 2` and on.
- A name the CDN gives with a path takes it as `<name>/<path>`. Its settings
  go in the server's `cdn_extra`
  ([A CDN that fetches in plain HTTP](../guides/cdn.md#a-cdn-that-fetches-in-plain-http)).

## Secrets

`init` generates all but `servers`, `via` and `acme_dns`.

| Name | Generated | |
| --- | --- | --- |
| `servers` | no | one `server/1` line per group, from its `relay-config -- <relay>`; empty lets nobody in ([Server groups](../operate/relay.md#server-groups)) |
| `via` | no | one `relay/1` line per relay to go through instead; the fastest is used. Servers need `<this> via=<that>` in `relay_flags` ([Through another relay](../operate/relay.md#through-another-relay)) |
| `nonce` | yes | 16 hex characters that, with `name`, make the relay's id on each server |
| `vless_seed` | yes | the seed of the relay's VLESS Encryption keys |
| `reality_key` | yes | the relay's REALITY private key |
| `reality_short_id` | yes | the relay's REALITY short id |
| `kcp_seed` | yes | with `mkcp`, the key mKCP packets are encrypted under |
| `xhttp_path` | yes | the site's secret path to Xray's XHTTP inbound |
| `cdn_xhttp_path` | yes | the secret path CDNs fetch XHTTP by |
| `acme_dns` | no | with `cert_issuer=acme-dns`, the [acme-dns](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/) registration as JSON; a manager following acme-dns sets it ([Certificates](../guides/certificates.md#parents-from-the-manager)) |
| `hysteria2_key` | yes | with `hysteria2`, what devices' passwords here derive from; carried in the line |
| `hysteria2_seed` | yes | with `hysteria2_cert=own`, what the relay's own certificate derives from |

## Lines

The relay's line, from `relay-entry`, for each server's `relays`:

```text
relay/1 <name> <nonce> <host> <site> <public key> <short id> <encryption> [xhttp=<path>]
  [kcp=<port>,<header>,<seed>[,quic]] [hy2=<port>,<key>[,<pin>]] [cdn=<host>,...] [cdnpath=<path>]
  [origin=<host>[/<path>],...] [cdn-only]
```

A `servers` line, from a server's `relay-config`:

```text
server/1 <name> <host>[,<host>...] <port> <public key> <short id> <encryption> <relay id> [xr=<port>,<path>] [address=<ip>[,<ip>...]]
```

| Field | |
| --- | --- |
| `name` | the group's name |
| `host` | the group's servers |
| `port` | their REALITY port |
| `relay id` | the relay's id on the group, a credential |
| `xr=` | under their `xhttp-reality` profile |
| `address=` | optional: one IP per host, in order, dialled instead of the names |

## Tasks

| Task | |
| --- | --- |
| `relay-entry --output -- <address>` | the relay's `relay/1` line, and its `canary/1` line; at `entry_host` or the domain without an address |
| `servers --output` | each group's state, servers, devices and list age ([Health per group](../guides/relay-groups.md#health-per-group)) |
| `entry-check --output` | each entry checked end to end, and the `http-origin` door's log ([Check each entry](../operate/relay.md#check-each-entry)) |
| `facts --output` | the line as JSON for the [authority](../operate/server.md#managed-from-elsewhere), with `name`, `nonce`, `groups` (each with `picked`), `cert_days` (days left on the site's certificate), `cdn_path`, `load` (the host's CPU and memory counters) and, under `http-origin`, `door` (its port, and `"any"`, a list of addresses, or empty) |
