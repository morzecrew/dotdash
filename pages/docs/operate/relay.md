# Relay operations

Keys, server groups, chains of relays, moves, monitoring and updates. Devices
need nothing on the relay. It follows each server's `vless_clients` within a
minute.

## Keys

| What changed | What to do |
| --- | --- |
| A server group's `reality_key`, `vless_seed` or `reality_short_id` | Run `relay-config -- <relay>` on one of its servers, and replace that group's line in `servers`. Until then the group shows `down`. |
| A group's `relay_seed` | The same, for every relay of the group. Devices get new links through its relays at their next subscription refresh. |
| The relay's own keys (`secret rotate` on the relay) | Run `relay-entry`, replace the relay's line in every server's `relays`, and resend devices their links. Its `servers` lines stay. |
| The relay's `nonce` or `name` | The same, then replace its `servers` lines from each group's `relay-config`. |
| The relay's address | Run `relay-entry -- <new address>`, then replace the line on every server. |

## Undo a change

morzer's journal doesn't keep old values. Note one with
`sudo morzer config get <name>` before you change it. To undo, set it again.
If the parameter is in the relay's line
([which are](../reference/relay.md#what-changes-the-relays-line)), also replace the
line on every server.

## Server groups

`servers` holds one `server/1` line per group, from its `relay-config`:

- **To add a group:** set its servers' `name`, put the relay's line in their
  `relays`, then add their line here.
- **To drop a group:** delete its line.

```sh
sudo EDITOR=nano morzer secret edit servers
```

Xray restarts, and every device's connections drop once.

A [new server](../guides/several-servers.md) in a group goes into that
group's line. Run `relay-config` again and replace the line. The relay uses
the fastest server that answers, shown as `picked`. `server_link` sets how it
reaches them ([parameters](../reference/relay.md#parameters)).

## Through another relay

A relay can go through another relay instead of to the servers. The servers
then never see its address. Below, this relay is `x` and the other is `y`.

1. On `y`, print its line:

    ```sh
    sudo morzer task run relay-entry --output -- <its address>
    ```

2. On `x`, put that line in `via`, before `servers`:

    ```sh
    sudo EDITOR=nano morzer secret edit via
    ```

3. On each server of each group, put both relays' lines in `relays`. Add
   `x via=y` to `relay_flags`:

    ```sh
    sudo morzer config edit relay_flags
    ```

    The manager writes this line from the roster's `via`.

- With two lines in `via`, `x` uses the fastest relay. Name both:
  `x via=y,z`.
- `via_link=xhttp` reaches `y` through its site. `y`'s line must carry
  `xhttp=<path>`.
- On that leg, `via_fingerprint=none` suits a relay that only talks to
  another relay.
- With `via`, `server_link` doesn't apply.
- Each relay on the way adds a round trip to every new connection.

Devices get links through both: `y · reality`, `y · xhttp`,
`y-via-x · reality`. In apps where you pick a link, pick `y`'s first. Xray
configs pick the shortest working way.

## Syncing through its tunnel

A relay can reach the bucket through its own tunnel instead of from its
address. The store then sees `tunnel_group`'s exits. The tunnel listens on
`127.0.0.1:10811`.

1. In the [manager](../get-started/manager.md), tick **Sync through its tunnel** in
   the relay's settings.
2. Click **Take over again**.

The tunnel applies only while the relay has a `live` group. A backup target
the tunnel can't reach stays direct.

!!! warning
    morzer never goes around a proxy. With every known server gone, the relay
    can't fetch the document that names new ones.

**Take over again** then undoes the tunnel. Or, on the relay:

```sh
sudo morzer --product dotdash-relay config unset sync.proxy
sudo morzer --product dotdash-relay backup target list   # each one's URL
sudo morzer --product dotdash-relay backup target remove <url>
sudo morzer --product dotdash-relay backup target add <url> --credentials sync_target
```

Removing a target deletes nothing on it.

## Move a relay

A relay whose links name its domain moves with a DNS change. Devices keep
their links. Prepare when you set it up:

- Keep the recovery key off the machine.
- Set the `A` record's TTL to 300 s or less.
- Add a backup target:

```sh
sudo morzer secret set backup_s3 < ./bucket.yaml   # the bucket's credentials
sudo morzer backup target add s3://bucket/dotdash-relay/<name> --credentials backup_s3   # a prefix of its own
sudo morzer backup                                  # one now; each update takes another
```

To move it:

1. On the new machine, after `bootstrap.sh`:

    ```sh
    sudo morzer --product dotdash-relay installation import --from-backup \
      --target s3://bucket/dotdash-relay --credentials-file ./bucket.yaml \
      --identity ~/relay-recovery.key
    sudo morzer update oci://ghcr.io/morzecrew/dotdash/relay:stable
    ```

2. Point the relay's domain at the new address. Open 443 and 80.
3. Shut the old machine down. Two live copies confuse each other's backups.
4. Under the manager, [join it again](machines.md#a-rebuilt-machine).

The relay keeps its keys, name and nonce, so the servers need no change. A
relay whose links name its IP needs a new line in every server's `relays`,
and new links for devices.

## Watching it

`doctor` checks only the relay's machinery
([Health per group](../guides/relay-groups.md#health-per-group)). Each group's state comes
from:

```sh
sudo morzer task run servers --output
```

Have `doctor` alert on the machinery:

```sh
sudo morzer notify target add https://hooks.example/morzer
```

Under the [`metrics`](#metrics) profile, alert on `dotdash_group_live == 0`.
Only a [canary](../get-started/canary.md#on-a-mobile-line) on devices' networks
sees whether they reach the relay.

## Check each entry

`entry-check` tries each entry end to end, as a device of each live group
would:

```sh
sudo morzer task run entry-check --output
```

```
servers@a        ok: a.example.com ok
reality@a        ok: a device's REALITY link under relay.example.net gets through
xhttp@a          ok: the site passes the XHTTP path on to Xray, under its own certificate
mkcp@a           ok: mKCP answers on UDP 8447
hy2@a            ok: Hysteria2 answers on UDP 443, under the site's certificate
servers@b        FAIL: b is down: b.example.com down (503 Service Unavailable); its entries are not checked, as every one fails with it (the servers task says more)
cdn              not checked here: a CDN's half takes a fetch through it, which cdn-check on a server makes
door             FAIL: all 41 requests in the last hour refused, all from 172.19.0.1, Docker's own address: docker-proxy hides the CDN's (over IPv6, or with its userland proxy). Set http_origin_from=any, or listen=0.0.0.0 to publish the door on IPv4 alone
```

- It uses a checker id of its own, not a device's.
- Under `http-origin`, it reads the last hour of the door's log. The log
  keeps each request's address and status, in memory only.
- It can't see the way from devices' networks to the relay. A canary there
  can.

## Metrics

The `metrics` profile writes the relay's metrics beside morzer's own, in the
node exporter's textfile directory
([`metrics.textfile`](https://github.com/morzecrew/morzer/tree/main/pages/docs/operating)).
Nothing is counted per device. The directory must be writable by 65532:

```sh
sudo setfacl -m u:65532:rwx /var/lib/prometheus/node-exporter
sudo morzer config set metrics_textfile=/var/lib/prometheus/node-exporter   # its default
sudo morzer config set installation.profile=metrics    # beside mkcp or hysteria2 if you run them
```

| Metric | Labels | Value |
| --- | --- | --- |
| `dotdash_xray_up` | `role` | 1 when the exporter read Xray's counters |
| `dotdash_inbound_bytes_total` | `role`, `inbound`, `direction` | bytes through an inbound since Xray started |
| `dotdash_outbound_bytes_total` | `role`, `outbound`, `direction` | bytes through an outbound since Xray started |
| `dotdash_observatory_alive` | `role`, `outbound` | 1 when the last check got through a server |
| `dotdash_observatory_delay_seconds` | `role`, `outbound` | that check's time, while it gets through |
| `dotdash_xray_heap_bytes` | `role` | Xray's Go heap, beside its `GOMEMLIMIT` |
| `dotdash_group_live` | `role`, `group` | 1 while one of the group's servers serves the relay its list |
| `dotdash_group_devices` | `role`, `group` | the group's devices the relay lets in |
| `dotdash_group_list_age_seconds` | `role`, `group` | the age of the group's list the relay holds |

- Every series also carries `product`.
- `rate(dotdash_inbound_bytes_total[5m])` per inbound shows which transports
  devices use.
- Server outbounds are tagged `<group>-<n>`, so whoever scrapes the metrics
  sees group names.

## Devices at several addresses

The `device-addresses` profile counts how many addresses each device is
connected from right now. The [manager](../get-started/devices.md#leaked-links)
flags a device at three or more, or on two relays at once: a leaked link.

```sh
sudo morzer config set installation.profile=device-addresses    # beside the profiles you run
```

- Only counts leave the relay, by `<pseudonym>@<group>`
  ([Pseudonyms](../guides/relay-groups.md#pseudonyms)). Xray holds the addresses
  in memory while a device is connected, under this profile alone, and none is
  written to disk.
- An IPv6 /64 counts once.
- The facts refresh with the fleet publish: hourly by default, every 15
  minutes under the manager. A device counts only if connected then.
- A phone may show two addresses while it switches networks, or uses REALITY
  and XHTTP.
- XHTTP and CDN links all count as one address, the site's.
- Devices behind one carrier's NAT can share an address.

## An uplink below 1500

If the relay's uplink carries less than 1500 and the path drops
"fragmentation needed", devices' links hang. Check it as on a
[server](server.md#an-uplink-below-1500), then set the MTU:

```sh
sudo morzer config set network_mtu=1450
```

Xray and Caddy restart, seconds down. Host MSS clamping is the alternative.

## Updates

Run `sudo morzer self-update` when a release needs a newer morzer, then:

```sh
sudo morzer update --stage && sudo morzer update --to <version>
```

Unattended updates follow
`update.channel=oci://ghcr.io/morzecrew/dotdash/relay:stable`
([Unattended updates](server.md#unattended-updates)).

## Troubleshooting

- **A group shows `down` on a relay that goes `via` another:** that relay
  doesn't serve the group, or the group's servers lack `x via=y` in
  `relay_flags`.
- **The door gets no request:** a firewall, or the CDN fetches another port.
  Open `http_origin_port` and point the CDN at it. A Caddy restart also
  empties the log.
- **The door refuses every request from one private address:** Docker
  forwards IPv6 through docker-proxy. Set `http_origin_from=any`, or
  `listen=0.0.0.0` to keep the door to IPv4.
- **The door refuses requests from other addresses:** add the CDN's ranges to
  `http_origin_from`, or give the CDN the path `relay-entry` prints.
- **morzer refuses a `network_mtu` change:** a container of another project,
  such as a cover app, is on the relay's network. Disconnect it first, as the
  [server page](server.md#an-uplink-below-1500) shows.

## Upgrading

A relay at 0.18:
[Upgrading from 0.18](../guides/relay-groups.md#moving-from-018).

### A relay on a borrowed site

A relay of 0.28 that borrows a site (`site`) refuses to update to 0.29 without a
domain. Point a domain at it, open port 80, and give it the domain:

```sh
sudo morzer config set installation.domains=relay.example.net
sudo morzer update --stage && sudo morzer update --to 0.43.1
sudo morzer task run relay-entry --output
```

Replace the relay's line in every server's `relays`. The
[manager](../get-started/manager.md) does this from the facts. Resend devices their
links, with the subscription URL through the relay.

!!! warning
    Until devices have the new links, their links through the relay fail.

### The `own-site` profile

Releases after 0.43 have no `own-site` profile, and a relay whose profile still
names it refuses to update. See what it runs, then set the same list without
`own-site`:

```sh
sudo morzer config get installation.profile
sudo morzer config set installation.profile=mkcp   # what it runs, less own-site
```

If `own-site` is all it names, unset the profile instead:

```sh
sudo morzer config unset installation.profile
```

A relay older than 0.29 goes to 0.43.1 first, which still takes the profile.
