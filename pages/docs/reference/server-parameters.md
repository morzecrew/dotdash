# Server parameters

The server's parameters, profiles and tasks. Set a parameter with
`sudo morzer config set <name>=<value>`, and unset it with
`sudo morzer config unset <name>`. Edit the multi-line ones (`relay_flags`,
`pools`, `cdn_extra`, `cdn_names`, `happ_routing`, `openflux_channels`) with
`sudo morzer config edit <name>`.

## Ports and addresses

| Parameter | Default | |
| --- | --- | --- |
| `https_port` | `443` | Host port for REALITY and the site, which devices dial unless `entry_port` says otherwise. |
| `http_port` | `80` | Host port for plain HTTP, the ACME check and the redirect to HTTPS. |
| `listen` | empty | Host address for both ports, empty for all, `0.0.0.0` for IPv4 only, or `127.0.0.1` [beside your web server](../guides/shared-machine.md). |
| `entry_port` | `none` | Port devices, relays and the canary dial when your web server forwards to `https_port`. |
| `xhttp_reality_port` | `8443` | TCP port for [XHTTP with REALITY](../guides/transports/xhttp-reality.md), not `https_port` or `http_port`. |
| `kcp_port` | `8447` | UDP port for [mKCP](../guides/transports/mkcp.md), not 53 with the DNS tunnel. |
| `hysteria2_port` | `443` | UDP port for [Hysteria2](../guides/transports/hysteria2.md), not `kcp_port`, nor 53 with the DNS tunnel. |
| `xdns_bind` | `0.0.0.0` | Host address for the DNS tunnel's UDP/53. |

## Upstreams and the way out

