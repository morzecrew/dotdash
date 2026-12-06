# Canary reference

The canary's parameters, its one secret and its tasks.

## Parameters

| Parameter | Default | |
| --- | --- | --- |
| `probe_url` | `https://www.gstatic.com/generate_204` | what each check fetches through dotdash; any 2xx is healthy |
| `check_interval` | `60` | seconds from the start of one round of the probe's checks to the next ([what they cost](checks.md#what-the-checks-cost)) |
| `freeze_interval` | `600` | seconds between a target's freeze checks and burst; what they found holds meanwhile |
| `cdn_interval` | `3600` | seconds between the checks of each CDN in front of a relay, freeze checks included; what they found holds meanwhile |
| `download_url` | `https://speed.cloudflare.com/__down?bytes=1000000` | what `measure` downloads for its Mbit/s, `http://` or `https://`; `none` skips the downloads |
| `control_url` | `none` | sites this canary's network reaches without dotdash, comma-separated, which the probe fetches directly each round; `none` for no such check |
| `freeze_url` | `https://speed.cloudflare.com/__down?bytes=65536` | what the freeze checks download through each transport after `probe_url`, past the 16-20 KB a freeze lets through, `http://` or `https://`; `none` skips it |
| `burst_check` | `true` | whether the freeze checks end with a burst through each target's REALITY, for a network that freezes a device opening several connections at once; `false` skips it |
| `freeze_up_url` | `https://speed.cloudflare.com/__up` | where the freeze checks upload 64 KB through each transport, for a freeze counted on what the device sends, `http://` or `https://`; `none` skips it |
| `udp_target` | `1.1.1.1:53` | a DNS server, `host:port`, that the probe asks over UDP through each transport, for `udp` |
| `ipv6_url` | `none` | an address reachable over IPv6 alone (an AAAA record only, `http://` or `https://`), which the probe fetches through each transport, for `ipv6`; `none` for no such check |

## Secrets

| Secret | |
| --- | --- |
| `targets` | a [`canary/1` line](install.md#several-targets-and-relays) per target, as a server's `canary-config` or a relay's `relay-entry` prints it, or the manager sends it |

## Tasks

| Task | |
| --- | --- |
| `measure --output -- [count] [url] [timeout]` | each transport of each target `count` times (20 by default), as JSON |
| `facts --output` | the probe's latest reading per target and when it began: what it was given, whether each transport and each CDN in front of a relay gets through (`freeze_url` included), the bytes a stopped download got; and whether `control_url` answers, as JSON; what the manager reads |
