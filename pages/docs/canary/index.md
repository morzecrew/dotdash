# Canary

The `dotdash-canary` bundle (`ghcr.io/morzecrew/dotdash/canary`) runs on a
machine inside the network you worry about. It connects to dotdash servers
and [relays](../relay/index.md) as a device would. Its facts say which of
them it gets through to, for a [manager](#with-the-manager) to judge, and it
fails `doctor` when it gets through to none: you hear about a block before
your users do. One target blocked while others get through is what it
watches for, not a fault of its own: it installs, updates and passes its
health check all the same, and `doctor` names the blocked one. It
needs Docker, sops, age and morzer
([`bootstrap.sh`](../index.md#what-every-machine-needs)), and no open port.

One canary checks several **targets**. A target is one server or relay,
checked as a device of one server group, and named `<machine>@<group>`: a
server in its own group, `a-1@a`, a relay in each group it serves,
`r1@a` and `r1@b`. The `targets` secret holds a `canary/1` line for each.

## Install

1. **On a server**, add a `<uuid> canary` line to `vless_clients`, then print
   the canary's setup:

    ```sh
    sudo EDITOR=nano morzer secret edit vless_clients
    sudo morzer task run canary-config --output -- canary
    ```

    It prints `init`, the `targets` secret with a line for each server of
    the group (keep the ones the canary is to check), and `apply`.

2. **On the canary machine**, run what that printed. The recovery recipient
   can be the server's own.

3. **Alerts:** add a notify target and run `doctor` every 10 minutes:

    ```sh
    sudo morzer notify target add https://hooks.example/morzer
    sudo morzer config set doctor.schedule='*:0/10'
    ```

A canary with no target has nothing to check, and `doctor` says so until
`targets` is set.

## Several targets, and relays

To check more, add lines to `targets`, one per target, at most 50:

```sh
sudo EDITOR=nano morzer secret edit targets
```

- **Another group's servers:** the lines that group's `canary-config` prints,
  with the canary's id in that group (its own `vless_clients` line there).
- **A relay:** the line its `relay-entry` prints, once for each group to check
  it in. Fill in the group, `<group>`, and the canary's id there, `<id>`, as
  that group's `canary-config` prints them. With Hysteria2, `<password>` is
  the part of the canary's `hysteria2://` link through the relay before the
  `@`, which its server prints:
  `client-config --output -- --full --relay <relay> <canary>`. The canary
  then connects through the relay, as a phone on that network would, so it
  checks the relay's entry and that group behind it
  ([Health per group](../relay/gateway.md#health-per-group)).

A relay checked in two groups is two targets: one getting through and the
other not says the relay answers, and its way to the second group's servers
is down.

A `canary/1` line, one per target:

```text
canary/1 <machine>@<group> <server> <address> <port> <public key> <short id> <encryption> <id> [<token>=<value> ...]
```

| Field | |
| --- | --- |
| `server` | the name REALITY presents: a server's domain, a relay's site |
| `address` | where to connect: a server's domain, a relay's entry host |
| `port` | REALITY's port: a server's `https_port`, 443 for a relay |
| `public key`, `short id`, `encryption`, `id` | as a device's link carries them: the `pbk`, the `sid`, the `encryption=`, and the canary's id in that group |
| `xhttp=<path>` | XHTTP, through the server's cover site or the relay's own site |
| `xr=<port>` | [XHTTP with REALITY](../server/xhttp-reality.md) on its own port, on the `xhttp=` path |
| `kcp=<port>,<header>,<open>,<seed>` | [mKCP](../server/mkcp.md): its port, `kcp_header`, `kcp_open` and seed |
| `hy2=<port>,<password>,<pin>` | [Hysteria2](../server/hysteria2.md): its port, the canary's Hysteria2 password there (never the id, but one derived from it), and the certificate's pin under [`hysteria2_cert=own`](../server/hysteria2.md#its-own-certificate), else `none` |
| `cdn=<name>,...`, `door=<name>[/<path>],...`, `cdnpath=<path>` | a relay's [CDNs](#a-relays-cdns); `cdn=` and `cdnpath=` a [server's](#a-servers-cdns) |

The line holds what devices' links carry, and the canary's id: it is as
private as a device's link.

## What it checks

Each target on REALITY on its port, always, and on each transport its line
names. Each check fetches `probe_url` through dotdash, in up to three tries.

To measure rather than check, `measure` runs each transport of each target a
number of times and prints the success rate, timeouts and latency as JSON,
then downloads `download_url` three times through each and adds the median
Mbit/s:

```sh
sudo morzer task run measure --output -- 50
```

The `probe` service checks every target all the time, in rounds: one every
`check_interval` seconds (60), or as soon as the last one ends if it ran
longer, four targets at a time, each one's transports in a random order with
up to 3 seconds between them. `facts`, what a [manager](#with-the-manager)
reads, checks nothing itself. It gives the probe's latest reading of each
target, by its key, within seconds, and `measured_at`, when that reading
began. A target with no reading yet is _not read_: `measured_at` is null and
nothing is found, and the manager counts it neither for nor against the
target. The same goes for a reading older than five rounds and 10 minutes.
The probe starts over whenever it restarts, which a change to a parameter it
reads or to `targets` does, so for a round after such a change every target
is not read.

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

Set `control_url` to sites this canary's network reaches without dotdash,
comma-separated, so the canary's own outage isn't read as its targets
burnt. The probe fetches them each round, and `internet` is whether any of
them answered:

```sh
sudo morzer config set control_url=https://www.example.net/,https://www.example.org/
```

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

When REALITY fails, `facts` says what stops it, from the canary's own network,
as `blocked_by`:

| `blocked_by` | What the canary found |
| --- | --- |
| `freeze` | connections freeze partway (the freeze checks above) |
| `burst` | REALITY gets through alone, not after six connections at once (the burst check above) |
| `ip` | no TCP connection to the target's port at all: a block on its address |
| `sni` | a connection, and REALITY gets through with its hello split: a block on the name by SNI |
| `tls` | a connection, but REALITY fails even split: a block on the TLS, or on REALITY itself |

The manager names it in its verdicts. With `ipv6_url` set to an address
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
then [hands devices the split](../manager.md#a-name-blocked-by-sni).

### What the checks cost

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

### A relay's CDNs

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

### A server's CDNs

A server's line checks the [CDNs in front of it](../server/cdn.md#a-local-cdn-for-restricted-networks)
the same way: its `cdn_hosts` as `cdn=`, on its own CDN path, `cdnpath=`,
which its facts carry as `cdn_path` from release 0.28.0. The
[manager](#with-the-manager) adds both to the line of a server whose facts
carry it. By hand, add them to the line its `canary-config` prints, the path
from `sudo morzer task run facts --output` on that server. Each server has a
path of its own, so only the line for the server you ask carries them.

## With the manager

A canary that follows the [manager](../manager.md) gets its `targets` from
it: a line for each server it watches, in its group, and for each relay in
every group it serves that has a server, by an id of the canary's own in
each. Each target knows that id only from a document of its own, so the
manager makes the canary's install ticket once every target has applied one
naming it: Publish after adding the canary, and let them sync (or
`sudo morzer sync now` on them). Until then the ticket says which one it
waits for. Before every fleet publish its `facts` give the manager the probe's
latest reading of each target, whether its transports get through, and the
manager leaves a relay its canaries can't get through out of devices' links.
A reading counts once, by its `measured_at`, however often it is published. A canary that speaks for
device pools, the ones on its network, judges for them too: a relay only it
and the other canaries of those pools can't get through leaves those pools'
devices alone ([per pool](../manager.md#burnt-for-a-pool)).

A canary set up before targets checked one server or relay, by `dotdash_*`
settings and profiles that are gone. Update the manager first. Then, on each
canary, set `targets` before updating it by hand, from `canary-config` or
`relay-entry`, or the line the manager would give it, since its health check
fails with none; its `dotdash_*` settings go with the update. Going back is a
restore of its pre-update backup, not `morzer rollback`.

## On a small machine

A VM with 512 MB of memory runs a canary with swap: a 1 GiB swap file, or
zram. Without swap, 1 GiB is the realistic minimum: Docker, morzer and the
canary leave 512 MB too little room once `doctor` or an update runs the
health check.

## On a mobile line

Mobile networks can be restricted where wired lines are not, so a canary on
a wired line can't see what phones see. Run one on a small machine with a USB
mobile modem on the network you care about, with mobile data as its only way
out, and give it the relays phones use. One for each network and region that
matters. A canary that fails there while the relay's `servers` task shows
the canary's group `live` means the relay's address no longer gets through
for devices. With the manager, tick the pools of the devices on that network
in the canary's settings, so a relay it loses leaves those devices alone.

## Reference

| Parameter | Default | |
| --- | --- | --- |
| `probe_url` | `https://www.gstatic.com/generate_204` | what each check fetches through dotdash; any 2xx is healthy |
| `check_interval` | `60` | seconds from the start of one round of the probe's checks to the next ([what they cost](#what-the-checks-cost)) |
| `freeze_interval` | `600` | seconds between a target's freeze checks and burst; what they found holds meanwhile |
| `cdn_interval` | `3600` | seconds between the checks of each CDN in front of a relay, freeze checks included; what they found holds meanwhile |
| `download_url` | `https://speed.cloudflare.com/__down?bytes=1000000` | what `measure` downloads for its Mbit/s, `http://` or `https://`; `none` skips the downloads |
| `control_url` | `none` | sites this canary's network reaches without dotdash, comma-separated, which the probe fetches directly each round; `none` for no such check |
| `freeze_url` | `https://speed.cloudflare.com/__down?bytes=65536` | what the freeze checks download through each transport after `probe_url`, past the 16-20 KB a freeze lets through, `http://` or `https://`; `none` skips it |
| `burst_check` | `true` | whether the freeze checks end with a burst through each target's REALITY, for a network that freezes a device opening several connections at once; `false` skips it |
| `freeze_up_url` | `https://speed.cloudflare.com/__up` | where the freeze checks upload 64 KB through each transport, for a freeze counted on what the device sends, `http://` or `https://`; `none` skips it |
| `udp_target` | `1.1.1.1:53` | a DNS server, `host:port`, that the probe asks over UDP through each transport, for `udp` |
| `ipv6_url` | `none` | an address reachable over IPv6 alone (an AAAA record only, `http://` or `https://`), which the probe fetches through each transport, for `ipv6`; `none` for no such check |

| Secret | |
| --- | --- |
| `targets` | a [`canary/1` line](#several-targets-and-relays) per target, as a server's `canary-config` or a relay's `relay-entry` prints it, or the manager sends it |

| Task | |
| --- | --- |
| `measure --output -- [count] [url] [timeout]` | each transport of each target `count` times (20 by default), as JSON |
| `facts --output` | the probe's latest reading per target and when it began: what it was given, whether each transport and each CDN in front of a relay gets through (`freeze_url` included), the bytes a stopped download got; and whether `control_url` answers, as JSON; what the manager reads |
