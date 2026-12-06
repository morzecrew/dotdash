# Operations

Updates, backups, alerts, metrics and health checks for a server.
[Relay](../relay/operations.md), [client](../client/index.md) and
[canary](../canary/index.md) machines work the same way, with their own
bundle in the update channel.

| Task | Command |
| --- | --- |
| Update by hand | `sudo morzer update --stage && sudo morzer update --to <version>` |
| New morzer | `sudo morzer self-update` |
| Backups off the machine | `sudo morzer backup target add s3://bucket/dotdash/<name> --credentials backup_s3`, a prefix per machine: morzer prunes every backup at a target's root |
| Alerts | `sudo morzer notify target add https://hooks.example/morzer` |
| Health and faults | `sudo morzer doctor` |
| Which exit sites see | `sudo morzer task run exit-check --output` |
| Whether each CDN is refused subscriptions | `sudo morzer task run cdn-check --output` |
| Metrics for Prometheus | `sudo morzer config set metrics.textfile=/var/lib/prometheus/node-exporter` |

Backups run nightly: the secrets, encrypted to the recovery key, and
Caddy's certificates. See morzer's
[operating docs](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating).

## Unattended updates

From `:stable`, nightly at 03:30:

```sh
sudo morzer config set update.check=true
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable
sudo morzer config set update.auto_apply=true
```

!!! warning
    This gives whoever holds the release key root on the machine.

