# What it checks

Each round's checks of every target, what they cost on a metered line, and
what the canary's `facts` report.

Each target on REALITY on its port, always, and on each transport its line
names. Each check fetches `probe_url` through dotdash, in up to three tries.

To measure rather than check, `measure` runs each transport of each target a
number of times and prints the success rate, timeouts and latency as JSON,
then downloads `download_url` three times through each and adds the median
Mbit/s:

```sh
sudo morzer task run measure --output -- 50
```

## Rounds

The `probe` service checks every target all the time, in rounds: one every
`check_interval` seconds (60), or as soon as the last one ends if it ran
longer, four targets at a time, each one's transports in a random order with
up to 3 seconds between them. `facts`, what a [manager](index.md#with-the-manager)
reads, checks nothing itself. It gives the probe's latest reading of each
target, by its key, within seconds, and `measured_at`, when that reading
began. A target with no reading yet is _not read_: `measured_at` is null and
nothing is found, and the manager counts it neither for nor against the
target. The same goes for a reading older than five rounds and 10 minutes.
The probe starts over whenever it restarts, which a change to a parameter it
reads or to `targets` does, so for a round after such a change every target
is not read.

## Freezes

Getting through takes more than `probe_url`'s fetch. A network's DPI may
freeze a connection to a hosting address abroad after its first 16-20 KB,
leaving it open and silent, and a fetch that small never reaches the mark.
So the probe also downloads `freeze_url` (64 KB) through each transport that
got through. These freeze checks cost far more than a round, so they run
every `freeze_interval` seconds (600), and in the probe's first round; what
they found holds for the rounds between. A download that stops partway, with
no byte for 8 seconds, cut, or not done in 40 seconds, twice running, counts
the transport as not getting through, and `facts` gives the bytes it got
under `stalled`. A download that gets no byte at all says nothing about a
freeze (`freeze_url`'s own host may be down) and leaves the transport as
`probe_url` found it.

The same goes the other way, for a network that counts what a device sends:
the freeze checks upload 64 KB to `freeze_up_url` through each transport. An
upload that gets no answer for 8 seconds, twice running, counts the
transport as not getting through, named under `stalled_up`; one that fails
sooner (refused, an error page) says nothing about a freeze.

Both freeze checks, like `measure`'s downloads, go through the transport they
check, and an `https://` URL's certificate is checked.

A network may also freeze a device that opens more than a few connections to
one address within a fraction of a second, for a couple of minutes. REALITY
with Vision opens one for every connection inside it, so a page's parallel
requests set it off, while a check of one connection at a time never does.
The freeze checks end with a burst through each target's REALITY, one target
at a time, after every other check of the round: six connections at once,
then one more. When REALITY got through alone but not after the burst, it
counts as not getting through, with `burst: true`, until the next freeze
checks. Being last, the burst freezes nothing the round still checks, but
the target stays out of this canary's reach for a couple of minutes after:
the probe leaves it, and any target at the same address, for 3 minutes, and
`facts` keeps giving the reading from before. `burst_check=false` skips the
burst.

## The canary's own network

Set `control_url` to sites this canary's network reaches without dotdash,
comma-separated, so the canary's own outage isn't read as its targets
burnt. The probe fetches them each round, and `internet` is whether any of
them answered:

```sh
sudo morzer config set control_url=https://www.example.net/,https://www.example.org/
```

## Timings

`facts` also times things. `latency_ms` gives each transport that gets
through one round trip: the `probe_url` GET sent a second time on the
connection the first one left open. That covers this network's leg, the
target's and on to the site, with no handshake, which is what a device that
keeps its connections open waits for. `first_ms` is the first fetch, on a new
connection, with every handshake on the way. Expect roughly three round trips:
the tunnel, the site's TLS, then the request. The one less the other is what
setting a connection up costs. Both are to the millisecond. A transport whose
connection did not stay open has no `latency_ms` that round. `direct_ms` is the
fetch of the first `control_url` site that answered, without dotdash, on a new
connection: this network's leg alone, to 10 ms. Set it beside `first_ms`, not
`latency_ms`.

`hop_ms` is the distance from this network to the target's entry machine: the
fastest of three plain TCP connects to the target's own address and port, made
directly, with no proxy, once a round. One figure stands for all its
transports. It is to the millisecond, and left out of a round in which no
connect got through. Each connect is the handshake alone, closed with nothing
sent: the machine's Xray logs it only at `log_level` `info` or `debug`, as it
does any stranger's.

## What stops REALITY

When REALITY fails, `facts` says what stops it, from the canary's own network,
as `blocked_by`:

| `blocked_by` | What the canary found |
| --- | --- |
| `freeze` | connections freeze partway (the freeze checks above) |
| `burst` | REALITY gets through alone, not after six connections at once (the burst check above) |
| `ip` | no TCP connection to the target's port at all: a block on its address |
| `sni` | a connection, and REALITY gets through with its hello split: a block on the name by SNI |
| `tls` | a connection, but REALITY fails even split: a block on the TLS, or on REALITY itself |

The manager names it in its verdicts.

## IPv6, UDP and the split hello

With `ipv6_url` set to an address
reachable over IPv6 alone, each round also fetches it through each
transport, and `facts` gives the result as `ipv6`: whether the server
carries devices' IPv6 that way.

Each round also asks a DNS server (`udp_target`, `1.1.1.1:53`) over UDP
through each transport, and `facts` gives the result as `udp`: whether the
server carries devices' UDP (`upstream_udp`), which decides what WebRTC
shows behind a TUN ([WebRTC](../server/leaks.md#webrtc)).

Each round also tries REALITY with its ClientHello split into small TLS
records, sent apart, and `facts` gives the result as `reality_split`.
REALITY failing while the split one gets through is a box blocking the
target's name by SNI, reassembling TCP but not TLS records, and the manager
then [hands devices the split](../manager/blocking.md#a-name-blocked-by-sni).

## What the checks cost

The probe's traffic goes over this canary's line, and on a metered one it
adds up. These are estimates, as handshakes and certificates vary. A round
costs about 12 KB for each `probe_url` fetch and 5 KB for each UDP question:
about 40 KB for a target on REALITY and one more transport, with its split
hello, and `ipv6_url` another fetch per transport. The freeze checks cost
about 150 KB per transport, and the burst about 80 KB. A CDN's checks, its
freeze checks included, cost about 170 KB, which the CDN bills as well, so
they run on their own cadence, `cdn_interval` (3600 seconds), and what they
found holds in between.

At the defaults that target costs about 4.5 MB an hour, some 3 GB a month,
and a block reaches the manager, which waits for a few readings in a row,
within about 5 minutes; each CDN in front of a target adds about 170 KB an hour.
On a metered line, `check_interval=300` and `freeze_interval=3600` bring it
to about 1 MB an hour, and a block takes five times as long:

```sh
sudo morzer config set check_interval=300 freeze_interval=3600
```

## A relay's CDNs

A relay's line checks each CDN in front of it: its
[`cdn_hosts`](../server/cdn.md#in-front-of-a-relay) as `cdn=` and the names
of a [CDN at its door](../server/cdn.md#a-cdn-that-fetches-in-plain-http) as
`door=`, on its CDN path, `cdnpath=`, as its `relay-entry` prints them. Each
goes out through the CDN as a device's CDN link does, with the same settings,
and gets the checks a transport gets, freeze downloads included, every
`cdn_interval` seconds (3600), as [their cost](#what-the-checks-cost) is the
CDN's bill too. `facts`
gives each under the target's `cdn`, by name, and under `cdn_why` why one
failed: `unreachable` (no fetch got through), `stalled` (a download stopped
partway) or `stalled_up` (an upload did). The manager judges a
[CDN-only relay](../server/cdn.md#the-cdns-origin-only) by these alone, and
turns a CDN off only after several failed readings in a row, as it does a
path. A CDN
that the manager's roster gives a `cdn_extra` is not checked: the canary
doesn't carry those settings.

A canary seized on the censored network gives away what a seized phone
behind the same relay does: the CDN names and the CDN path, beside the
relay's address and keys it already holds.

## A server's CDNs

A server's line checks the [CDNs in front of it](../server/cdn.md#a-local-cdn-for-restricted-networks)
the same way: its `cdn_hosts` as `cdn=`, on its own CDN path, `cdnpath=`,
which its facts carry as `cdn_path` from release 0.28.0. The
[manager](index.md#with-the-manager) adds both to the line of a server whose facts
carry it. By hand, add them to the line its `canary-config` prints, the path
from `sudo morzer task run facts --output` on that server. Each server has a
path of its own, so only the line for the server you ask carries them.
