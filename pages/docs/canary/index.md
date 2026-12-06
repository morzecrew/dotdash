# Canary

The `dotdash-canary` bundle (`ghcr.io/morzecrew/dotdash/canary`) connects to
dotdash servers and [relays](../relay/index.md) from inside the network you
worry about, as a device would. It reports which of them get through, so you
hear about a block before your users do.

## How it works

- One canary checks several **targets**.
- A target is one server or relay, checked as a device of one server group.
- A target is named `<machine>@<group>`. A server in its own group is
  `a-1@a`. A relay serving two groups is `r1@a` and `r1@b`.
- The `targets` secret holds one
  [`canary/1` line](install.md#several-targets-and-relays) per target.
- `doctor` fails only when no target gets through. It names each blocked
  target.
- The machine needs Docker, sops, age and morzer
  ([`bootstrap.sh`](../index.md#what-every-machine-needs)). It opens no port.

## With the manager

The [manager](../manager/index.md) sends a canary its `targets`. It adds a
line for each server the canary watches, and for each relay in every group it
serves that has a server.

1. Add the canary in the manager and **Publish**.
2. Let every target sync, or run `sudo morzer sync now` on each.
3. Take the canary's install ticket. Until every target has applied a
   document naming the canary, the ticket says which one it waits for.

The manager reads the canary's `facts` before every fleet publish. It drops a
relay the canaries can't get through from devices' links
([Blocking](../manager/blocking.md)). Each reading counts once, by its
`measured_at`.

With canaries on several networks, tick in each canary's settings the pools
whose devices are on its network
([Burnt for a pool](../manager/blocking.md#burnt-for-a-pool)).

Next: [install a canary](install.md).
