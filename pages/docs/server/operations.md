# Operations

Updates, alerts, backups and `doctor` work the same on
[relay](../relay/operations.md), [client](../client/index.md) and
[canary](../canary/index.md) machines; only the update channel names another
bundle.

| Task | Command |
| --- | --- |
| Update by hand | `sudo morzer update --stage && sudo morzer update --to <version>`; with relays of 0.18, see [Moving from 0.18](../relay/gateway.md#moving-from-018) |
| New morzer | `sudo morzer self-update` |
| Backups off the machine | `sudo morzer backup target add s3://bucket/dotdash/<name> --credentials backup_s3`, a prefix per machine: morzer prunes every backup at a target's root |
| Alerts | `sudo morzer notify target add https://hooks.example/morzer` |
| Health and faults | `sudo morzer doctor` |
| Which exit sites see | `sudo morzer task run exit-check --output` |
| Whether each CDN is refused subscriptions | `sudo morzer task run cdn-check --output` |
| Metrics for Prometheus | `sudo morzer config set metrics.textfile=/var/lib/prometheus/node-exporter` |

## Unattended updates

From `:stable`, nightly at 03:30.

!!! warning
    This gives whoever holds the release key root on the machine.

```sh
sudo morzer config set update.check=true
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable
sudo morzer config set update.auto_apply=true
```

A machine joined or taken over by the [manager](../manager/publish.md#updates) has
these set by its ticket, at an hour by kind, so servers update before the
relays and canaries.

A machine installed before 0.20 follows the bundle's old name,
`dotdash-server` (`dotdash-relay`, `dotdash-client`, `dotdash-canary`), where
0.20 is the last release: it sees no later one until the `update.channel`
line above moves it to `dotdash/server` (`dotdash/relay` and the rest), for
updates by hand too.

## Managed from elsewhere

A machine can follow an authority, an operator key that publishes what it
should hold, as
[morzer describes it](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/).
Each bundle names what an authority may set; everything else stays the
machine's own.

| Bundle | An authority may set | It tells the authority (`facts`) |
| --- | --- | --- |
| server | `vless_clients`, the shared keys (`reality_key`, `vless_seed`, `reality_short_id`, `xhttp_path`, `kcp_seed`, `subscription_key`, `relay_seed`), `servers`, `name`, `relays`, `relay_flags`, `cdn_hosts`, `cdn_extra`, `cdn_names`, `pools`, `subscription`, `subscription_refresh`, `direct`, `reality_second_key` and its keys, `hello_split` | its domain and ports, its `name`, the REALITY public key, the VLESS encryption string, the path its CDNs fetch XHTTP by (`cdn_path`), the whole days left on the site's certificate (`cert_days`), whether each upstreams line answers and how fast (`upstreams`), how they share the traffic (`upstream_mode`), and with `subscription` its upstream's exit and [the exit's score](#the-exits-score) (`exit`) |
| relay | `servers`, `via`, `ipv6`, `server_link`, `via_link`, `via_fingerprint`, `tunnel_group`, and from 0.28 `name`, `cdn_hosts` and `http_origin_from` | its `relay/1` line's fields, at [`entry_host`](../relay/reference.md), its `name` and `nonce`, each server group's state (`groups`), under `own-site` `cert_days` and its CDNs' path (`cdn_path`), and under `http-origin` its door's port and whom it answers (`door`) |
| canary | `targets` | per target, which paths and CDNs got through; and whether the internet answered, which the manager's burnt and blocked judgements read |
| client | `subscription_url`, `proxy_password` | nothing |

The upstreams stay each server's own: the facts name each line by the tag
the gate gives it, `upstream-0` the first and `upstream-b1` the next, never
by its address or login. The `observatory` service, which holds no secret,
reads the gate's verdicts every minute on a network it shares with the gate
alone, and the facts task, with no network of its own, reads its file.

A relay's facts carry the short id, the XHTTP and CDN paths, and with
`mkcp` the mKCP seed: the credentials its devices' links carry
anyway. A server's carry its CDN path, which its CDN links carry.
`sudo morzer task run facts --output` prints them.

### The exit's score

With `subscription` on, the `exit-title` service finds the upstream's exit
every ten minutes, for the subscriptions' name. Then it asks
`exit_score_url`, by default proxycheck.io's v3 API
(`http://proxycheck.io/v3/<address>`), what it makes of that address: its
risk, 0 to 100, its network's type (`Residential`, `Business`, `Wireless`,
`Hosting`) and whether it is listed as a proxy, a VPN or hosting. The facts
carry these under `exit.score`, which the manager's Topology shows beside
the exit.

- **Through the upstream.** The question leaves as devices' traffic does, so
  the service sees only the exit asking about itself, with no key or account
  that would tie one server to another. Nothing asks it from this machine's
  own address, and the manager never asks it.
- **How often.** At a new exit, and otherwise once a day, never twice within
  an hour: a few questions a day, below the 100 a day an address gets with
  no key, even behind an exit that changes at every check. One that fails
  keeps the last answer, which the facts carry only while it is the exit's.
- **Off.** `sudo morzer config set exit_score_url=none` asks nothing, and the
  facts carry no score.

## Pin the exit IP

`doctor` fails when the provider moves you:

```sh
sudo morzer config set probe_url=https://api.ipify.org 'probe_expect=^203\.0\.113\.7\s*$'
```

## Metrics

With morzer's own metrics in the node exporter's textfile directory
([`metrics.textfile`](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating)),
the `metrics` profile adds Xray's and the gate's's, in the same directory: each one's traffic per inbound and outbound, and the gate's verdicts on its upstreams. Nothing is
counted per device. The exporters run as 65532, so the directory has to be
writable by it:

```sh
sudo setfacl -m u:65532:rwx /var/lib/prometheus/node-exporter
sudo morzer config set metrics_textfile=/var/lib/prometheus/node-exporter   # its default
sudo morzer config set installation.profile=xdns,metrics    # beside the profiles you run
```

| Metric | Labels | Value |
| --- | --- | --- |
| `dotdash_xray_up` | `role` | 1 when the exporter read Xray's counters |
| `dotdash_inbound_bytes_total` | `role`, `inbound`, `direction` | bytes through an inbound since Xray started |
| `dotdash_outbound_bytes_total` | `role`, `outbound`, `direction` | bytes through an outbound since Xray started |
| `dotdash_observatory_alive` | `role`, `outbound` | 1 when the last check got through an upstream |
| `dotdash_observatory_delay_seconds` | `role`, `outbound` | that check's time, while it gets through |
| `dotdash_xray_heap_bytes` | `role` | Xray's Go heap, beside its `GOMEMLIMIT` |

Every series also carries `product`. `rate(dotdash_inbound_bytes_total[5m])`
per inbound shows which transport devices use, and one falling to zero while the others carry on is what a block on it looks like.

## Device traffic

The `device-traffic` profile counts the bytes each device moves through Xray,
for the [manager](../manager/devices.md#leaked-links) to spot a link that may have
leaked. The facts carry the counts by device name to the authority, hourly.
They never carry an address, and the counts go nowhere else: not to the
metrics files. Xray counts a device by its name, so a `vless_clients` line
with no name after the UUID isn't counted; the manager names every device.

```sh
sudo morzer config set installation.profile=xdns,device-traffic    # beside the profiles you run
```

To read the counts, the facts task runs in Xray's namespace. It shares
client-config's service, so under this profile client-config's tasks too
reach Xray's internal networks, which have no route out, and start Xray if it
is down. Devices behind a relay reach this server under the relay's id, so
turn the profile on at the relays too. They count each device by its
pseudonym, which `device-pseudonyms` maps back
([Pseudonyms](../relay/gateway.md#pseudonyms)).

## An uplink below 1500

The gate and Caddy end TCP on Docker networks at 1500, so they tell devices
and sites to send them segments of up to 1460 bytes. On a host whose uplink
carries less, such as 1450 on some clouds, a full-size segment from outside
is too large for it. The cloud's edge should send the sender
"fragmentation needed"; where something on the way drops that, the segment
never arrives, and every TCP link hangs at its first exchange: REALITY,
XHTTP, relays, and this server's own fetches through the upstreams. The
gate's path-MTU probing doesn't help, as it sizes only what this server
sends.

Check the uplink's MTU, and then the path's, with a sweep of pings that may
not be fragmented (the size plus 28 bytes of headers):

```sh
ip -o link show dev "$(ip route get 1.1.1.1 | sed -n 's/.* dev \([^ ]*\).*/\1/p')"   # mtu 1450
for s in 1472 1422 1372 1252; do ping -M do -c 2 -W 2 -s "${s}" 1.1.1.1 >/dev/null 2>&1 && { echo "path MTU $((s + 28)) or more"; break; }; done
```

Below 1500, set `network_mtu` to the smaller of the two. `dotdash_egress`,
the gate's way out and where its port is published, and `dotdash_edge`,
Caddy's, take it, and with them what the gate and Caddy tell the other end,
both ways. The internal networks never leave the machine and stay at 1500.

```sh
sudo morzer config set network_mtu=1450
```

`sudo morzer config unset network_mtu` goes back to Docker's default.
A change re-creates both networks and every container on them: seconds
down, and devices reconnect. morzer refuses it while a container of another
project is on one of them, such as a [cover app](cover-site.md) on
`dotdash_edge`, before it touches anything. Disconnect such a container
first, and connect it again after, by the name `cover` gives it:

```sh
docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' dotdash_edge
docker network disconnect dotdash_edge cover-app
sudo morzer config set network_mtu=1450
docker network connect --alias cover-app dotdash_edge cover-app
```

An app in a Compose project of its own comes back with
`docker compose up -d --force-recreate` there; one installed with morzer
with `sudo morzer --product <app> restart <service>`.

**The alternative:** clamp the MSS on the host's firewall. This covers every
container on the machine, both ways, but the firewall is yours to keep
across reboots, as dotdash doesn't own it:

```sh
sudo iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu
```

It clamps to the uplink's own MTU. Where the uplink says 1500 and the path
is smaller, use `--set-mss` with the path's MTU less 40 instead. The
nftables rule is `tcp flags syn tcp option maxseg size set rt mtu` in a
forward chain.

**UDP transports have floors of their own,** which neither changes:

- **[Hysteria2](hysteria2.md)** finds the path's size itself, but its server
  sends its handshake in 1308-byte packets. On an uplink below about 1308,
  it can't connect at all.
- **[mKCP](mkcp.md)**'s full packets are 1419 bytes. Below about 1420 they're
  fragmented, which is slower, and where "fragmentation needed" is dropped,
  mKCP hangs. A smaller mKCP packet size on both ends, a `kcp_mtu`, would
  fix it; dotdash has none yet.

## What the checks say

- **Alerts** cover failed applies, updates and backups, and each morning's
  `doctor`, which names the failing layer: the proxy's address, its
  credentials, the destination, or the exit.
- **`exit-check`:** "IPv6 unavailable" means the upstream has no IPv6 exit,
  which is not a leak. "MISMATCH" means IPv4 and IPv6 leave from different
  networks.
- **Backups** run nightly: secrets, encrypted to the recovery key, and Caddy's
  certificates. See morzer's
  [operating docs](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating).
