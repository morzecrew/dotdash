---
hide:
  - navigation
  - toc
---

# dotdash

dotdash gets devices in a restricted network out to the open internet through
your own server outside it. It ships as five
[morzer](https://github.com/morzecrew/morzer) bundles, released together.

![Devices reach the server directly or through a relay. The server exits through your upstream proxy](assets/diagrams/overview.light.svg#only-light)
![Devices reach the server directly or through a relay. The server exits through your upstream proxy](assets/diagrams/overview.dark.svg#only-dark)

| Bundle | Runs | Does |
| --- | --- | --- |
| **[dotdash](server/index.md)** | outside the restricted network | Xray REALITY on 443 behind a cover site |
| **[dotdash-relay](relay/index.md)** | inside it | carries devices to their servers when only some addresses get through |
| **[dotdash-client](client/index.md)** | on Linux or a Mac | sends a proxy port, the machine or a LAN through dotdash |
| **[dotdash-canary](canary/index.md)** | inside it | connects like a device and alerts when blocked |
| **[dotdash-manager](manager/index.md)** | on your machine, a server or a VM | runs the network from a web UI |

Cover apps and an acme-dns server come from
[dotdash-utils](https://morzecrew.github.io/dotdash-utils/).

## What every machine needs

- Docker ≥ 28 with Compose ≥ 2.35
- `sops` and `age`
- morzer ≥ 0.18.0 in `/usr/local/bin` (`install.sh --dir /usr/local/bin`).
  `sudo` and morzer's timers don't look in `~/.local/bin`.

On a fresh Debian or Ubuntu machine, `bootstrap.sh` installs all three. It
also syncs the clock, turns on security updates and sets SSH to keys only.

```sh
curl -fsSLO https://morzecrew.github.io/dotdash/bootstrap.sh
less bootstrap.sh && sudo bash bootstrap.sh
```

### Leave less on the machine

- **SSH through a jump host** (`ssh -J <jump> root@<machine>`), also for a
  manager ticket's `| ssh … sh`. Never connect from the manager's address,
  which would land in `last` and the auth log.
- **Keep the journal in memory**, at most 64 MB, with
  `sudo bash bootstrap.sh --volatile-logs` on any machine. Power-off erases
  it, debug data included. Delete `/var/log/journal` to drop the old journal.
  An rsyslog `/var/log/auth.log` stays.

## Where to start

- **One machine:** [install a server](server/install.md). Its tasks print the
  relay, client and canary setup.
- **Several machines:** [install the manager](manager/install.md). Its tickets
  install or take over each machine.
- **Before restrictions start:** [keep more than one way in](ways-in.md).

## Signing keys { #releases }

`morzer init` prints and trusts a bundle's signing key, and later releases
must match it. To check the first release too, compare the printed key with
these minisign keys, or pass one to `morzer init --signing-key`.

| Key | Signs | Public key |
| --- | --- | --- |
| release | `:stable`, `:X.Y.Z` | `RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B` |
| dev | `:main` | `RWQAQKYQdRbOZq2c9JoqAoq1mSvGmnVih04GY8vLgxd3cg5eXlgvDlcg` |
