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
| **[dotdash](get-started/server.md)** | outside the restricted network | Xray REALITY on 443 behind a cover site |
| **[dotdash-relay](get-started/relay.md)** | inside it | carries devices to their servers when only some addresses get through |
| **[dotdash-client](get-started/client.md)** | on your computers: Linux, a Mac or Windows | sends a proxy port or the whole machine through dotdash, and on Linux a LAN |
| **[dotdash-canary](get-started/canary.md)** | inside it | connects like a device and alerts when blocked |
| **[dotdash-manager](get-started/manager.md)** | on your machine, a server or a VM | runs the network from a web UI |

Cover apps and an acme-dns server come from
[dotdash-utils](https://morzecrew.github.io/dotdash-utils/).

## Where to start

- **Every machine:** [what it needs](get-started/index.md#what-every-machine-needs).
- **One machine:** [add a server](get-started/server.md). Its tasks print the
  relay, client and canary setup.
- **Several machines:** [run the manager](get-started/manager.md). Its
  tickets install or take over each machine.
- **Your own computer:** [install a client](get-started/client.md), on Linux,
  a Mac or Windows.
- **Before restrictions start:**
  [keep more than one way in](get-started/index.md#keep-more-than-one-way-in).

## Signing keys { #releases }

`morzer init` prints and trusts a bundle's signing key, and later releases
must match it. To check the first release too, compare the printed key with
these minisign keys, or pass one to `morzer init --signing-key`.

| Key | Signs | Public key |
| --- | --- | --- |
| release | `:stable`, `:X.Y.Z` | `RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B` |
| dev | `:main` | `RWQAQKYQdRbOZq2c9JoqAoq1mSvGmnVih04GY8vLgxd3cg5eXlgvDlcg` |
