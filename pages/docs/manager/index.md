# Manager

`dotdash-manager` runs a whole network from a local web UI: server groups,
devices, servers, relays and canaries. It makes each group's keys and writes
every machine's devices, relays and servers. It takes a relay its canaries
find blocked out of devices' links.

## How it reaches the machines

The manager never logs in to a machine, and no machine connects to it. Each
machine follows it through morzer's
[desired state](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/).
It pulls a signed, encrypted document from a bucket every 2 minutes (5 for a
canary). It publishes its [facts](../server/operations.md#managed-from-elsewhere)
there each minute.

```text
the browser ──▶ dotdash-manager ──▶ one document per machine ──▶ the bucket ──▶ each machine
http://localhost:8470     ▲                                          │
                          └──────── servers' and relays' facts ◀─────┘
```

Run it on your own Linux machine, where you keep the authority. Never run it
on a machine it manages. It answers on `localhost:8470` only and keeps
everything sealed under a passphrase.

## In this section

- [Install](install.md)
- [First run](first-run.md): passphrase, bucket, tickets, takeover
- [Devices](devices.md): groups, devices, pools, leaked links
- [Publishing and updates](publish.md): **Apply**, **Publish**, releases, the
  sync hint
- [CDNs](cdns.md)
- [When a way in is blocked](blocking.md): burnt relays, spares, blocked paths
- [Monitoring](monitoring.md): Overview, history, checks, alerts
- [Access and backups](access.md): locking, lost access, the recovery kit
- [Machines over time](machines.md): renaming, rebuilding, leaving

## What it leaves alone

Upstreams, ports, profiles and domains stay yours, set on each machine. So do
a relay's own keys, `name` and `nonce`. While sync is on, `config set` refuses
a value the manager sets. `--force` changes it until the next document.

Give every server of a group the same profiles and transport ports. The
manager says when they differ.

To change a relay's transports, change its profiles and ports on the relay.
The manager puts its new line on the servers, and devices get it at their
next refresh. See [what changes the line](../relay/reference.md#what-changes-the-relays-line).
The line's `cdn=`, `origin=` and `cdn-only` words come from the relay's
[CDNs](cdns.md) in the manager.
