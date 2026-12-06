# One relay, several server groups

Every relay is a gateway: it carries each device on to that device's own
server group, and to no other. A relay with one line in `servers` and one
with five run the same way. Groups are unrelated networks of servers, each
with its own keys, devices and exit: `a` and `b` below.

## How a device finds its group

- **Its id.** Each group's servers serve the relay a list of their devices,
  which the relay fetches through its own tunnel to that group every
  minute, at an internal name only relays may ask for. The list names each
  device by its [pseudonym](#pseudonyms), never its name, and the relay names
  it `<pseudonym>@<group>` and sends it to that group's servers alone.
- **Its subscription.** A device keeps its URL, `https://<relay>/<token>`.
  The relay's site routes it by the token's first 12 hex characters, which
  the device's group lists with each device, and the group's server serves
  it. The relay never holds a whole token: a seized relay can fetch only the
  subscriptions devices ask it for, as before.
- **No restart.** A device added or deleted on its server reaches the relay
  within a minute, through Xray's API. One exception: a device deleted while
  it is connected restarts the relay's Xray, which alone cuts a connection
  already open. Every device's connections then drop, and each device's first
  try after it fails once.

## Isolation

The relay's routing comes from its image, not a template, and three of its
rules fail closed:

- the default way out is a blackhole;
- a group whose servers are all down, or not reached yet after a start,
  falls back to its own first server, never to another group's;
- the last rule blocks whatever no other rule took.

So with `b`'s servers down, `b`'s devices and subscriptions get nothing,
and never reach `a`'s servers or exit. A device can't ask any server for its
internal names through the relay either.

An id that two groups list, which Xray would take for one device, is dropped
from both, as is a subscription prefix two groups share: that device
fetches from its server or another relay. `servers` names what was dropped.

## Health per group

morzer's health check says only that the relay's own machinery works: Xray
runs on the `servers` and `via` it was given, and its agent reached Xray in
the last two minutes. An idle relay, or one whose groups are all down, is
healthy, and a `servers` line a server doesn't take yet rolls nothing back.

Each group has a state of its own:

| State | When | Its devices get |
| --- | --- | --- |
| `starting` | since the relay started, before its first round | nothing |
| `live` | one of its servers serves the relay its list | through the relay |
| `down` | none answers | nothing, kept from its last list |
| `refused` | a server answers that it has no list for this relay | nothing: its list is dropped |

`refused` means this relay's line is not in that server's `relays`, or the
relay's `servers` line for the group is out of date. The state is in the
`servers` task, in the facts under `groups`, in the log
(`gateway: group b down: …`), and under the `metrics` profile in
`dotdash_group_live{group}`, `dotdash_group_devices{group}` and
`dotdash_group_list_age_seconds{group}`. morzer's `notify` fires only on a
failed health check, so alert on `dotdash_group_live == 0` for a group.

A canary checks a relay as a device of one group, a target per group: each
verdict covers the relay's entry from the device's network and that one group
behind it. `r1@a` passing while `r1@b` fails and `servers` says `b down`
means the entry is fine and `b` is down.

## Pseudonyms

A relay never learns a device's name. Its group's servers name each device
in the list by a pseudonym: the first 12 hex characters of
`sha256("<relay_seed>:device:<name>")`. Without the group's `relay_seed`,
which relays never get, the pseudonym can't be turned back into the name.
So the relay's facts, its `servers` task and its log show
`3f9a1c2b4d5e@b`, not `alice-phone@b`. The
[manager](../manager/devices.md#leaked-links) maps them back. By hand,
on any server of the group:

```sh
sudo morzer task run device-pseudonyms --output                   # every device: <pseudonym> <name>
sudo morzer task run device-pseudonyms --output -- 3f9a1c2b4d5e   # one, by pseudonym or name
```

A device with no name has no pseudonym. The relay names it by the first 8
hex characters of its id's SHA-256. A new `relay_seed` gives every device a
new pseudonym, and cuts off every relay anyway. Servers named devices by
name before: the first list a relay gets once its servers update renames
every device, which restarts the relay's Xray once if one is connected.
Every connection through it then drops, as on an update.

## Through another relay

`via` works per group with no special case. Relay X lists relay Y's line in
its `via` secret; for each group, X reaches Y with its own id there, and Y
lets it in because that group's list for Y holds X's id, which it does only
while that group's servers have `X via=Y` in `relay_flags`. No list holds
another relay's id otherwise. A group Y doesn't serve, or whose servers lack
the flag, is refused at Y, and X shows it `down`.

## What a seized relay gives away

Every group's `server/1` line, each a way into that group's servers and exit;
the relay's keys; and, while it runs, every group's device ids and
[pseudonyms](#pseudonyms), which it holds in memory alone, but not their
names, and the ids of the relays that go through it (`via=`), but no other
relay's. The `servers` secret is on disk, encrypted to the
machine's own identity on the same disk. Its logs hold every SSH login's
source address, unless you come in through a jump host
([What every machine needs](../index.md#what-every-machine-needs)). Delete the relay's line from each
server's `relays` to cut it off. The ids of relays that went through it
would still let its taker in: delete their lines too, or give each a new
`nonce` and line ([Keys](operations.md#keys)). A new `relay_seed` on a group
cuts off every relay of that group.

Under `cert_issuer=acme-dns` it also holds the key of the wildcard over its
parent, valid for every other relay under it until it expires. Placed in the
path, its taker can pass for those relays on Hysteria2 and read the
destinations of devices that use it there, and their passwords on that relay,
which open nothing else; REALITY and XHTTP check keys of each relay's own. A
relay under [`hysteria2_cert=own`](reference.md#profiles) is out of it:
devices pin its own certificate.

## Moving from 0.18

From 0.21 a server no longer reads the relay lines of 0.18, so it can't
serve a relay of 0.18: `client-config` refuses such a line, and the `lists`
health check fails while `relays` holds one. A fleet still at 0.18 updates
to 0.20 first, moves its relays to `relay/1` lines there, as
[0.20's Moving from 0.18](https://github.com/morzecrew/dotdash/blob/v0.20.0/pages/docs/relay/gateway.md#moving-from-018)
says, and only then goes on to 0.21.
