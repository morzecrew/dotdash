# dotdash

dotdash gets devices in a restricted network out to the open internet through
a server of yours outside it. It comes as five
[morzer](https://github.com/morzecrew/morzer) bundles, released together from
one tag.

![The bundles: phones, the client and the canary inside the restricted network reach the dotdash server outside it directly, or through the relay while only some addresses get through; the server leaves only through your upstream proxy](assets/diagrams/overview.light.svg#only-light)
![The bundles: phones, the client and the canary inside the restricted network reach the dotdash server outside it directly, or through the relay while only some addresses get through; the server leaves only through your upstream proxy](assets/diagrams/overview.dark.svg#only-dark)

| Bundle | Runs on | What it does |
| --- | --- | --- |
| **[dotdash](server/index.md)** | a server outside the restricted network | Xray REALITY on 443 in front of a cover site; everything leaves through your upstream proxy |
| **[dotdash-relay](relay/index.md)** | a machine inside the restricted network | carries phones, clients and canaries on to their own server group while only some addresses get through |
| **[dotdash-client](client/index.md)** | a Linux machine or a Mac on the client side | a proxy port, the whole machine, or a whole LAN through dotdash |
| **[dotdash-canary](canary/index.md)** | a machine inside the restricted network | connects as a device would, and alerts when it can't get through |
| **[dotdash-manager](manager/index.md)** | your own machine, or a server or VM of yours | runs the network from a web UI: groups, devices, servers, relays and canaries |

An [acme-dns server](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/) for the [wildcard certificates](server/certificates.md),
and stock cover apps for the sites, come from
[dotdash-utils](https://morzecrew.github.io/dotdash-utils/).

## Where to start

- **With the manager**, to run more than one machine:
  [install it](manager/install.md), then let its tickets install or take over
  every machine.
- **By hand**, one machine at a time: [install a server](server/install.md).
  Its tasks print the relay's, the client's and the canary's setup.
- **Before restrictions start**, [keep more than one way in](ways-in.md):
  relays, canaries and CDNs.

## What every machine needs

Docker ≥ 28 with Compose ≥ 2.35, `sops`, `age`, and morzer ≥ 0.18.0. On a
fresh Debian or Ubuntu machine, `bootstrap.sh` installs them, keeps the clock
in sync, turns on security updates, and sets SSH to keys only:

```sh
curl -fsSLO https://morzecrew.github.io/dotdash/bootstrap.sh
less bootstrap.sh && sudo bash bootstrap.sh
```

Installing morzer by hand: `install.sh --dir /usr/local/bin`. `sudo` and
morzer's timers don't look in `~/.local/bin`.

What a machine writes to disk is what a seized one gives away. Two habits keep
your own address out of it:

- **SSH through a jump host** (`ssh -J <jump> root@<machine>`), and run
  a manager ticket's `| ssh … sh` the same way, never from the manager's own
  address. Every login's source address goes into the machine's login records
  (`last`) and its auth log.
- **`--volatile-logs`** keeps the system journal in memory alone, at most
  64 MB: `sudo bash bootstrap.sh --volatile-logs`, on a new machine or run
  again on one. A machine powered off then keeps none of it; debugging after a
  reboot has nothing to read either. The journal already on disk stays until
  you delete `/var/log/journal`, and an rsyslog's `/var/log/auth.log`, where
  the distribution runs one, is unchanged.

Every bundle ships the key it is signed with: `morzer init` prints it,
trusts it, and requires every later release to be signed by it.

## Releases

| Tag | |
| --- | --- |
| `ghcr.io/morzecrew/dotdash/<bundle>:stable` | the newest release (`vX.Y.Z` tags), release key |
| `ghcr.io/morzecrew/dotdash/<bundle>:X.Y.Z` | one release |
| `ghcr.io/morzecrew/dotdash/<bundle>:main` | every push to `main`, dev key; may be broken |

`<bundle>` is `server`, `relay`, `client`, `canary` or `manager`. These docs are versioned with the
releases: the version menu shows each released minor, and `dev` follows
`main`.

The keys are minisign public keys. Compare the one `init` prints with them,
or pass one to `morzer init --signing-key` to check even the first release:

| Key | Public key |
| --- | --- |
| release | `RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B` |
| dev | `RWQAQKYQdRbOZq2c9JoqAoq1mSvGmnVih04GY8vLgxd3cg5eXlgvDlcg` |
