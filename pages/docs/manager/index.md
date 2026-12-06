# Manager

`dotdash-manager` runs a whole network from a local web UI: server groups and
their devices, servers, relays and canaries. It makes each group's keys, gives
each group's servers its devices, writes the servers' `relays` and each
relay's `servers` from what each machine reports, keeps canaries pointed at
what they watch, and takes a relay its canaries find blocked out of devices'
links.

It never logs in to a machine, and nothing on a machine reaches it. Each
machine follows it through morzer's
[desired state](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/):
it pulls a signed, encrypted document from a bucket within its sync interval
(2 minutes as its ticket sets it, 5 for a canary) and publishes its
[facts](../server/operations.md#managed-from-elsewhere) there each minute.

```text
the browser ──▶ dotdash-manager ──▶ one document per machine ──▶ the bucket ──▶ each machine
http://localhost:8470     ▲                                          │
                          └──────── servers' and relays' facts ◀─────┘
```

It runs on your own Linux machine and answers there alone: it listens on
127.0.0.1, takes requests for `localhost:8470` only, and keeps everything it
knows (each group's keys, every device's id, the authority's key, the bucket
credentials) sealed on disk under a passphrase. Run it where you keep the
authority, never on a managed machine: whoever holds it sets every device and
key.

## In this section

- [Install](install.md): on your own machine with Docker Compose, or on a
  server or VM with morzer, under a name of its own if you like.
- [First run](first-run.md): the passphrase and login factor, the bucket,
  tickets, and taking over a running network or starting a fresh one.
- [Devices](devices.md): server groups, devices, pools, and links that may
  have leaked.
- [Publishing and updates](publish.md): the draft, Apply and Publish, the
  releases machines install, and the sync hint.
- [CDNs](cdns.md): CDNs in front of relays and servers.
- [When a way in is blocked](blocking.md): burnt relays, spares, blocked paths
  and names, which the manager handles from the canaries' readings.
- [Monitoring](monitoring.md): the Overview, history, checks, latency and
  alerts.
- [Access and backups](access.md): locking, lost access, sharing the manager,
  snapshots and the recovery kit.
- [Machines over time](machines.md): renaming, rebuilding and losing a machine,
  and leaving the manager.

## What it leaves alone

The upstreams, ports, profiles, domains and anything else a machine alone
knows stay the operator's, set on that machine. A value the manager sets is
refused by `config set` on the machine while sync is on; `--force` changes it
until the next document. A relay's own keys, `name` and `nonce` stay its own
too.

Give every server of a group the same profiles and transport ports: each
server's links name the others with its own `https_port`, XHTTP with REALITY,
mKCP and Hysteria2 ports, and the manager says when they differ.

To change a relay's transports, change them on the relay: a profile, a port,
and before 0.28 `cdn_hosts`. Its facts carry its new line after the apply, and the manager's
next round puts it in the `relays` of every group it serves; devices get the
new links at their next refresh. Which parameters go into the line is in the
[relay reference](../relay/reference.md#what-changes-the-relays-line). Its
CDNs are the manager's to name: its `cdn=`, `origin=` and `cdn-only` words
are rewritten from them ([CDNs](cdns.md)), the rest of the line kept.
