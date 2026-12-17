# Canary reference

The canary's parameters, secret and tasks.

## Parameters

Set one with `sudo morzer config set <name>=<value>`. URLs take `http://` or
`https://`.

| Parameter | Default | |
| --- | --- | --- |
| `probe_url` | `https://www.gstatic.com/generate_204` | what each check fetches through dotdash; any 2xx is healthy |
| `check_interval` | `60` | seconds from one round's start to the next; `300` on a metered line ([cost](../operate/canary-checks.md#what-the-checks-cost)) |
| `freeze_interval` | `600` | seconds between a target's [freeze checks](../operate/canary-checks.md#freezes) and burst; `3600` on a metered line |
| `cdn_interval` | `3600` | seconds between the checks of each CDN in front of a relay or server |
| `download_url` | `https://speed.cloudflare.com/__down?bytes=1000000` | what `measure` downloads for its Mbit/s; `none` skips it |
| `control_url` | `none` | sites reached without dotdash, comma-separated ([own network](../operate/canary-checks.md#the-canarys-own-network)) |
| `freeze_url` | `https://speed.cloudflare.com/__down?bytes=65536` | what the freeze checks download; `none` skips it |
| `freeze_up_url` | `https://speed.cloudflare.com/__up` | where the freeze checks upload 64 KB; `none` skips it |
| `burst_check` | `true` | `false` skips the burst through REALITY |
| `udp_target` | `1.1.1.1:53` | a DNS server, `host:port`, asked over UDP for `udp` |
| `ipv6_url` | `none` | an address reachable over IPv6 alone (AAAA only), fetched for `ipv6` |

## Secrets

| Secret | |
| --- | --- |
| `targets` | a [`canary/1` line](../get-started/canary.md#several-targets-and-relays) per target, at most 50 |

## Tasks

| Task | |
| --- | --- |
| `measure --output -- [count] [url] [timeout]` | each transport of each target `count` times (20 by default), as JSON ([Measure on demand](../operate/canary-checks.md#measure-on-demand)) |
| `facts --output` | the latest reading of each target, whether `control_url` answers, and the host's CPU and memory counters (`load`), as JSON ([What canaries check](../operate/canary-checks.md)) |
