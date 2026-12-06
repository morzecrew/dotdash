# Relay reference

The relay's parameters, site, profiles, secrets and tasks.

## Parameters

Set one with `sudo morzer config set <name>=<value>`.

| Name | Default | |
| --- | --- | --- |
| `cover` | `pages` | what the site serves past your own files in `/srv/dotdash-relay`: `pages`, the bundled page, or your [app](../server/cover-site.md#an-app-instead-of-pages)'s URL, such as `http://cover-app:8080` on the network `dotdash-relay_edge` or `http://host.docker.internal:8080` |
| `tunnel_host` | `none` | one host a cover app may call through the tunnel at `http://caddy:8090`, with no TLS: Caddy sends it on as HTTPS inside the link to `tunnel_group`'s servers, or through the relays in `via`, so this machine shows one TLS client, Xray's ([cover site](../server/cover-site.md#an-app-installed-with-morzer)) |
| `tunnel_group` | empty | the server groups, by their names in `servers` and comma-separated, such as `b,a`, whose servers `tunnel_host` is reached through: whichever answers the relay's probe fastest, or the first named's first server when none does; empty for the first line's |
| `cert_issuer` | `acme` | where the site's certificate comes from: `acme` (Let's Encrypt, over port 80), `acme-dns` (a [wildcard](../server/certificates.md) over a DNS-01 check handed to acme-dns, the `acme_dns` secret) or `internal` (Caddy's own CA, for a machine the internet can't reach) |
| `entry_host` | `none` | the address devices reach the relay at, such as its IP, for `relay-entry` with no address and for `facts`; `none` is the relay's domain |
| `cdn_hosts` | `none` | the names devices use for [local CDNs](../server/cdn.md#in-front-of-a-relay) in front of the relay, comma-separated; `relay-entry` adds them to the relay's line. Caddy refuses to start on a word that is no host name, so `config apply` undoes it. A [manager](../manager/cdns.md) running a relay of 0.28 or later sets it to the relay's HTTPS CDNs' hosts: `config set` then needs `--force` |
| `http_origin_port` | `8880` | with the `http-origin` profile, the host TCP port of its door, published at `listen`: where a [CDN that fetches in plain HTTP](../server/cdn.md#a-cdn-that-fetches-in-plain-http) fetches the relay |
| `http_origin_from` | `none` | with `http-origin`, the addresses the door answers, comma-separated IPs or CIDR ranges: the CDN's gateways; `any` answers every address, `none` no one. Caddy refuses to start on any other word, so `config apply` undoes it. A [manager](../manager/cdns.md) running a relay of 0.28 or later sets it from its door CDNs' edge addresses, where one has them: `config set` then needs `--force`. The door sees the address that connects to it: over IPv6, which Docker forwards from an address of its own, or behind a proxy of yours in front of the port, only `any` works |
| `http_origin_host` | `none` | with `http-origin`, the names devices reach that CDN at, comma-separated, each `<name>/<path>` where the CDN gives a path of its own; `relay-entry` adds it to the relay's line as `origin=`, and prints the `xhttpSettings` to give the CDN. A [manager](../manager/cdns.md) running a relay of 0.29 or later sets it from its door CDNs' hosts |
| `cdn_only` | `false` | `true`: devices get the relay's CDN links alone, none to its own address, so it stays the [CDNs' origin](../server/cdn.md#the-cdns-origin-only); `relay-entry` ends the line with `cdn-only`, and refuses it without `cdn_hosts`. A manager running a relay of 0.29 or later sets it as the relay's settings there say |
| `name` | none, given at `init` | the relay's name, 1 to 24 letters, digits, dots, dashes or underscores, unique among each group's relays: it heads the relay's line, each server derives the relay's id from it and the `nonce`, and devices' links through the relay carry it, `r1 · reality`. Every device's app shows it, so pick one that says nothing about where the relay is hosted |
| `metrics_textfile` | `/var/lib/prometheus/node-exporter` | with the `metrics` profile, the node exporter's textfile directory, writable by 65532 ([Metrics](operations.md#metrics)) |
| `server_link` | `xhttp-reality` | how the relay reaches each group's servers: `reality`, a REALITY connection with Vision for each device's; `xhttp-reality`, XHTTP with REALITY on the port and path of the group's line's `xr=`, connections reused across devices, about 100 ms sooner to a page's first byte for about twice the CPU here and on the server; a line without `xr=` (servers without the [`xhttp-reality`](../server/xhttp-reality.md) profile) keeps REALITY |
| `via_link` | `reality` | how the relay reaches those in `via`: `reality`, REALITY with Vision, a connection for each device's; `xhttp`, XHTTP through each one's own site under its certificate, connections reused across devices, for which each line has to carry `xhttp=<path>`, as `relay-entry` prints it |
| `via_fingerprint` | `chrome` | the TLS client hello the `xhttp` `via` leg shows the relay it goes through (`via_link=xhttp` only; the `reality` leg and the way to the servers are unaffected): `chrome`, `firefox`, `safari`, `edge`, `ios`, `android` mimic that browser; `none` uses Xray's own Go TLS stack, which looks like a server-side HTTP client rather than a browser; `random` picks a browser per connection |
| `probe_url` | `https://www.gstatic.com/generate_204` | what the relay fetches through each server every 30 seconds, to pick a group's fastest; any 2xx counts |
| `tcp_congestion` | `bbr` | TCP congestion control toward devices, in Xray's own namespace: `bbr` keeps its pace through a lossy last mile; `cubic` for a kernel without `tcp_bbr`. Xray also probes each connection's path MTU and holds at most 128 KiB unsent per connection, and gives its link to a server up after 15 s of unacknowledged data |
| `network_mtu` | unset | for an [uplink below 1500](operations.md#an-uplink-below-1500), its MTU, 1280 to 1500, such as `1450`: `dotdash-relay_default`, Xray's, and `dotdash-relay_edge`, Caddy's, take it, so devices' TCP fits it; unset leaves Docker's default, 1500 (`0` is refused). A change re-creates Xray and Caddy, seconds down |
| `log_level` | `error` | Xray's error-log verbosity, as on the server: `debug`, `info`, `warning`, `error` or `none`; the access log is always off. `info` and `debug` name destinations and sniffed domains, so keep them for debugging |
| `reality_max_time_diff` | `120000` | Milliseconds a REALITY hello may be off this machine's clock (Xray's `maxTimeDiff`): one outside it gets the site, as a stranger does. `120000` refuses a recorded hello replayed more than two minutes later, and turns away a device whose clock is off by more; `0` takes any. Keep the clock in sync, as `bootstrap.sh` does |
| `ipv6` | `allow` | `block`: IPv6 destinations end at the relay and never reach a server; names go on |
| `https_port` | `443` | host port for REALITY; devices always dial 443, so another is for [your own web server](../server/shared-machine.md) passing the relay's name through |
| `http_port` | `80` | host port for the site's plain HTTP, the ACME HTTP-01 check |
| `listen` | empty | host address for `https_port` and `http_port`: empty for every address, IPv4 and IPv6; `0.0.0.0` for IPv4 alone; `127.0.0.1` beside your own web server |
| `kcp_port` | `8447` | with `mkcp`, the UDP port devices reach the relay's mKCP on |
| `kcp_header` | `dtls` | with `mkcp`, what its packets start with, as the server's [`kcp_header`](../server/mkcp.md) |
| `kcp_open` | `none` | with `mkcp`, an opener in front of the flow, as the server's `kcp_open`: `quic` sends a packet shaped like a QUIC Initial first. `relay-entry` adds it to the relay's line, so devices' links through the relay match |
| `hysteria2_port` | `443` | with `hysteria2`, the UDP port devices reach the relay's Hysteria2 on |
| `hysteria2_cert` | `site` | with `hysteria2`, its certificate: `site`, the site's; `own`, a self-signed one for its domain alone, derived from its `hysteria2_seed`, whose pin `relay-entry` adds to the line's `hy2=`, which devices' links pin, so no other relay's key passes for this one ([below](#profiles)) |

### What changes the relay's line

The servers know the relay by its line in `relays`. After changing any of
these, print it again with `relay-entry` and replace it on every server
(under the [manager](../manager/index.md), its next round does that from the
relay's facts): `entry_host` (or the address after `--`), the relay's
domain, the `mkcp`, `hysteria2` and `http-origin` profiles, `kcp_port`, `kcp_header`, `kcp_open`,
`hysteria2_port`, `hysteria2_cert`, `cdn_hosts`, `http_origin_host`, `cdn_only`, `name`, and a
rotated `reality_key`, `reality_short_id`, `vless_seed`, `xhttp_path`,
`cdn_xhttp_path`, `kcp_seed`, `nonce`, `hysteria2_key` or, under
`hysteria2_cert=own`, `hysteria2_seed`. A new `name` or `nonce` is a new
id on every server, so each server's `relay-config` line changes too. The
rest change nothing on the servers: `http_origin_port` (the CDN needs it,
the servers don't), `http_origin_from`, `cover`, `tunnel_host`,
`tunnel_group`, `cert_issuer`, `https_port`, `http_port`, `listen`,
`server_link`, `via` and the rest.

## The site

Every relay serves a site of its own under its domain (`--domain` at `init`,
or `installation.domains`), which it requires, and REALITY hands it every
connection without the relay's keys. It publishes port 80 too, for the
certificate. The site also serves devices their subscriptions, fetched from
each device's own servers through the relay's tunnel by the token's first
12 hex characters, and XHTTP on the secret path
`xhttp_path`, which `init` generates. With `cdn_hosts` set, `relay-entry`
ends the relay's line with `cdn=<name>,...` and `cdnpath=<path>`, and the
server gives each device a `r1 · cdn` link through each, by a secret path
of the CDNs' own (`cdn_xhttp_path`, generated too) that a CDN reading the
requests never learns the other from
([CDN in front of a relay](../server/cdn.md#in-front-of-a-relay)). See
[Set up a relay](install.md#1-point-a-domain-at-it).

REALITY hands the site each connection with the visitor's address (a PROXY
header), so a cover app sees each visitor's own address in
`X-Forwarded-For`, not Xray's, and its per-address limits work. Visitors
over the Hysteria2 port's HTTP/3 still show Xray's, and where Docker relays
the port itself, as for IPv6 without its NAT or behind a web server of your
own on this machine, every visitor shows as Docker's bridge address. A
subscription token the servers don't have gets the site's own answer, as any
other path does.

## Profiles

`installation.profile=own-site`: deprecated: accepted, does nothing, to be
removed. Every relay has had its own site since 0.29, and a relay of 0.28
that ran under `own-site` keeps the name in its profile through the update.
Keep it there while you may still [roll back](operations.md#roll-back-to-028)
to 0.28, which needs it; drop it after that.

`installation.profile=hysteria2`: the relay serves
[Hysteria2](../server/hysteria2.md) on UDP `hysteria2_port` too, under its own
site's certificate, and carries it on to the servers like REALITY. Each
device's login is a password derived from its id under the relay's own
`hysteria2_key`, so a login read here opens Hysteria2 on this relay alone,
and no VLESS link. `relay-entry` then ends the relay's line with
`hy2=<port>,<key>`, from which the server gives each device a `r1 · hy2`
link with its password here. The servers need 0.22 or later: an earlier one
refuses the field, and the change with it; a line of an earlier relay,
`hy2=<port>`, gives devices their id as the password, as that relay takes it.
Open the UDP port in the provider's firewall, and replace the relay's line
on the server after turning it on.

Under `cert_issuer=acme-dns` that certificate is a wildcard over the parent,
which every relay under it holds: whoever seizes one can pass for this one
on Hysteria2, from a place in the path, and read devices' passwords here and
their destinations. `hysteria2_cert=own` serves a certificate of the relay's
own instead, self-signed, for its domain alone and derived from its
`hysteria2_seed`, which devices pin
([Its own certificate](../server/hysteria2.md#its-own-certificate)):

```sh
sudo morzer config set hysteria2_cert=own
sudo morzer task run relay-entry --output
```

`relay-entry` then ends the line with `hy2=<port>,<key>,<pin>`, the pin the
certificate's SHA-256, which every server needs, as for any change of the
line (the manager does it from the facts). Devices pin it from their next
subscription; until then their Hysteria2 link through the relay fails, and
Hiddify, which pins nothing there, loses it for good.

`installation.profile=http-origin`: the relay's Caddy also listens
in plain HTTP on `http_origin_port`, a door for a
[CDN that fetches in plain HTTP](../server/cdn.md#a-cdn-that-fetches-in-plain-http).
It answers the addresses in `http_origin_from` alone, on the CDNs' path
alone, which it passes on to Xray's XHTTP inbound; everyone else gets a 404.
`relay-entry` then ends the relay's line with `cdnpath=<path>` and
`origin=<http_origin_host>`, from which the server gives each device a
`r1 · cdn` link through that name. Where the CDN gives several names,
set them all, comma-separated: each gets a link of its own, `cdn 1`,
`cdn 2` and on. A name the CDN gives with a path of its own takes it after
the name, `<name>/<path>`, and its settings go in the server's `cdn_extra`
([A CDN that fetches in plain HTTP](../server/cdn.md#a-cdn-that-fetches-in-plain-http)).

`installation.profile=mkcp`: the relay serves [mKCP](../server/mkcp.md) on UDP `kcp_port` too, under its own
`kcp_seed`, and carries it on to the servers like REALITY. `relay-entry` then
ends the relay's line with `kcp=<port>,<header>,<seed>`, from which the server
gives each device a `r1 · kcp` link. Open the UDP port in the
provider's firewall, and replace the relay's line on the server after turning
it on.

`installation.profile=device-traffic` (with any of the others): the relay
counts the bytes each device moves through it, by
`<pseudonym>@<group>` ([Pseudonyms](gateway.md#pseudonyms)), and
its facts carry the counts to the authority hourly, for the
[manager](../manager/devices.md#leaked-links). The server counts the relay as one
client, so a relay's devices are counted here.
The facts task, and with it `relay-entry`, then runs in Xray's namespace, and
starts Xray if it is down.

`installation.profile=device-addresses` (with any of the others): the relay
counts how many addresses each device is connected from at that moment, by
`<pseudonym>@<group>`, and its facts carry the counts to the authority hourly,
for the [manager](../manager/devices.md#leaked-links). They never carry an address
([Devices at several addresses](operations.md#devices-at-several-addresses)).
The facts task, and with it `relay-entry`, then runs in Xray's namespace, and
starts Xray if it is down.

## Secrets

`init` generates the relay's own keys and nonce; `servers` and `via` you
give it.

| Name | Generated | |
| --- | --- | --- |
| `servers` | no | one `server/1` line per server group, as one of its servers prints it with `relay-config -- <relay>`; empty: no group, and the relay lets nobody in ([Server groups](operations.md#server-groups)) |
| `via` | no | other relays to go through instead of the servers, one `relay/1` line each as its `relay-entry` prints it; with several, whichever answers fastest. Each group's servers need `<this relay> via=<that relay>` in `relay_flags` ([Through another relay](operations.md#through-another-relay)) |
| `nonce` | yes | 16 hex characters in the relay's line, from which, with its name, each server derives the relay's id there |
| `vless_seed` | yes | the seed the relay's VLESS Encryption key pair derives from |
| `reality_key` | yes | the relay's REALITY private key |
| `reality_short_id` | yes | the relay's REALITY short id |
| `kcp_seed` | yes | the key the relay's mKCP packets are encrypted under, with `mkcp` |
| `xhttp_path` | yes | the secret path the site routes to Xray's XHTTP inbound |
| `cdn_xhttp_path` | yes | the secret path CDNs in front fetch XHTTP by, apart from `xhttp_path` |
| `acme_dns` | no | with `cert_issuer=acme-dns`, the [acme-dns](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/) registration as JSON |
| `hysteria2_key` | yes | with `hysteria2`, what each device's Hysteria2 password here derives from, with its id; `relay-entry` carries it in the line |
| `hysteria2_seed` | yes | with `hysteria2_cert=own`, what the relay's own Hysteria2 certificate derives from, with its domain |

A `servers` line:

```text
server/1 <name> <host>[,<host>...] <port> <public key> <short id> <encryption> <relay id> [xr=<port>,<path>] [address=<ip>[,<ip>...]]
```

the group's name, its servers, which share their keys, the port they take
REALITY on, their keys, the relay's id there (its way into the group, and a
credential), `xr=` under their `xhttp-reality` profile, and `address=`, which
you may add, one IP per host in order, for the relay to dial in place of the
names.

## Tasks

| Task | |
| --- | --- |
| `relay-entry --output -- <address>` | the relay's `relay/1` line for every server's `relays`, and how a canary checks the relay; with no address, at `entry_host`, else at its domain |
| `servers --output` | each server group's state, a line each: `live`, `down`, `refused` or `starting`, each of its servers, its devices and the age of its list ([Health per group](gateway.md#health-per-group)) |
| `entry-check --output` | each of the relay's entries checked end to end as a device of each live group reaches it, and the `http-origin` door by its log, a line each with why it fails ([Check each entry](operations.md#check-each-entry)) |
| `facts --output` | the same line as JSON, with the relay's `name`, `nonce` and each group's state under `groups`, the server or relay it goes through now among them (`picked`), which the relay publishes to an authority it [follows](../server/operations.md#managed-from-elsewhere); also `cert_days`, the whole days left on the site's certificate, and `cdn_path`, the CDNs' path, before any CDN is set; under `http-origin` `door`, its port and whom it answers, `"any"` or a list of addresses, empty for none |
