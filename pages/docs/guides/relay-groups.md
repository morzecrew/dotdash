# One relay, several groups

Every relay carries each device to that device's own server group, and to no
other. Groups are unrelated sets of servers, each with its own keys, devices
and exit: `a` and `b` below.

## How a device finds its group

- **By its id.** Every minute, the relay fetches each group's device list
  through its tunnel to that group. The list names each device by its
  [pseudonym](#pseudonyms). The relay sends it to that group's servers alone.
- **By its subscription,** `https://<relay>/<token>`. The relay routes it by
  the token's first 12 hex characters. It never holds a whole token.
- **With no restart.** Devices added or deleted on a server reach the relay
  within a minute, or the relay's `gateway_interval`.

## Isolation

Three routing rules fail closed:

- the default way out is a blackhole;
- a group whose servers are all down falls back to its own first server, not
  another group's;
- the last rule blocks whatever no other rule took.

With `b`'s servers down, `b`'s devices get nothing. They never reach `a`'s
servers or exit. An id or subscription prefix that two groups list is dropped
from both. `servers` names what was dropped.

## Health per group

morzer's health check covers only the relay's machinery. It passes when Xray
runs on the `servers` and `via` it was given, and its agent reached Xray in
the last two minutes. An idle relay, or one whose groups are all down, is
healthy.

Each group has its own state:

| State | When | Its devices get |
| --- | --- | --- |
| `starting` | since the relay started, before its first round | nothing |
| `live` | one of its servers serves the relay its list | through the relay |
| `down` | none answers | nothing, kept from its last list |
| `refused` | a server answers that it has no list for this relay | nothing: its list is dropped |

`refused` means this relay's line is not in that server's `relays`, or the
relay's `servers` line for the group is out of date.

The state shows in:

- the `servers` task;
- the facts, under `groups`;
- the log, as `gateway: group b down: …`;
- the `metrics` profile's `dotdash_group_live{group}`,
  `dotdash_group_devices{group}` and `dotdash_group_list_age_seconds{group}`.

morzer's `notify` fires only on a failed health check. Alert on
`dotdash_group_live == 0` for a group.

A canary checks a relay once per group. If `r1@a` passes, `r1@b` fails and
`servers` says `b down`, the relay is fine and `b` is down.

## Pseudonyms

A relay never learns a device's name. Servers list each device by a
pseudonym: the first 12 hex characters of
`sha256("<relay_seed>:device:<name>")`. Relays never get `relay_seed`. The
relay's facts, `servers` task and log show `3f9a1c2b4d5e@b`, not
`alice-phone@b`.

The [manager](../get-started/devices.md#leaked-links) maps them back. By hand, on
any server of the group:

```sh
sudo morzer task run device-pseudonyms --output                   # every device: <pseudonym> <name>
sudo morzer task run device-pseudonyms --output -- 3f9a1c2b4d5e   # one, by pseudonym or name
```

- A device with no name shows as the first 8 hex characters of its id's
  SHA-256.
- A new `relay_seed` gives every device a new pseudonym and a new
  [id at relays](#ids-at-relays). It also cuts off every relay.

## Ids at relays

A device reaches relays by an id of its own there, derived from its id and
`relay_seed`. Its links through relays carry it, and the relays' lists hold
it. No server accepts it, so a relay's list gets nobody onto a server.

## What a seized relay gives away

- every group's `server/1` line, each a way into that group's servers and
  exit;
- the relay's keys;
- while it runs, every group's device [ids at relays](#ids-at-relays),
  which no server accepts, and pseudonyms, but not names;
- the ids of relays that go through it (`via=`);
- the subscription of every device that fetches it through the relay, with
  the device's ids, which its servers accept directly, and its subscription
  token, which fetches it again. The relay could serve a device other links.
  A dotdash client refuses a subscription with any outbound but VLESS,
  Hysteria2 and its DNS one, so not one that sends traffic straight out.
  With [signed subscriptions](devices.md#signed-subscriptions), it takes
  only what its servers signed, so none the relay changed, swapped or
  replayed. Another app takes whatever the relay serves;
- every SSH login's source address, unless you use a jump host
  ([What every machine needs](../get-started/index.md#what-every-machine-needs));
- under `cert_issuer=acme-dns`, the wildcard key over its parent
  ([Hysteria2](../reference/relay.md#hysteria2)).

To cut it off:

1. Delete its line from each server's `relays`.
2. Delete the lines of relays that went through it too, or give each a new
   `nonce` and line ([Keys](../operate/relay.md#keys)).
3. For the devices that fetched through it, give each a new id
   ([Revoking a device](devices.md#revoking-a-device), then add it again),
   and run `sudo morzer secret rotate subscription_key` on their servers,
   which moves every subscription URL.

A new `relay_seed` on a group cuts off every relay of that group.

## Troubleshooting

- **Every device's connections drop at once:** a device was deleted while
  connected. That restarts the relay's Xray. Each device's next try fails
  once.
- **A device can't use the relay:** two groups list its id or subscription
  prefix. It fetches from its server or another relay instead.

## Upgrading from 0.18 { #moving-from-018 }

Servers no longer read 0.18 relay lines. A fleet still at 0.18 updates to
0.20 first and moves its relays to `relay/1` lines there, as
[0.20's Moving from 0.18](https://github.com/morzecrew/dotdash/blob/v0.20.0/pages/docs/relay/gateway.md#moving-from-018)
says. Then it goes on.
