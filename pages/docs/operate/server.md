# Server operations

Updates, backups, alerts, metrics and key rotation for a server.
[Relay](relay.md), [client](../get-started/client.md) and
[canary](../get-started/canary.md) machines work the same way, a client on a
Mac included. On Windows, leave `sudo` out and run `morzer` in PowerShell
opened with **Run as administrator**.

| Task | Command |
| --- | --- |
| Update by hand | `sudo morzer update --stage && sudo morzer update --to <version>` |
| New morzer | `sudo morzer self-update` |
| Backups off the machine | `sudo morzer backup target add s3://bucket/dotdash/<name> --credentials backup_s3` |
| Alerts | `sudo morzer notify target add https://hooks.example/morzer` |
| Health and faults | `sudo morzer doctor` |
| Which exit sites see | `sudo morzer task run exit-check --output` |
| Whether each CDN is refused subscriptions | `sudo morzer task run cdn-check --output` |
| Metrics for Prometheus | `sudo morzer config set metrics.textfile=/var/lib/prometheus/node-exporter` |
| Facts for the authority | `sudo morzer task run facts --output` |

Give each machine its own backup prefix, since morzer prunes every backup at
a target's root. Nightly backups hold the secrets, encrypted to the recovery
key, and Caddy's certificates
([morzer's operating docs](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating)).

Alerts cover failed applies, updates and backups, and each morning's
`doctor`.

## Unattended updates

To update from `:stable` nightly at 03:30:

```sh
sudo morzer config set update.check=true
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable
sudo morzer config set update.auto_apply=true
```

!!! warning
    Whoever holds the release key gets root on the machine.

The [manager](publish.md#updates) sets these on machines it joins,
servers before relays and canaries.

## Managed from elsewhere

A machine can follow an authority, such as the
[manager](../get-started/manager.md), that publishes what it should hold
([morzer's docs](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/)).
It may set only what the table lists.

| Bundle | An authority may set | Facts it reports |
| --- | --- | --- |
| server | `vless_clients`, the [shared keys](../guides/several-servers.md#set-up), `servers`, `name`, `relays`, `relay_flags`, `cdn_hosts`, `cdn_extra`, `cdn_names`, `pools`, `subscription`, `subscription_refresh`, `direct`, `reality_second_key` and its keys, `hello_split`, `subscription_issued` | Domain, ports, `name`, REALITY public key, VLESS encryption, `cdn_path`, `cert_days`, `upstreams` state, `upstream_mode`, its host's CPU and memory counters (`load`), and with `subscription` the exit, its [score](#the-exits-score) and whether a `direct` line may give it (`exit`) and, with a signing key, `subscription_pin`. |
| relay | `servers`, `via`, `ipv6`, `server_link`, `via_link`, `via_fingerprint`, `tunnel_group`, `name`, `cdn_hosts`, `http_origin_from` | Its `relay/1` line's fields at [`entry_host`](../reference/relay.md), `name`, `nonce`, each group's state (`groups`), `cert_days`, `cdn_path`, its host's CPU and memory counters (`load`), and `door` under `http-origin`. |
| canary | `targets` | Which paths and CDNs got through per target, whether the internet answered, and its host's CPU and memory counters (`load`). |
| client | `subscription_url`, `proxy_password`, `openflux_link`, `subscription_pin` | Nothing. |

- Facts name upstreams lines by tag only, such as `upstream-0`, never by
  address or login.
- Facts carry no credential beyond what devices' links already carry, such
  as paths and a relay's short id and mKCP seed.
- `load` is the host's, even from inside a container. Under Docker Desktop,
  such as a canary on a Mac, it is the Docker VM's.

### The exit's score

With `subscription` on, the server asks `exit_score_url` about its exit,
through the upstream. The default is proxycheck.io's v3 API, with no key.
The answer gives a risk from 0 to 100, the network type, such as
`Residential` or `Hosting`, and proxy, VPN and hosting flags. The facts carry it as `exit.score`, and the
[manager](monitoring.md) shows it beside the exit.

It asks at each new exit, otherwise once a day, and never twice within an
hour. To turn it off, set `exit_score_url=none`.

### CleanIP

The manager can also look each server's exit up on CleanIP. Add your API key
from cleanip.io, under **Account**, **API**, at Settings, **Advanced**,
**CleanIP**. The exit then shows CleanIP's purity score, 0 to 100, whether
the address looks residential, mobile or a datacenter's, whether it's native
or broadcast, and whether CleanIP finds it to be a proxy, a VPN or Tor. The
score is plain from grade B up, amber at C and red at D and F; the grade is in
its tooltip.

The manager asks about each exit every 6 hours. Looking an address up again
within 30 days is free. A new address counts against the key's daily quota,
20 on the free plan. The manager looks up at most 20 a day, and none while
the quota is spent. Each exit links to its report on cleanip.io, with or
without a key.

An exit a [`direct` line](../guides/upstreams.md#no-upstream-this-servers-own-address)
may give is never looked up, on CleanIP or ipapi.is, and has no link: it can be
the server's own address. Nor is one found before the server's `upstreams` last
changed, until it finds the exit again, within 10 minutes. Nor is one from a
server on a release that doesn't say, until it's updated. The **Exit** card
says why.

### ipapi.is

For a second opinion, add an ipapi.is API key at Settings, **Advanced**,
**ipapi.is**. The manager then reads whether ipapi.is detects the exit as a
VPN, and which, a proxy, Tor or an abuser, who owns the address and its
hostname, and how much of the owner's network was seen in abuse lately. It
asks on the same 6-hour round as CleanIP, well within the free plan's 1,000
lookups a day. The key goes in the request's body, never in a URL.

### In the manager

A server's page has an **Exit** card: the address, who owns it, one figure,
CleanIP's purity score or, without a CleanIP key, proxycheck.io's proxy risk,
and what the address looks like. **Seen as** says in one line that no source
flags it, or lays out each source's word on VPN, proxy, Tor and abuser, a dash
where a source doesn't check. An owner's network seen in abuse from
"elevated" up shows in amber.

With **Upstreams** shown, Topology draws each exit as a node of its own, one
per address however many servers leave there, and each server's line into it,
with its delay where the server's own figure doesn't already say it. Selecting
it lists what sites see and the lines into it. A server reports the exit of the line it uses now, so its other lines stay
dashed beside it.

## Pin the exit IP

To make `doctor` fail when the exit IP changes:

```sh
sudo morzer config set probe_url=https://api.ipify.org 'probe_expect=^203\.0\.113\.7\s*$'
```

## Metrics

The `metrics` profile writes Xray's and the gate's metrics into the node
exporter's textfile directory. Nothing is counted per device.

1. Let the exporters, which run as 65532, write to the directory:

    ```sh
    sudo setfacl -m u:65532:rwx /var/lib/prometheus/node-exporter
    ```

2. Set the directory and turn the profile on:

    ```sh
    sudo morzer config set metrics_textfile=/var/lib/prometheus/node-exporter   # its default
    sudo morzer config set installation.profile=xdns,metrics    # beside the profiles you run
    ```

| Metric | Labels | Value |
| --- | --- | --- |
| `dotdash_xray_up` | `role` | 1 when the exporter read Xray's counters. |
| `dotdash_inbound_bytes_total` | `role`, `inbound`, `direction` | Bytes through an inbound since Xray started. |
| `dotdash_outbound_bytes_total` | `role`, `outbound`, `direction` | Bytes through an outbound since Xray started. |
| `dotdash_observatory_alive` | `role`, `outbound` | 1 when the last check got through an upstream. |
| `dotdash_observatory_delay_seconds` | `role`, `outbound` | That check's time, while it gets through. |
| `dotdash_xray_heap_bytes` | `role` | Xray's Go heap, beside its `GOMEMLIMIT`. |

Every series also carries `product`. An inbound whose
`rate(dotdash_inbound_bytes_total[5m])` drops to zero while others carry on
is probably blocked.

## Device traffic

The `device-traffic` profile counts each device's bytes, so the
[manager](../get-started/devices.md#leaked-links) can spot a leaked link. The
counts go to the authority hourly, by device name, and nowhere else.

```sh
sudo morzer config set installation.profile=xdns,device-traffic    # beside the profiles you run
```

- Devices without a name aren't counted.
- Turn the profile on at the relays too. `device-pseudonyms` maps their
  [pseudonyms](../guides/relay-groups.md#pseudonyms) back to names.
- Under this profile, `client-config` tasks start Xray if it is down.

## Rotating the REALITY key

`sudo morzer secret rotate reality_key` cuts off every device until it has
new links. To cut no one off, run a second key for a while.

1. Make the next key pair and short id, and set them as the second key:

    ```sh
    sudo docker run --rm ghcr.io/morzecrew/xray:26.12.22 x25519    # PrivateKey, and Password, its public half
    openssl rand -hex 8 | sudo morzer secret set reality_short_id_second
    sudo morzer secret set reality_key_second                      # paste the PrivateKey
    sudo morzer config set reality_second_key=true
    ```

2. Add the next key's public half and short id to the server's line in a
   [canary](../get-started/canary.md)'s `targets`. Check that it gets through.

3. Swap the keys. Set the next key and short id as `reality_key` and
   `reality_short_id`, and the old ones as `reality_key_second` and
   `reality_short_id_second`. Devices on either key get in.

4. With [relays](../get-started/relay.md), print the group's line again with
   `relay-config -- <relay>`. Replace it in each relay's `servers`. Relays
   on the old key get in until the next step.

5. Once subscriptions have refreshed and you have resent links, turn the
   second key off:

    ```sh
    sudo morzer config set reality_second_key=false
    ```

With [several servers](../guides/several-servers.md), set the same keys on each.

## Leave less on the machine

- **SSH through a jump host** (`ssh -J <jump> root@<machine>`), also for a
  manager ticket's `| ssh … sh`. Never connect from the manager's address,
  which would land in `last` and the auth log.
- **Keep the journal in memory**, at most 64 MB, with
  `sudo bash bootstrap.sh --volatile-logs` on any machine. Power-off erases
  it, debug data included. Delete `/var/log/journal` to drop the old journal.
  An rsyslog `/var/log/auth.log` stays.

## Troubleshooting

- **`doctor` fails.** It names the failing layer: the proxy's address, its
  credentials, the destination or the exit. Fix that layer.
- **`exit-check` says "IPv6 unavailable".** The upstream has no IPv6 exit.
  That is not a leak.
- **`exit-check` says "MISMATCH".** IPv4 and IPv6 leave from different
  networks.
- **A change to `relays` or `cdn_extra` is rolled back.** The `lists` check
  names the line and field that devices would lose. Fix it and apply again.
- **`lists` fails on a valid-looking line.** Look for two `relay/1` lines
  with one name, a non-`relay/1` line, or a device named `relay-<name>`.
- **`client-config` warns of a line.** Run
  `sudo morzer task run client-config --output -- --check` to list them all.

### An uplink below 1500

Symptom: every TCP link hangs at its first exchange, on a host whose uplink
MTU is below 1500, such as 1450.

1. Check the uplink's MTU, then the path's:

    ```sh
    ip -o link show dev "$(ip route get 1.1.1.1 | sed -n 's/.* dev \([^ ]*\).*/\1/p')"   # mtu 1450
    for s in 1472 1422 1372 1252; do ping -M do -c 2 -W 2 -s "${s}" 1.1.1.1 >/dev/null 2>&1 && { echo "path MTU $((s + 28)) or more"; break; }; done
    ```

2. Set `network_mtu` to the smaller of the two:

    ```sh
    sudo morzer config set network_mtu=1450
    ```

    `sudo morzer config unset network_mtu` goes back to Docker's default,
    1500.

The change re-creates the gate's and Caddy's networks and containers, a few
seconds down. morzer refuses it while another project's container, such as a
[cover app](../guides/cover-site.md), is on `dotdash_edge`. Disconnect it first, and
reconnect it after:

```sh
docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' dotdash_edge
docker network disconnect dotdash_edge cover-app
sudo morzer config set network_mtu=1450
docker network connect --alias cover-app dotdash_edge cover-app
```

A Compose app also reconnects with `docker compose up -d --force-recreate`,
and a morzer app with `sudo morzer --product <app> restart <service>`.

Instead of `network_mtu`, you can clamp the MSS in the host's firewall. You
then keep the rule across reboots yourself.

```sh
sudo iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu
```

That clamps to the uplink's MTU. If the uplink says 1500 but the path is
smaller, use `--set-mss` with the path MTU minus 40. In nftables, the rule
is `tcp flags syn tcp option maxseg size set rt mtu` in a forward chain.

Neither fix helps the UDP transports. [Hysteria2](../guides/transports/hysteria2.md) can't
connect below about 1308. [mKCP](../guides/transports/mkcp.md) is slower below about 1420, and
hangs where "fragmentation needed" is dropped.
