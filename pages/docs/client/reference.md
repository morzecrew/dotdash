# Client reference

The client's parameters, secrets, tasks and health check.

## Parameters

Set one with `sudo morzer config set <name>=<value>`; edit a rules parameter
with `sudo morzer config edit <name>`.

| Name | Default | |
| --- | --- | --- |
| `listen` | `127.0.0.1` | the address the proxy port is published on; anything but `127.0.0.1` asks devices for `proxy_user` and `proxy_password` ([sharing](network.md)) |
| `port` | `7890` | the SOCKS5 and HTTP proxy port |
| `geoip` | empty | a `geoip.dat` in place of Xray's own, as `<url> <sha256>` ([other geodata](rules.md#other-geodata)) |
| `geosite` | empty | a `geosite.dat` in place of Xray's own, as `<url> <sha256>` |
| `proxy_user` | `dotdash` | the username devices give beyond `127.0.0.1` |
| `direct_rules` | a comment | destinations reached around dotdash, one rule per line ([rules](rules.md)) |
| `block_rules` | a comment | destinations refused, one rule per line |
| `proxy_rules` | a comment | destinations sent through dotdash even when a direct rule matches them too, one rule per line |
| `subscription_interval` | `3600` | seconds between fetches of the subscription |
| `probe_url` | `https://www.gstatic.com/generate_204` | what picking the fastest link and the health check fetch through dotdash |
| `cdn` | `use` | `skip`: links through a CDN are never picked nor probed; only a subscription with nothing else still sends traffic to one. A dotdash server of 0.13.0 or later tells a relay's CDN links apart |
| `ipv6` | `allow` | `block`: every IPv6 destination refused before any other rule, a direct rule's included, so apps fall back to IPv4; with `tun` it is still taken in, so nothing leaves around dotdash |
| `gateway` | `false` | under `tun`, this machine is its LAN's gateway, and `doctor` checks the host for it ([gateway](tun.md#a-gateway-for-the-lan)) |
| `dns_listen` | `none` | under `tun`, the address and port that answers the LAN's DNS, such as `192.168.1.10:53` ([gateway](tun.md#a-gateway-for-the-lan)) |
| `inbound_ports` | empty | under `tun`, local TCP ports, such as `22 443`, whose connections from off the machine's networks, as its router forwards them, are answered the way they came, around TUN: replies alone, IPv4 ([a service the router forwards](tun.md#a-service-the-router-forwards)) |
| `dns_server` | `1.1.1.1` | under `tun`, the DNS server asked directly, around dotdash, for dotdash's server names, the direct rules and the LAN's own names ([tun](tun.md)) |

Profiles (`installation.profile`): `tun`, the [whole machine](tun.md),
Linux-only; `openflux`, the [OpenFlux fallback](openflux.md).

## Secrets

| Name | Generated | |
| --- | --- | --- |
| `subscription_url` | no | the device's subscription URLs, as the server's `client-config` prints them, one a line: each fetch tries them in turn and takes the first that answers, so a server or relay down or blocked leaves the others |
| `proxy_password` | yes | the password devices give beyond `127.0.0.1` |
| `openflux_link` | no | under the `openflux` profile, this device's OpenFlux link, as the server's `openflux-link` task prints it ([OpenFlux](openflux.md)) |

## Tasks

| Task | |
| --- | --- |
| `proxy-config --output [-- <address>]` | the proxy URLs and credentials devices need; the address only with `listen=0.0.0.0` |

## Health

`doctor` and each `apply` fetch `probe_url` through dotdash; under `tun`,
check that the [kill switch](tun.md#the-kill-switch)'s rules are in place,
IPv6's too, and its DNS table; with `inbound_ports`, its rules and table, and
an `rp_filter` that lets its connections in
([rp_filter](tun.md#rp_filter)); and with `gateway=true`, check that the
host forwards the LAN into TUN.
