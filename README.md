<p align="center">
  <a href="https://morzecrew.github.io/dotdash/">
    <img src=".github/assets/dotdash-banner.png" alt="dotdash: ways out of a restricted network, through servers of your own">
  </a>
</p>

<div align="center">

[![Release](https://img.shields.io/github/v/release/morzecrew/dotdash?label=Release&color=8b6cf0)](https://github.com/morzecrew/dotdash/releases)
[![Docs](https://img.shields.io/badge/Docs-morzecrew.github.io-8b6cf0)](https://morzecrew.github.io/dotdash/)
[![Licence](https://img.shields.io/github/license/morzecrew/dotdash?label=Licence&color=8b6cf0)](LICENSE)

</div>

**dotdash** connects devices in a restricted network to the open internet
through servers you run outside it. It is a set of
[morzer](https://github.com/morzecrew/morzer) bundles, released together, and a
manager that runs the whole network from one roster.

## How it works

Devices connect with [Xray](https://github.com/XTLS/Xray-core) over transports
that pass for ordinary web traffic: VLESS with REALITY on port 443, XHTTP
through the server's own site, and Hysteria2, mKCP or a DNS tunnel where the
rest is blocked. Traffic leaves a server only through the upstreams you choose,
and stops when none of them answers.

Where only some addresses get through, devices reach the servers through a
relay inside the network, or through a CDN. Canaries inside the network
connect as devices do and report when a way in stops working.

## Bundles

| Bundle | Runs on | Role |
| --- | --- | --- |
| [server](https://morzecrew.github.io/dotdash/latest/server/) | a machine outside the network | Xray behind a cover site; device links and subscriptions; traffic out through your upstreams |
| [relay](https://morzecrew.github.io/dotdash/latest/relay/) | a machine inside it | carries devices on to their servers where only some addresses get through |
| [client](https://morzecrew.github.io/dotdash/latest/client/) | a Linux machine | a proxy port, the whole machine or a LAN through dotdash, with a kill switch |
| [canary](https://morzecrew.github.io/dotdash/latest/canary/) | a machine inside it | connects as a device would and reports what gets through |
| [manager](https://morzecrew.github.io/dotdash/latest/manager/) | a server, a VM or a laptop | runs the whole network from one roster, in a local web UI |

Cover apps for the sites and an acme-dns server for wildcard certificates are
in [dotdash-utils](https://github.com/morzecrew/dotdash-utils).

## The manager

The manager makes each group's keys, hands every machine its desired state
through morzer, and reads back what each one reports. When the canaries find a
relay blocked, it puts a spare in its place. It never logs in to a machine: a
one-time ticket installs or adopts one, and from then on the machine follows
the manager and updates itself in order.

## Get started

1. [What every machine needs](https://morzecrew.github.io/dotdash/latest/)
2. [Run the manager](https://morzecrew.github.io/dotdash/latest/manager/), or
   [install a server by hand](https://morzecrew.github.io/dotdash/latest/server/install/)
3. [Keep more than one way in](https://morzecrew.github.io/dotdash/latest/ways-in/):
   relays, canaries and CDNs, set up before restrictions start

## Releases

Bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`, and the
manager's image as `ghcr.io/morzecrew/dotdash/images/manager`. `:stable` and
`:X.Y.Z` are releases, signed with the release key; `:main` follows `main`,
signed with the dev key. `morzer init --signing-key <key>` checks even the
first install against one of these minisign keys:

| Key | Public key |
| --- | --- |
| release | `RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B` |
| dev | `RWQAQKYQdRbOZq2c9JoqAoq1mSvGmnVih04GY8vLgxd3cg5eXlgvDlcg` |

Every change is in the
[changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).

## Licence

[MIT](LICENSE)
