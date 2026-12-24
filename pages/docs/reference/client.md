# Client reference

The client's parameters, secrets, tasks and health checks, on Linux, a Mac and
Windows. Where one is for some of them alone, it says so. On Windows, leave
`sudo` out and run `morzer` in PowerShell opened with **Run as
administrator**.

## Parameters

Set one with `sudo morzer config set <name>=<value>`. Edit a rules parameter
with `sudo morzer config edit <name>`.

| Name | Default | |
| --- | --- | --- |
| `listen` | `127.0.0.1` | the proxy port's address; any other asks devices for `proxy_user` and `proxy_password` ([sharing](../guides/client/network.md)) |
| `port` | `7890` | the SOCKS5 and HTTP proxy port |
| `proxy_user` | `dotdash` | the username devices give beyond `127.0.0.1` |
| `subscription_interval` | `3600` | seconds between subscription fetches ([The subscription](../get-started/client.md#the-subscription)) |
| `probe_url` | `https://www.gstatic.com/generate_204` | what link picking and the health check fetch through dotdash; any 2xx is healthy |
| `direct_rules` | a comment | destinations reached around dotdash, one rule per line ([rules](../guides/client/rules.md)) |
| `block_rules` | a comment | destinations refused, one rule per line |
| `proxy_rules` | a comment | destinations sent through dotdash even when a direct rule matches, one rule per line |
| `geoip` | empty | a `geoip.dat` in place of Xray's own, as `<url> <sha256>` ([other geodata](../guides/client/rules.md#other-geodata)) |
| `geosite` | empty | a `geosite.dat` in place of Xray's own, as `<url> <sha256>` |
| `cdn` | `use` | `skip`: CDN links are never picked or probed, unless the subscription has nothing else |
| `subscription_pin` | empty | pin of the servers' signing key, from `client-config`, or several separated by spaces while the key changes; set, only a subscription they signed for this device, and no older one, is taken ([Signed subscriptions](../guides/devices.md#signed-subscriptions)) |
| `link` | empty | one link all traffic through dotdash takes, by name as the `links` task shows it, such as `dotdash-relay-1-hy2`; strict, with no fallback ([which link](../get-started/client.md#which-link)) |
| `location_url` | `https://api.ipify.org` | what the [`location` task](../operate/leaks.md#where-the-client-exits) asks, through dotdash, for the IPv4 exit's address; `none` skips IPv4 |
| `location_url6` | `https://api6.ipify.org` | the same for the IPv6 exit; `none` skips IPv6 |
| `location_info_url` | `https://ipinfo.io` | what the `location` task asks, as `<url>/<address>/json`, for each exit's estimated place and timezone; `none` skips them |
| `diagnostics` | `off` | `on`: Xray logs each connection's destination and route, and the rule group that took it ([which way did it go](../guides/client/rules.md#which-way-did-it-go)). It records what this device visits: turn it off when done |
| `ipv6` | `allow` | `block`: IPv6 destinations refused before any rule, direct rules included, so apps fall back to IPv4 |
| `dns_server` | `1.1.1.1` | under `tun`, the DNS server asked around dotdash for dotdash's servers, direct rules and LAN names ([how it works](../guides/client/tun.md#how-it-works)); on Windows, not for dotdash's servers ([the whole PC](../guides/client/windows.md#the-whole-pc)) |
| `gateway` | `false` | on Linux under `tun`, this machine is the LAN's gateway ([gateway](../guides/client/tun.md#a-gateway-for-the-lan)) |
| `dns_listen` | `none` | on Linux under `tun`, the address and port answering the LAN's DNS, such as `192.168.1.10:53` |
| `killswitch` | `on` | under `tun`, `off` lets traffic leave directly while Xray restarts or is down (the kill switch on [Linux](../guides/client/tun.md#the-kill-switch), [a Mac](../guides/client/mac.md#the-kill-switch), [Windows](../guides/client/windows.md#the-kill-switch)) |
| `inbound_ports` | empty | on Linux under `tun`, local TCP ports, such as `22 443`, whose forwarded connections are answered around TUN; IPv4 ([a service the router forwards](../guides/client/tun.md#a-service-the-router-forwards)) |
| `bypass` | none | under `tun`, traffic that goes around dotdash, with Xray up or down, one entry per line: `tailscale`, and on Linux `mark:`, `uid:` or `net:` ([around dotdash](../guides/client/tun.md#around-dotdash)), on a Mac `group:` ([a mesh VPN](../guides/client/mac.md#a-mesh-vpn)), on Windows `app:` ([a mesh VPN](../guides/client/windows.md#a-mesh-vpn)) |

Profiles (`installation.profile`): `tun`, on [Linux](../guides/client/tun.md),
[a Mac](../guides/client/mac.md) and
[Windows](../guides/client/windows.md#the-whole-pc);
[`openflux`](../guides/client/openflux.md), on Linux alone and not with `tun`;
and [`apps`](../guides/client/rules.md#on-linux-the-apps-profile), on Linux
alone and beside `tun` (`tun,apps`), for rules that name a program.

## Secrets

| Name | Generated | |
| --- | --- | --- |
| `subscription_url` | no | the device's subscription URLs from `client-config`, one a line; each fetch takes the first that answers. `https`, or `http` to a loopback or private IP address only. A subscription with an outbound other than VLESS, Hysteria2 and its DNS one is refused, and the client keeps the links it has |
| `proxy_password` | yes | the password devices give beyond `127.0.0.1` |
| `openflux_link` | no | under `openflux`, the line the server's `openflux-link` task prints |

## Tasks

| Task | |
| --- | --- |
| `proxy-config --output [-- <address>]` | the proxy URLs and credentials devices need; the address only with `listen=0.0.0.0` |
| `links --output` | each link's state and last probe's time, fastest first ([which link](../get-started/client.md#which-link)) |
| `location --output [-- --json]` | where traffic through dotdash exits, for IPv4 and IPv6, this machine's timezone and locale, and whether the timezones keep the same clock; changes nothing ([where the client exits](../operate/leaks.md#where-the-client-exits)) |
| `killswitch-off` | takes the [kill switch](../guides/client/tun.md#the-kill-switch)'s rules out until the client starts again: on a Mac and [Windows](../guides/client/windows.md#the-kill-switch) when Xray can't start, and before removing the client. On Linux the running kill switch puts them back, and morzer runs no task while stopped: use `killswitch.sh off` after `morzer stop`, as the [guide](../guides/client/tun.md#the-kill-switch) says. `killswitch=off` keeps it off |

## Health

`doctor` and each `apply` check:

- `through-dotdash`: `probe_url` through dotdash, in up to three tries, and
  under `tun`, that the machine's resolver gives a name a fake address, so
  apps' lookups reach dotdash;
- `killswitch`, under `tun` with `killswitch=on`: the [kill switch](../guides/client/tun.md#the-kill-switch)'s
  rules, and with `inbound_ports` the [rp_filter](../guides/client/tun.md#rp_filter);
  on a Mac, [pf's](../guides/client/mac.md#the-kill-switch). On Windows,
  `killswitch-windows`: the [kill switch](../guides/client/windows.md#the-kill-switch)
  answers that its filters are in, and that `bypass` is right;
- `gateway`, on Linux with `gateway=true`: the host forwards LAN traffic into TUN.
