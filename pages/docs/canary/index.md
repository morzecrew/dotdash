# Canary

The `dotdash-canary` bundle (`ghcr.io/morzecrew/dotdash/canary`) runs on a
machine inside the network you worry about. It connects to dotdash servers
and [relays](../relay/index.md) as a device would. Its facts say which of
them it gets through to, for a [manager](#with-the-manager) to judge, and it
fails `doctor` when it gets through to none: you hear about a block before
your users do. One target blocked while others get through is what it
watches for, not a fault of its own: it installs, updates and passes its
health check all the same, and `doctor` names the blocked one. It
needs Docker, sops, age and morzer
([`bootstrap.sh`](../index.md#what-every-machine-needs)), and no open port.

One canary checks several **targets**. A target is one server or relay,
checked as a device of one server group, and named `<machine>@<group>`: a
server in its own group, `a-1@a`, a relay in each group it serves,
`r1@a` and `r1@b`. The `targets` secret holds a `canary/1` line for each.

## With the manager

A canary that follows the [manager](../manager/index.md) gets its `targets` from
it: a line for each server it watches, in its group, and for each relay in
every group it serves that has a server, by an id of the canary's own in
each. Each target knows that id only from a document of its own, so the
manager makes the canary's install ticket once every target has applied one
naming it: Publish after adding the canary, and let them sync (or
`sudo morzer sync now` on them). Until then the ticket says which one it
waits for. Before every fleet publish its `facts` give the manager the probe's
latest reading of each target, whether its transports get through, and the
manager leaves a relay its canaries can't get through out of devices' links.
A reading counts once, by its `measured_at`, however often it is published. A canary that speaks for
device pools, the ones on its network, judges for them too: a relay only it
and the other canaries of those pools can't get through leaves those pools'
devices alone ([per pool](../manager/blocking.md#burnt-for-a-pool)).

A canary set up before targets checked one server or relay, by `dotdash_*`
settings and profiles that are gone. Update the manager first. Then, on each
canary, set `targets` before updating it by hand, from `canary-config` or
`relay-entry`, or the line the manager would give it, since its health check
fails with none; its `dotdash_*` settings go with the update. Going back is a
restore of its pre-update backup, not `morzer rollback`.

## In this section

- [Install](install.md): one target, then several, relays among them, and
  where to run a canary.
- [What it checks](checks.md): each round's checks, what they cost, and what
  `facts` reports.
- [Reference](reference.md): parameters, secrets and tasks.
