# Parameters

The server's parameters, profiles and tasks. Set a parameter with
`sudo morzer config set <name>=<value>` and unset it with
`sudo morzer config unset <name>`. Edit `relay_flags`, `pools`, `cdn_extra`,
`cdn_names`, `happ_routing` and `openflux_channels` with
`sudo morzer config edit <name>`. A change that would break a `relays` or
`cdn_extra` line is rolled back ([`lists`](operations.md#what-the-checks-say)).

## Ports and addresses

| Parameter | Default | |
| --- | --- | --- |
| `https_port` | `443` | host port for REALITY and the site; devices dial it too, unless `entry_port` |
| `http_port` | `80` | host port for the site's plain HTTP: the ACME HTTP-01 check and the redirect to HTTPS |
| `listen` | empty | host address for `https_port` and `http_port`: empty for every address, IPv4 and IPv6; `0.0.0.0` for IPv4 alone; `127.0.0.1` [beside your own web server](shared-machine.md) |
| `entry_port` | `none` | the port devices, relays and the canary dial when your own web server passes the domain through to `https_port`; `none` for `https_port` |
| `xhttp_reality_port` | `8443` | TCP port for [XHTTP with REALITY](xhttp-reality.md); not `https_port` or `http_port` |
| `kcp_port` | `8447` | UDP port for [mKCP](mkcp.md); not 53 with the DNS tunnel |
| `hysteria2_port` | `443` | UDP port for [Hysteria2](hysteria2.md); not `kcp_port`, nor 53 with the DNS tunnel |
| `xdns_bind` | `0.0.0.0` | host address for the DNS tunnel's UDP/53 |

## Upstreams and the way out

| Parameter | Default | |
| --- | --- | --- |
| `upstream_mode` | `failover` | how the [upstreams](upstreams.md#order-and-modes) lines share the traffic: `failover` (the first that answers), `fastest` or `balance` |
| `upstream_pin` | `none` | the `name=` of the line that goes first; under `ipv6=separate`, a second name pins the IPv6 lines |
| `upstream_udp` | `false` | carry UDP through the upstreams, every one of which must carry it (WireGuard, OpenVPN, SOCKS5 with UDP ASSOCIATE); otherwise UDP is dropped |
| `upstream_probe_url` | `http://www.gstatic.com/generate_204` | fetched through each upstreams line every 10 s, on a new connection, to time it; over 1.5 s counts as no answer. Plain HTTP, so no TLS handshake is timed |
| `probe_url` | `https://www.gstatic.com/generate_204` | fetched through the upstreams by the health check |
| `probe_expect` | `.*` | regex the response must match, such as the exit IP ([Pin the exit IP](operations.md#pin-the-exit-ip)) |
| `probe6_url` | `http://api6.ipify.org` | IPv6-only URL fetched through the IPv6 lines, with `ipv6=separate` |
| `resolve` | `gateway` | `gateway`: this server resolves over `dns_resolver`; `upstream`: the upstream proxies see hostnames (no WireGuard, OpenVPN or `direct` line then) |
| `ipv6` | `allow` | `allow`: IPv6 leaves like the rest; `separate`: through the [`group=ipv6` lines](upstreams.md#ipv6) alone; `block`: no IPv6 destination leaves and names resolve to IPv4 only, so dual-stack sites still work (with `resolve=upstream`, the upstream resolves names itself) |
| `dns_resolver` | `https://1.1.1.1/dns-query` | DoH server for `resolve=gateway`; `https://` only |
| `tcp_congestion` | `bbr` | TCP congestion control toward devices, in the gate's own namespace: `bbr` keeps its pace through a lossy last mile; `cubic` for a kernel without `tcp_bbr` |
| `network_mtu` | unset | for an [uplink below 1500](operations.md#an-uplink-below-1500), its MTU, 1280 to 1500, such as `1450`, which `dotdash_egress` and `dotdash_edge` take; unset leaves Docker's default, 1500 (`0` is refused). A change re-creates the gate and Caddy, seconds down |

## Transports

| Parameter | Default | |
| --- | --- | --- |
| `reality_second_key` | `false` | accept the second REALITY key (`reality_key_second`) beside `reality_key`, to [rotate it](operations.md#rotating-the-reality-key) with no device cut off |
| `reality_max_time_diff` | `120000` | milliseconds a REALITY hello may be off this machine's clock (Xray's `maxTimeDiff`), or it gets the site: `120000` refuses a hello replayed over two minutes later, and a device whose clock is off by more; `0` takes any. Keep the clock in sync, as `bootstrap.sh` does |
| `hello_split` | `false` | split the ClientHello of devices' REALITY links to these servers into small TLS records in their Xray config (`client-config --full`, the subscription's JSON), against a block by SNI; `dotdash-manager` sets it ([A name blocked by SNI](../manager/blocking.md#a-name-blocked-by-sni)) |
| `kcp_header` | `dtls` | what mKCP's packets start with: `dtls`, `srtp`, `utp`, `wechat`, `wireguard` or `none` |
| `kcp_open` | `none` | an opener before mKCP's flow: `quic` sends a QUIC-Initial-shaped packet first, `none` nothing ([mKCP](mkcp.md)) |
| `hysteria2_up` | `0` | Mbit/s Hysteria2's Brutal sends each device at, for one that asks; `0` keeps BBR |
| `hysteria2_cert` | `site` | `site`: the site's certificate; `own`: a self-signed one for the domain alone, derived from `hysteria2_seed` and pinned by devices' links ([Its own certificate](hysteria2.md#its-own-certificate)). Apps that pin nothing there, Hiddify among them, lose the link |
| `xdns_domain` | `t` | the [DNS tunnel](dns-tunnel.md)'s zone (`xdns`); a name with no dot is under the domain |
| `xdns_mtu` | `900` | tunnel reply size; lower it if replies get lost |
| `xdns_tti` | `50` | milliseconds between the tunnel's sends, on the server and in devices' configs; raise it if resolvers start refusing the queries |
| `xdns_resolvers` | `udp://1.1.1.1:53,udp://8.8.8.8:53,udp://9.9.9.9:53` | resolvers devices' tunnel asks, comma-separated `udp://`, `tcp://` or DoH `https://` URLs, its queries spread evenly; where only the network's own resolver answers, put its address here |

## Devices and subscriptions

| Parameter | Default | |
| --- | --- | --- |
| `subscription` | `false` | a [subscription URL](devices.md#subscriptions) per device |
| `subscription_refresh` | `6` | with `subscription`, how often devices fetch it again, in whole hours, 1 to 24 (`Profile-Update-Interval`, which Happ and Hiddify follow) |
| `happ_routing` | `none` | with `subscription`, a routing profile in Happ's own JSON, sent with every subscription ([Happ's routing](devices.md#happs-routing)) |
| `exit_ipv4_url` | `http://api4.ipify.org` | with `subscription`, asked through the upstreams every ten minutes for the exit's IPv4 address, for the subscription's name; plain HTTP answering with the caller's address alone |
| `exit_info_url` | `http://ipinfo.io` | with `subscription`, asked `<url>/<address>/country` for the exit's country, whose flag goes before the address |
| `exit_score_url` | `http://proxycheck.io/v3` | with `subscription`, asked `<url>/<address>` through the upstreams for the [exit's score](operations.md#the-exits-score) (proxycheck.io's v3 API, plain HTTP); `none` asks nothing |
| `pools` | a comment | one `<pool> <member>...` line per [pool](devices.md#pools), the members device names, relay hosts and CDN hosts |
| `direct` | `true` | `false`: no server's address in devices' links, configs or subscriptions, only [relays and CDN hosts](devices.md#keeping-the-servers-out-of-devices-links) |

## Server group, relays and CDNs

| Parameter | Default | |
| --- | --- | --- |
| `servers` | `self` | [servers](several-servers.md) sharing these keys, comma-separated |
| `name` | `none` | the server group's name, 1 to 16 lowercase letters and digits starting with a letter, the same on every server in `servers`: relays know the group by it, and links are named by it in place of `server`. Apps show it, so pick an opaque one. `relay-config` needs it |
| `relays` | a comment | deprecated: the [`relays` secret](secrets.md#moving-relays-into-the-secret) holds the relays' lines. This release reads the parameter in its place only while it holds a line; the next ignores it |
| `relay_flags` | a comment | one `<name> <flag>...` line per relay: `off=<path>[,<path>]` (`reality`, `xhttp`, `mkcp`, `hysteria2`, or `cdn:<name>`) leaves out paths its canaries find [blocked](../manager/blocking.md#blocked-paths), and with every path off its subscription URL too; `split` keeps REALITY through it with its hello split; `standby` makes it the [last resort](../relay/install.md#4-on-each-server-the-relays-line-in-relays), unchecked; `via=<relay>[,<relay>]` names the relays it [goes through](../relay/operations.md#through-another-relay), whose lists then hold its id (no relay's list holds another's otherwise). A change restarts no Xray |
| `cdn_hosts` | `none` | names of local [CDNs](cdn.md#a-local-cdn-for-restricted-networks) in front of this server, comma-separated; a link through each |
| `cdn_extra` | `none` | `<name> <JSON object>` for each CDN name that asks for [XHTTP settings of its own](cdn.md#a-cdn-that-fetches-in-plain-http), the object as the CDN gives it; links and outbounds through that name carry it in place of dotdash's |
| `cdn_names` | `none` | one `<host> <name>` line per CDN host, in `cdn_hosts` or a relay's line, that devices see [by a name of yours](cdn.md#names-in-devices-links) in place of `cdn <n>`: 1 to 32 letters, digits, spaces, dots, underscores and dashes |

## Site and logs

| Parameter | Default | |
| --- | --- | --- |
| `cert_issuer` | `acme` | `acme` (Let's Encrypt), `acme-dns` (Let's Encrypt over a DNS-01 check handed to acme-dns, for a [wildcard](certificates.md) that keeps the name out of certificate logs) or `internal` (offline machines) |
| `cover` | `pages` | what the [cover site](cover-site.md) serves past your own files in `/srv/dotdash`: `pages`, the bundled page, or your app's URL, such as `http://cover-app:8080` on the network `dotdash_edge` or `http://host.docker.internal:8080` for one published on the host |
| `log_level` | `error` | Xray error log; `warning` and below name failed destinations |
| `metrics_textfile` | `/var/lib/prometheus/node-exporter` | with the `metrics` profile, the node exporter's textfile directory, writable by 65532 ([Metrics](operations.md#metrics)) |

## OpenFlux

| Parameter | Default | |
| --- | --- | --- |
| `openflux_channels` | a comment | with the `openflux` profile, one `<device> <kind>[=<link>] ...` line per device that gets an [OpenFlux](openflux.md) channel |
| `call_provider` | `none` | with the `openflux` profile, `tm`: a bare `tm` in `openflux_channels` gets a call made through the provider's API with `call_token` ([Calls made for you](openflux.md#calls-made-for-you)) |

## Profiles

Set with `installation.profile`, combined with commas, such as
`sudo morzer config set installation.profile=xdns,xhttp-reality`.

| Profile | |
| --- | --- |
| `xdns` | the [DNS tunnel](dns-tunnel.md) on UDP/53 |
| `xhttp-reality` | [XHTTP with REALITY](xhttp-reality.md) on `xhttp_reality_port` |
| `mkcp` | [mKCP](mkcp.md) on `kcp_port` |
| `hysteria2` | [Hysteria2](hysteria2.md) on `hysteria2_port` |
| `openvpn` | tunnels for [OpenVPN lines](upstreams.md#openvpn) in `upstreams` |
| `warm` | [warm connections](upstreams.md#warm-connections) to the upstreams |
| `openflux` | [OpenFlux](openflux.md) channels, with `openflux_channels` |
| `metrics` | Xray's and the gate's [metrics](operations.md#metrics) |
| `device-traffic` | each device's bytes in the facts ([Device traffic](operations.md#device-traffic)) |

## Tasks

Run with `sudo morzer task run <task>`. Output marked a credential is as
secret as a device's links.

| Task | |
| --- | --- |
| `client-config --output -- [device]` | links and an Xray config, or with subscriptions on the URL; `--full`, `--relay <relay>`, `--local-auth`, `--check` ([Devices](devices.md#links-and-the-xray-config)); a credential |
| `exit-check --output` | the IPv4 and IPv6 exits, their network and country, and whether they match |
| `cdn-check --output` | for each CDN in front of this server and its relays: whether it refuses subscriptions, and whether its links' path reaches Xray |
| `relay-config --output -- <relay>` | the `server/1` line that relay keeps for this group: `servers`, `entry_port` or `https_port`, the keys, the relay's id, and `xr=` under `xhttp-reality`; needs `name` and the relay's line in `relays`; a credential |
| `device-pseudonyms --output -- [name or pseudonym]` | each named device's [pseudonym](../relay/gateway.md#pseudonyms) and name |
| `canary-config --output -- <device>` | the init command and `targets` secret for a [canary](../canary/index.md) checking this group as that device; a credential |
| `wireguard-line --output --input conf=<file>` | the `upstreams` line for a [WireGuard](upstreams.md#wireguard) exit, from its wg-quick file; a credential |
| `openvpn-line --output --input conf=<file>` | the `upstreams` line for an [OpenVPN](upstreams.md#openvpn) exit, from its client config; a credential |
| `openflux-link --output -- [device]` | each [OpenFlux](openflux.md) device's link; a credential |
| `facts --output` | this server's facts for its [authority](operations.md#managed-from-elsewhere), as JSON |
