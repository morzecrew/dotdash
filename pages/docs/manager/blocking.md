# When a way in is blocked

What the manager does by itself when canaries find a relay, one of its paths,
or a server's name blocked, and what it only reports.

## Burnt relays

Before every fleet publish, each minute, each canary reports whether each
path to each of its targets gets through: a server it watches, or a relay it
watches in one group. A relay's readings are those of it in every group.
When every canary's every reading of a relay got through none of its paths
three readings in a row, the manager takes every path of that relay off in
the servers' `relay_flags`, and the relay out of their `pools`, and says so.
It stays in their `relays`: out of them, the servers would no longer know its
id, and its canaries could never get through it again. A reading counts
only beside the newest of the other canaries watching the same relay within
90 minutes, so a canary gone quiet can't hold the relay up with an old
success.

Devices stop getting its links at their next subscription refresh. The relay
keeps its own document and its canaries keep watching it, so a single reading
that gets through brings it back. To replace it, add a relay on a fresh
address, then remove the burnt one.

The verdict also says what the relay's own fleet row says of it. A relay whose
row is fresh and whose services all run is blocked on the way, and a new
address is the fix. One whose row has gone quiet for three hours, or whose
services aren't all running, is likelier down than blocked: the verdict says
to fix it first.

- **A canary whose own network is down says nothing**, given a `control_url`:
  a site its network reaches without dotdash. Without one, an offline canary
  looks like a burnt relay.
- **A canary's clock may run ahead by ten minutes.** A reading stamped further
  ahead doesn't count.
- **Every relay at once is kept.** If every relay would be left out at once,
  the manager keeps them all and says to check the canaries' network.
- **A burnt server is only reported.** Relays reach the servers, so leaving one
  out would cut them off.
- **A relay no canary watches is never judged.** Run canaries where devices
  are: [on a mobile line](../canary/install.md#on-a-mobile-line).
- **A group a relay reaches no server of says nothing of the relay.** While
  its own facts don't say it reaches a group, its canaries' readings there
  neither burn it nor take a path off; the verdicts say so. One group failing while another
  gets through, with the relay saying it reaches both, is reported only: its
  leg to that group's servers is down.
- **A canary of an earlier release gets no document** from this manager, which
  sends a `targets` secret it would refuse, and says to update it. Its readings
  count meanwhile, as of its first target.
- **A [CDN-only relay](../server/cdn.md#the-cdns-origin-only) is judged by its
  CDNs alone**, which its canaries [check](../canary/checks.md#a-relays-cdns).

## Burnt for a pool

One verdict per relay suits one canary network. With canaries on two, a home
line and a mobile network say, tick in each canary's settings the pools whose
devices are on its network. Every canary still counts toward the verdict
above; one with pools also counts, apart, toward each of its pools'. When
every canary speaking for a pool got through none of a relay's paths three
readings in a row, while the relay isn't burnt for every canary, the devices
in that pool stop getting it, and no one else's change. The manager does it
through the servers' `pools` alone:

- the relay's hosts leave the pool;
- where they were in no pool, so every device got them, they join every other
  pool, and `held`, a pool of hosts alone, so they are no longer in no pool
  for this one; devices in no pool still get every relay.

A reading of the pool's canaries that gets through brings it back for them.

- **Its paths stay on**, as `relay_flags` has no `off=` per pool: a path
  [blocked](#blocked-paths) is taken off for every device.
- **Burnt for every canary wins**: the relay is burnt as above, whatever its
  pools' canaries say.
- **Every relay a pool's devices get at once is kept**, and the verdict says
  to check the network of that pool's canaries; with one relay, that leaving
  it out gains them nothing.
- **A device in two pools gets what either of them gets.**
- **A pool deleted, or renamed, leaves its canaries**, which count for every
  device again. No canary can speak for a pool named `held`.

## Spare relays

A spare takes a burnt relay's place by itself. Add a relay with `spare` on and
a canary watching it. It gets its document and runs like any relay, but
devices don't get it: every path of it is off in the servers' `relay_flags`,
and it is out of their `pools`. When a relay burns, the first spare that isn't
burnt itself stands in for it, taking its place in the pools; spares a canary
has got through to go first. A spare stands in only while the relay it
replaces is burnt, and each burnt relay takes one.

A relay [burnt for a pool](#burnt-for-a-pool) takes one of the spares left,
which that pool's canaries don't find burnt too. It joins that pool alone and
its paths come on: the pool's devices get it, and those in no pool, while
other pools' don't, as it is listed in one.

## Blocked paths

Short of burnt, a relay can lose one path while its others get through: its
REALITY port cut while XHTTP through its own site still answers, mKCP dropped,
or one path's connections frozen after their first few kilobytes, which a
canary's [freeze download](../canary/checks.md) catches. When every
canary watching a relay got through none of its readings on one path three
times in a row, and another path got through, the manager puts that path in
the servers' `relay_flags` as `off=`, by the relay's name. Devices then get
its other links at their next refresh, and a reading where the path gets
through again takes it off.

- **A path blocked on every relay that has it is kept**, as that is likelier
  the canaries' network refusing the transport.
- **A server's blocked paths are only reported.**
- **A CDN in front of a relay goes off alone**, as `off=cdn:<host>`, as a
  host new to its relay does until a canary reads it through, and a paused
  CDN's ([CDNs](cdns.md)).
- **A path you take off yourself** goes in the relay's own `off`, and `split`
  likewise, on Machines: the manager writes `relay_flags` whole, so a flag set
  on a server by hand lasts only until its next document.

## A name blocked by SNI

A box can block a server's name by the SNI in each ClientHello, reading one TLS
record at a time. Its canaries see REALITY fail while
[REALITY with its hello split](../canary/checks.md) into small TLS
records gets through. After three readings like that in a row, the manager
sets the server's `hello_split`: devices running Xray from their
subscription's config split their REALITY hello to it from their next
refresh, while share links can't carry the split. It goes off once REALITY
gets through again, or once the split fails too. It isn't always on, as the
split hello is a fingerprint of its own. A relay's canaries can find the same
of its site's name: its `relay_flags` line then gets `split` beside
`off=reality`.