| Parameter | Default | |
| --- | --- | --- |
| `upstream_mode` | `failover` | How the [upstreams](../guides/upstreams.md#order-and-modes) lines share traffic, as `failover`, `fastest` or `balance`. |
| `upstream_pin` | `none` | The `name=` of the line that goes first, plus one for the IPv6 lines under `ipv6=separate`. |
| `upstream_udp` | `false` | Carry UDP instead of dropping it, if every line supports it (WireGuard, OpenVPN, SOCKS5 with UDP ASSOCIATE). |
| `upstream_probe_url` | `http://www.gstatic.com/generate_204` | Plain-HTTP URL fetched through each line every 10 s, where over 1.5 s counts as no answer. |
| `probe_url` | `https://www.gstatic.com/generate_204` | URL the health check fetches through the upstreams. |
| `probe_expect` | `.*` | Regex the response must match, such as the [exit IP](../operate/server.md#pin-the-exit-ip). |
| `probe6_url` | `http://api6.ipify.org` | IPv6-only URL fetched through the IPv6 lines under `ipv6=separate`. |
| `resolve` | `gateway` | `gateway` resolves over `dns_resolver`, and `upstream` lets the upstreams see hostnames (no WireGuard, OpenVPN or `direct` lines). |
| `ipv6` | `allow` | `allow` sends IPv6 like the rest, `separate` only through [`group=ipv6` lines](../guides/upstreams.md#ipv6), and `block` lets none out while names resolve to IPv4. |
| `dns_resolver` | `https://1.1.1.1/dns-query` | DoH server for `resolve=gateway`, `https://` only. |
| `tcp_congestion` | `bbr` | Congestion control toward devices, or `cubic` for a kernel without `tcp_bbr`. |
| `network_mtu` | unset | The uplink's MTU, 1280 to 1500, for an [uplink below 1500](../operate/server.md#an-uplink-below-1500). |
| `shaper_rate` | `0` | Mbit/s the machine sends out at most under the `shaper` profile, everything it sends included, where `0` fails the apply ([how to pick it](../operate/monitoring.md#cap-what-one-device-can-take)). |

## Transports

| Parameter | Default | |
| --- | --- | --- |
| `reality_second_key` | `false` | Also accept `reality_key_second`, to [rotate the REALITY key](../operate/server.md#rotating-the-reality-key). |
| `reality_max_time_diff` | `120000` | Milliseconds a REALITY hello may differ from this machine's clock, or `0` for any (keep the clock in sync). |
| `hello_split` | `false` | Split devices' REALITY hellos into small TLS records, against [a block by SNI](../guides/blocked.md#a-name-blocked-by-sni). |
| `kcp_header` | `dtls` | What mKCP packets start with, as `dtls`, `srtp`, `utp`, `wechat`, `wireguard` or `none`. |
| `kcp_open` | `none` | `quic` sends a QUIC-Initial-shaped packet before [mKCP](../guides/transports/mkcp.md)'s flow. |
| `hysteria2_up` | `0` | Brutal's rate in Mbit/s for each device that asks, or `0` for BBR. |
| `hysteria2_cert` | `site` | `site` uses the site's certificate, and `own` a self-signed one that devices pin ([Its own certificate](../guides/transports/hysteria2.md#its-own-certificate)). |
| `xdns_domain` | `t` | The [DNS tunnel](../guides/transports/dns-tunnel.md)'s zone, under the domain when it has no dot. |
| `xdns_mtu` | `900` | Tunnel reply size, to lower if replies get lost. |
| `xdns_tti` | `50` | Milliseconds between tunnel sends, to raise if resolvers refuse the queries. |
| `xdns_resolvers` | `udp://1.1.1.1:53,udp://8.8.8.8:53,udp://9.9.9.9:53` | `udp://`, `tcp://` or `https://` resolvers for devices' tunnel, or the network's own where only it answers. |

## Devices and subscriptions

| Parameter | Default | |
| --- | --- | --- |
| `subscription` | `false` | Give each device a [subscription URL](../guides/devices.md#subscriptions). |
| `subscription_refresh` | `6` | Hours between devices' subscription fetches, 1 to 24. |
| `happ_routing` | `none` | A [routing profile](../guides/devices.md#happs-routing) for Happ, sent with every subscription. |
| `subscription_issued` | `0` | With [signed subscriptions](../guides/devices.md#signed-subscriptions), the Unix time each config says it was issued, the same on every server of a group; `0` uses the subscription service's start time. |
| `exit_ipv4_url` | `http://api4.ipify.org` | Plain-HTTP URL that returns the exit's IPv4 address, for the subscription's name. |
| `exit_info_url` | `http://ipinfo.io` | Where `<url>/<address>/country` gives the exit's country, for its flag. |
| `exit_score_url` | `http://proxycheck.io/v3` | Where `<url>/<address>` gives the [exit's score](../operate/server.md#the-exits-score), or `none` to skip it. |
| `pools` | a comment | One `<pool> <member>...` line per [pool](../guides/devices.md#pools). |
| `direct` | `true` | `false` keeps server addresses out of [devices' links](../guides/devices.md#keeping-the-servers-out-of-devices-links). |

## Server group, relays and CDNs

| Parameter | Default | |
| --- | --- | --- |
| `servers` | `self` | Comma-separated [servers](../guides/several-servers.md) sharing these keys. |
| `name` | `none` | The group's name, 1 to 16 lowercase letters and digits starting with a letter, the same on every server. |
| `relays` | a comment | Deprecated, [moved into the `relays` secret](server-secrets.md#moving-relays-into-the-secret). |
| `relay_flags` | a comment | One `<name> <flag>...` line per relay, with the [flags below](#relay_flags). |
| `cdn_hosts` | `none` | Comma-separated names of local [CDNs](../guides/cdn.md#a-local-cdn-for-restricted-networks) in front of this server. |
| `cdn_extra` | `none` | `<name> <JSON object>` lines that give a CDN [its own XHTTP settings](../guides/cdn.md#a-cdn-that-fetches-in-plain-http). |
| `cdn_names` | `none` | `<host> <name>` lines that [name a CDN host](../guides/cdn.md#names-in-devices-links) in links, 1 to 32 letters, digits, spaces, dots, underscores or dashes. |

## `relay_flags`

A change restarts no Xray.

| Flag | |
| --- | --- |
| `off=<path>[,<path>]` | Leaves out [blocked](../guides/blocked.md#blocked-paths) paths (`reality`, `xhttp`, `mkcp`, `hysteria2`, `cdn:<name>`), and the subscription URL once all are off. |
| `split` | Keeps REALITY through the relay with a split hello. |
| `standby` | Makes the relay an unchecked [last resort](../get-started/relay.md#4-on-each-server-the-relays-line-in-relays). |
| `via=<relay>[,<relay>]` | Names the relays it [goes through](../operate/relay.md#through-another-relay), which then let it in. |

## Site and logs

| Parameter | Default | |
| --- | --- | --- |
| `cert_issuer` | `acme` | `acme` (Let's Encrypt), `acme-dns` (a [wildcard](../guides/certificates.md) over DNS-01) or `internal` (offline machines). |
| `cover` | `pages` | What the [cover site](../guides/cover-site.md) serves past `/srv/dotdash`, the bundled `pages` or your app's URL. |
| `log_level` | `error` | Xray's error log level, where `warning` and below name failed destinations. |
| `metrics_textfile` | `/var/lib/prometheus/node-exporter` | The node exporter's textfile directory for the [`metrics` profile](../operate/server.md#metrics). |

## OpenFlux

| Parameter | Default | |
| --- | --- | --- |
| `openflux_channels` | a comment | One `<device> <kind>[=<link>] ...` line per device with an [OpenFlux](../guides/transports/openflux.md) channel. |
| `call_provider` | `none` | `tm` makes a call for a bare `tm` channel with `call_token` ([Calls made for you](../guides/transports/openflux.md#calls-made-for-you)). |

## Profiles

Combine profiles with commas, such as
`sudo morzer config set installation.profile=xdns,xhttp-reality`.

| Profile | |
| --- | --- |
| `xdns` | The [DNS tunnel](../guides/transports/dns-tunnel.md) on UDP/53. |
| `xhttp-reality` | [XHTTP with REALITY](../guides/transports/xhttp-reality.md) on `xhttp_reality_port`. |
| `mkcp` | [mKCP](../guides/transports/mkcp.md) on `kcp_port`. |
| `hysteria2` | [Hysteria2](../guides/transports/hysteria2.md) on `hysteria2_port`. |
| `openvpn` | Tunnels for [OpenVPN lines](../guides/upstreams.md#openvpn) in `upstreams`. |
| `warm` | [Warm connections](../guides/upstreams.md#warm-connections) to the upstreams. |
| `openflux` | [OpenFlux](../guides/transports/openflux.md) channels, with `openflux_channels`. |
| `metrics` | Xray's and the gate's [metrics](../operate/server.md#metrics). |
| `device-traffic` | Each device's bytes in the facts ([Device traffic](../operate/server.md#device-traffic)). |
| `shaper` | A [cap](../operate/monitoring.md#cap-what-one-device-can-take) at `shaper_rate` on everything the machine sends, shared flow by flow. |

## Tasks

Run a task with `sudo morzer task run <task>`. Every output except
`exit-check`, `cdn-check`, `device-pseudonyms` and `facts` is a credential.

| Task | |
| --- | --- |
| `client-config --output -- [device]` | Links and the Xray config, or the subscription URL, with `--full`, `--relay <relay>`, `--local-auth` or `--check` ([Devices](../guides/devices.md#links-and-the-xray-config)). |
| `exit-check --output` | The IPv4 and IPv6 exits, with their networks and countries. |
| `cdn-check --output` | Whether each CDN refuses subscriptions and reaches Xray. |
| `relay-config --output -- <relay>` | The relay's `server/1` line for this group, which needs `name` and the relay's line in `relays`. |
| `device-pseudonyms --output -- [name or pseudonym]` | Each named device's [pseudonym](../guides/relay-groups.md#pseudonyms). |
| `canary-config --output -- <device>` | A [canary](../get-started/canary.md)'s init command and `targets` secret, checking as that device. |
| `wireguard-line --output --input conf=<file>` | The `upstreams` line for a [WireGuard](../guides/upstreams.md#wireguard) exit. |
| `openvpn-line --output --input conf=<file>` | The `upstreams` line for an [OpenVPN](../guides/upstreams.md#openvpn) exit. |
| `openflux-link --output -- [device]` | Each [OpenFlux](../guides/transports/openflux.md) device's link. |
| `facts --output` | The server's facts for its [authority](../operate/server.md#managed-from-elsewhere), as JSON. |
