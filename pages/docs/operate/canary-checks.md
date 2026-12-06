# What canaries check

The canary's probe checks every target, round after round. This page lists
each check, its cost, and what `facts` reports.

## Rounds

- A round starts every `check_interval` seconds (60), or when the last one
  ends, if that is later.
- It checks four targets at a time, on REALITY and each transport their
  lines name, in random order, up to 3 seconds apart.
- Each check fetches `probe_url` through dotdash, in up to three tries.
- `facts` gives each target's latest reading, and `measured_at`, when it
  began.

A target with no reading, or one older than five rounds and 10 minutes, is
_not read_: `measured_at` is null, and the
[manager](../get-started/canary.md#with-the-manager) ignores it. A change to `targets` or a
probe parameter restarts the probe, so no target is read for a round.

## Freezes

Some networks freeze a connection to a hosting address abroad after its first
16-20 KB. The freeze checks run in the first round, then every
`freeze_interval` seconds (600). Through each working transport, they run:

| Check | Fails when, twice running | In `facts` |
| --- | --- | --- |
| download `freeze_url` (64 KB) | it stops partway: no byte for 8 seconds, cut, or not done in 40 seconds | bytes received, under `stalled` |
| upload 64 KB to `freeze_up_url` | it gets no answer for 8 seconds | the transport, under `stalled_up` |
| burst through REALITY, last in the round | REALITY works alone but not after six connections at once, then one more | `burst: true` |

- A failed check marks the transport down until the next freeze checks.
- A download with no byte, or an upload refused outright, says nothing.
- An `https://` URL's certificate is checked.
- The burst catches networks that freeze a device opening several
  connections at once, as REALITY with Vision does.
- After a burst freezes a target, the probe skips that address for 3
  minutes. `facts` keeps the earlier reading.
- `burst_check=false` skips the burst.

## The canary's own network

Set `control_url` to sites this network reaches without dotdash, so an
outage here isn't read as blocks. `internet` says whether any answered:

```sh
sudo morzer config set control_url=https://www.example.net/,https://www.example.org/
```

## Timings

| Field | What it measures |
| --- | --- |
| `latency_ms` | per working transport, one round trip on an open connection; missing when it closed |
| `first_ms` | the first fetch on a new connection, handshakes included: about three round trips |
| `direct_ms` | the first answering `control_url` site, without dotdash, to 10 ms; compare with `first_ms` |
| `hop_ms` | the fastest of three plain TCP connects to the target, once a round; missing when none connected |

`latency_ms`, `first_ms` and `hop_ms` are to the millisecond. A `hop_ms`
connect sends nothing. The target's Xray logs it only at `log_level` `info`
or `debug`.

## What stops REALITY

When REALITY fails, `blocked_by` says why, and the manager names it in its
verdicts:

| `blocked_by` | What the canary found |
| --- | --- |
| `freeze` | connections freeze partway ([Freezes](#freezes)) |
| `burst` | REALITY works alone, not after six connections at once |
| `ip` | no TCP connection to the target's port: a block on its address |
| `sni` | REALITY works with its hello split: a block on the name by SNI |
| `tls` | a connection, but REALITY fails even split: a block on the TLS, or on REALITY |

## IPv6, UDP and the split hello

Each round also runs these checks:

| Check | In `facts` | What it tells |
| --- | --- | --- |
| a fetch of `ipv6_url`, when set, through each transport | `ipv6` | whether the server carries devices' IPv6 |
| a DNS question to `udp_target` (`1.1.1.1:53`) over UDP, through each transport | `udp` | whether the server carries devices' UDP (`upstream_udp`), which [WebRTC](leaks.md#webrtc) behind a TUN needs |
| REALITY with its ClientHello split into small TLS records | `reality_split` | when only the split works, the manager [hands devices the split](../guides/blocked.md#a-name-blocked-by-sni) |

## What the checks cost

Estimated traffic on the canary's line:

| Check | Cost | How often |
| --- | --- | --- |
| a `probe_url` fetch | about 12 KB | every round |
| a UDP question | about 5 KB | every round |
| the freeze checks | about 150 KB per transport | every `freeze_interval` (600 s) |
| the burst | about 80 KB | with the freeze checks |
| a CDN's checks | about 170 KB, which the CDN bills too | every `cdn_interval` (3600 s) |

A target on REALITY and one more transport costs about 40 KB a round, and
`ipv6_url` adds a fetch per transport. At the defaults that is about 4.5 MB
an hour, some 3 GB a month. A block reaches the manager in about 5 minutes.

On a metered line, this cuts a target to about 1 MB an hour, and a block
takes five times as long:

```sh
sudo morzer config set check_interval=300 freeze_interval=3600
```

## A relay's CDNs

`relay-entry` puts each CDN in front of a relay in its line:

- its [`cdn_hosts`](../guides/cdn.md#in-front-of-a-relay) as `cdn=`;
- the names of a [CDN at its door](../guides/cdn.md#a-cdn-that-fetches-in-plain-http)
  as `door=`;
- the CDN path as `cdnpath=`.

Each CDN gets a transport's checks, as a device's CDN link, every
`cdn_interval` seconds (3600).

- `facts` lists each CDN under the target's `cdn`.
- `cdn_why` says why one failed: `unreachable`, `stalled` or `stalled_up`.
- The manager judges a [CDN-only relay](../guides/cdn.md#the-cdns-origin-only)
  by these alone, after several failed readings in a row.
- A CDN with a `cdn_extra` in the manager's roster is not checked.

A seized canary gives away the CDN names and path, as a seized phone would.

## A server's CDNs

A server's line checks the
[CDNs in front of it](../guides/cdn.md#a-local-cdn-for-restricted-networks)
the same way: `cdn=` for its `cdn_hosts`, `cdnpath=` for its CDN path. The
[manager](../get-started/canary.md#with-the-manager) adds both from the server's facts. By
hand, add them to the line its `canary-config` prints. Take the path from
`sudo morzer task run facts --output` on that server, as `cdn_path`.

## Measure on demand

`measure` prints each transport's success rate, timeouts, latency and median
Mbit/s over `download_url`, as JSON:

```sh
sudo morzer task run measure --output -- 50
```
