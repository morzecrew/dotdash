# When a way in is blocked

What the manager does when canaries find a relay, a path or a server's name
blocked. With **Auto-apply** on, each change goes out without a Publish.

## Burnt relays

A relay is burnt when every canary's reading of it, in every group, gets
through none of its paths three times in a row. The manager then turns all its
paths off in the servers' `relay_flags` and takes it out of their `pools`.
Devices drop its links at their next refresh.

Canaries keep watching it, and one reading through brings it back. To replace
it, add a relay on a fresh address, then remove the burnt one.

The verdict also reads the relay's fleet row:

- **Row fresh, services running**: blocked on the way. Move it to a new
  address.
- **Row quiet for three hours, or services down**: probably down. Fix the
  relay first.

Limits:

- **It keeps every relay** if all would be left out at once.
- **It only reports a burnt server.** Leaving it out would cut off its relays.
- **It never judges a relay no canary watches.** Run canaries where devices
  are ([on a mobile line](../get-started/canary.md#on-a-mobile-line)).
- **It judges a relay only in groups its facts say it reaches.** One group
  failing while another works is reported as a leg down.
- **It judges a [CDN-only relay](cdn.md#the-cdns-origin-only) by its
  CDNs alone**, which its canaries [check](../operate/canary-checks.md#a-relays-cdns).

## Burnt for a pool

With canaries on different networks, such as a home line and a mobile
network, tick each canary's pools in its **Speaks for pools**.

When every canary speaking for a pool fails a relay three times in a row, only
that pool's devices lose it. The manager changes the servers' `pools` for
this. Hosts in no pool join every other pool and `held`. Devices in no pool
still get every relay. One reading through brings it back.

- The relay's paths stay on. A [blocked path](#blocked-paths) goes off for
  everyone.
- Burnt for every canary wins.
- A device in two pools gets what either gets.
- No canary can speak for a pool named `held`.

## Spare relays

A spare takes a burnt relay's place by itself. Add a relay with **Spare** on
and a canary watching it. Devices don't get it until it stands in.

When a relay burns, the first spare that isn't burnt takes its place in the
pools. Spares a canary has got through to go first. Each burnt relay takes one
spare, for as long as it stays burnt. A relay burnt for a pool takes a spare
that joins that pool alone. Its devices and devices in no pool get it.

## Blocked paths

A relay can lose one path while the others work. Its REALITY port may be cut,
mKCP dropped, or connections frozen after a few kilobytes, which a canary's
[freeze download](../operate/canary-checks.md) catches. When every canary fails one
path three times in a row while another path gets through, the manager sets
that path `off=` in the servers' `relay_flags`. Devices get the relay's other
links at their next refresh. A reading through turns the path back on.

- A path blocked on every relay that has it stays on. The canaries' network
  is more likely refusing the transport.
- A server's blocked paths are only reported.
- A CDN in front of a relay goes off on its own, as `off=cdn:<host>`
  ([CDNs](manager-cdns.md)).
- To turn a path off yourself, untick it under **Paths devices get** in the
  relay's settings. **Hello split** works the same way.

!!! warning
    The manager writes `relay_flags` whole. A flag you set on a server by hand
    lasts only until its next document.

## A name blocked by SNI

When a box blocks a server's name by SNI, its canaries see REALITY fail while
[REALITY with its hello split](../operate/canary-checks.md) gets through. After three
such readings in a row, the manager sets the server's `hello_split`. Devices
running Xray from their subscription's config split their hello from their
next refresh. Share links can't carry the split.

The split goes off once REALITY gets through again, or the split fails too.
It isn't always on, being a fingerprint of its own. For a relay's
site, its `relay_flags` line gets `split` beside `off=reality`.

## Troubleshooting

- **An offline canary burns relays**: give it a `control_url`, a site its
  network reaches without dotdash. It then stays quiet while offline.
- **A canary's readings don't count**: its clock may run more than ten minutes
  ahead, or its readings are over 90 minutes older than the other canaries'.
- **The verdict says to check the canaries' network**: every relay, or every
  relay of a pool, would be left out at once. The manager keeps them all.
- **A canary gets no document**: it runs an earlier release. Update it. Its
  readings count meanwhile, as of its first target.
- **A deleted or renamed pool's canaries count for everyone**: tick their
  pools again.