A machine joined or taken over by the
[manager](../manager/publish.md#updates) gets these from its ticket, at an
hour by kind, so servers update before relays and canaries.

## Managed from elsewhere

A machine can follow an authority, an operator key that publishes what the
machine should hold
([morzer's docs](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/)).
An authority may set only what the bundle names below.

| Bundle | An authority may set | It tells the authority (`facts`) |
| --- | --- | --- |
| server | `vless_clients`, the shared keys (`reality_key`, `vless_seed`, `reality_short_id`, `xhttp_path`, `kcp_seed`, `subscription_key`, `relay_seed`, `hysteria2_key`, `hysteria2_seed`), `servers`, `name`, `relays`, `relay_flags`, `cdn_hosts`, `cdn_extra`, `cdn_names`, `pools`, `subscription`, `subscription_refresh`, `direct`, `reality_second_key` and its keys, `hello_split` | its domain and ports, its `name`, the REALITY public key, the VLESS encryption string, the path its CDNs fetch XHTTP by (`cdn_path`), the whole days left on the site's certificate (`cert_days`), whether each upstreams line answers and how fast (`upstreams`), how they share the traffic (`upstream_mode`), and with `subscription` its upstream's exit and [the exit's score](#the-exits-score) (`exit`) |
| relay | `servers`, `via`, `ipv6`, `server_link`, `via_link`, `via_fingerprint`, `tunnel_group`, `name`, `cdn_hosts` and `http_origin_from` | its `relay/1` line's fields, at [`entry_host`](../relay/reference.md), its `name` and `nonce`, each server group's state (`groups`), under `own-site` `cert_days` and its CDNs' path (`cdn_path`), and under `http-origin` its door's port and whom it answers (`door`) |
| canary | `targets` | per target, which paths and CDNs got through; and whether the internet answered, which the manager's burnt and blocked judgements read |
| client | `subscription_url`, `proxy_password` | nothing |

- The upstreams stay each server's own. The facts name each line only by
  its tag, `upstream-0` for the first and `upstream-b1` for the next, never
  by its address or login.
- A relay's facts carry its short id, its XHTTP and CDN paths, and with
  `mkcp` its mKCP seed. A server's carry its CDN path. Devices' links carry
  these anyway.
- `sudo morzer task run facts --output` prints them.

### The exit's score

With `subscription` on, the server asks `exit_score_url`, by default
proxycheck.io's v3 API (`http://proxycheck.io/v3/<address>`), about its
exit: the risk, 0 to 100, the network's type (`Residential`, `Business`,
`Wireless`, `Hosting`), and whether it is listed as a proxy, a VPN or
hosting. The facts carry these under `exit.score`, and the manager's
Topology shows them beside the exit.

- The question goes through the upstream with no key or account, so the
  service sees only the exit asking about itself. The manager never asks.
- It asks at a new exit and otherwise once a day, never twice within an
  hour: below the 100 a day an address gets with no key. A failed question
  keeps the last answer while the exit stays.
- `sudo morzer config set exit_score_url=none` turns it off.

## Pin the exit IP

To make `doctor` fail when the upstream moves you to another exit IP:

```sh
sudo morzer config set probe_url=https://api.ipify.org 'probe_expect=^203\.0\.113\.7\s*$'
```

## Metrics

The `metrics` profile writes Xray's and the gate's metrics beside morzer's
own in the node exporter's textfile directory
([`metrics.textfile`](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating)).
Nothing is counted per device. The exporters run as 65532, so the directory
has to be writable by it:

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
per inbound shows which transports devices use. One falling to zero while
the others carry on looks like a block on it.

## Device traffic

The `device-traffic` profile counts the bytes each device moves through
Xray, so the [manager](../manager/devices.md#leaked-links) can spot a link
that may have leaked. The facts carry the counts by device name to the
authority, hourly, and nowhere else: never an address, and not to the
metrics files.

```sh
sudo morzer config set installation.profile=xdns,device-traffic    # beside the profiles you run
```

- A `vless_clients` line with no name isn't counted. The manager names every
  device.
- Devices behind a relay reach this server under the relay's id, so turn
  the profile on at the relays too. They count each device by its
  pseudonym, which `device-pseudonyms` maps back
  ([Pseudonyms](../relay/gateway.md#pseudonyms)).
- Under this profile, `client-config`'s tasks run in Xray's namespace, and
  start Xray if it is down.

## Rotating the REALITY key

`secret rotate reality_key` cuts off every device until it has new links.
To change the key with no one cut off, the server accepts a second key
beside `reality_key` for a while (`reality_second_key`). Devices holding
either get in, and a prober meets the site through both.

1. Make the next key pair and a short id, and set them as the second key.
   Devices keep working, and links still carry the current key:

    ```sh
    sudo docker run --rm ghcr.io/morzecrew/xray:26.11.9 x25519    # PrivateKey, and Password, its public half
    openssl rand -hex 8 | sudo morzer secret set reality_short_id_second
    sudo morzer secret set reality_key_second                      # paste the PrivateKey
    sudo morzer config set reality_second_key=true
    ```

2. Give a [canary](../canary/index.md) the next key's public half and short
   id in the server's line in `targets`, and check that it gets through.

3. Swap: set the next key and short id as `reality_key` and
   `reality_short_id`, and the old ones as the second key. Links and
   subscriptions now carry the new key, and devices on the old one still
   get in.

4. With [relays](../relay/index.md), print the group's line again on one
   server (`relay-config -- <relay>`) and replace the group's line in each
   relay's `servers` with it. A relay still on the old key gets in until
   the next step.

5. Once subscriptions have refreshed (every `subscription_refresh` hours) and
   you have resent links, turn the second key off:

    ```sh
    sudo morzer config set reality_second_key=false
    ```

With [several servers](several-servers.md), set the same keys on each.

## Troubleshooting

### What the checks say

- **Alerts** cover failed applies, updates and backups, and each morning's
  `doctor`, which names the failing layer: the proxy's address, its
  credentials, the destination, or the exit.
- **`exit-check`:** "IPv6 unavailable" means the upstream has no IPv6 exit,
  which is not a leak. "MISMATCH" means IPv4 and IPv6 leave from different
  networks.
- **`lists`** (also run by `doctor`) fails a change whose `relays` or
  `cdn_extra` line devices would lose, whole or a field of it (a malformed
  field, an extra Xray refuses). It names the line and field, and morzer
  puts the old value back. It also fails on two `relay/1` lines with one
  name (ignoring case), on a relay whose client name, `relay-<name>`, a
  device in `vless_clients` has, and on a line that isn't `relay/1`. An
  unknown field (a newer relay's line may carry one), a `relay_flags` line
  or `via=` naming no relay, and a pool member that names nothing only
  warn. `sudo morzer task run client-config --output -- --check` prints
  them all.

### An uplink below 1500

On a host whose uplink MTU is below 1500, such as 1450 on some clouds,
every TCP link can hang at its first exchange: REALITY, XHTTP, relays, and
the server's own fetches through the upstreams. The gate and Caddy ask for
1460-byte segments, which don't fit, and where the path drops
"fragmentation needed", they never arrive.

1. Check the uplink's MTU, then the path's, with pings that may not be
   fragmented (the size plus 28 bytes of headers):

    ```sh
    ip -o link show dev "$(ip route get 1.1.1.1 | sed -n 's/.* dev \([^ ]*\).*/\1/p')"   # mtu 1450
    for s in 1472 1422 1372 1252; do ping -M do -c 2 -W 2 -s "${s}" 1.1.1.1 >/dev/null 2>&1 && { echo "path MTU $((s + 28)) or more"; break; }; done
    ```

2. Below 1500, set `network_mtu` to the smaller of the two:

    ```sh
    sudo morzer config set network_mtu=1450
    ```

    `dotdash_egress` (the gate's network) and `dotdash_edge` (Caddy's) take
    it. `sudo morzer config unset network_mtu` goes back to Docker's
    default.

A change re-creates both networks and every container on them: seconds
down, and devices reconnect. morzer refuses it, before touching anything,
while another project's container is on one of them, such as a
[cover app](cover-site.md) on `dotdash_edge`. Disconnect it first and
connect it again after, by the name `cover` gives it:

```sh
docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' dotdash_edge
docker network disconnect dotdash_edge cover-app
sudo morzer config set network_mtu=1450
docker network connect --alias cover-app dotdash_edge cover-app
```

An app in a Compose project of its own also reconnects with
`docker compose up -d --force-recreate` there; one installed with morzer,
with `sudo morzer --product <app> restart <service>`.

Instead of `network_mtu`, you can clamp the MSS on the host's firewall,
for every container on the machine. The rule is yours to keep across
reboots:

```sh
sudo iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu
```

It clamps to the uplink's own MTU. Where the uplink says 1500 and the path
is smaller, use `--set-mss` with the path's MTU less 40 instead. The
nftables rule is `tcp flags syn tcp option maxseg size set rt mtu` in a
forward chain.

UDP transports have floors of their own, which neither fix changes:

- **[Hysteria2](hysteria2.md)** sends its handshake in 1308-byte packets,
  so below about 1308 it can't connect.
- **[mKCP](mkcp.md)** sends 1419-byte packets. Below about 1420 they are
  fragmented, which is slower, and where "fragmentation needed" is dropped,
  mKCP hangs. dotdash has no `kcp_mtu` to shrink them yet.

## Upgrading

- **From before 0.20:** the bundle was `dotdash-server` (`dotdash-relay`,
  `dotdash-client`, `dotdash-canary`), whose last release is 0.20. Such a
  machine sees no later release until the `update.channel` line in
  [Unattended updates](#unattended-updates) moves it to `dotdash/server`
  (`dotdash/relay` and the rest), for updates by hand too.
- **With relays of 0.18:** see
  [Moving from 0.18](../relay/gateway.md#moving-from-018) before you update.
