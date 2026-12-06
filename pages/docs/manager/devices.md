# Devices

Server groups, their devices, and the pools that limit which relays and CDN
hosts a device gets.

Devices has three tabs: **Devices**, **Pools** and **Groups**. The device
table only reads: each device with its group, its pools and where its links
stand (live, kept, after Publish, new links at Publish, stop at Publish).
Every change is a dialog, from the row's menu: **Show links…**,
**Settings…** (its group, its pools and whether it is a desktop, so no CDN
link), **Rename…**, **Move to group…**, **Pools…**, **Renew link…** (a new
id for one whose link may have leaked) and **Revoke…**. Tick devices to move,
pool or revoke them together from the bar that shows under the table; Esc
clears the selection. **Add device** asks for its name, checked as you type,
its group, its pools and Desktop. Each goes to the draft and out with
Publish.

## A device's id

A device gets its id when it is added and keeps it from then on, moved to
another group too, where it gets that group's links and subscription URL and
its old ones stop working; one revoked and added again gets a new id, so new
links. **Rename** keeps its id too, so its links and subscription URL: only
its name on the servers changes, with Publish. Until then its row shows the
new name, renamed, and what it was. A device moved stays one row too, and
says the group it is moving from; one renamed as well says its old name
beside it. Its old links keep working, and show under its links, until
Publish.

## Revoking

A device being revoked moves under **Leaving at Publish** at the table's
foot, with **Keep**, which takes the revoke back in the draft: the device
returns as live has it, with its id, so its links, its desktop and its pools
(those the draft still has). The rest of the draft stays as it is, where
**Discard** would drop every edit. Keep can't bring back a device whose
revoke is published: add it again, with a new id and new links. If the list
was out of date (the revoke taken back elsewhere, or the device gone), Keep
says so and the list shows the device as it is now.

## Showing links

**Show links…** asks for a fresh sign-in, then shows the device's
subscription URLs in a dialog of their own, one per host it enters through,
with the QR code of the one picked and a copy button on each; the URL itself
is copied, never printed. It says so while the draft changes them: each
server's of its group that applied the keys, one burnt or whose row says
down last, then each relay's. Every one serves the same
subscription. A client machine gets them all, and tries each in turn. With
subscriptions off, `client-config` on a server prints its links.

## Groups

**Groups** shows a card per server group: the relays that carry it, its
devices and the servers it reaches, and its **Direct links**. Those are the
network's setting (Settings, General) unless the group sets its own, with
**Edit…** in the card's menu: so one group's devices may reach their servers
straight while another's go through relays alone. A group whose setting the
draft changes says so until Publish. A group with no device left can be
removed from the same menu. A relay may likewise be **standby** in some of
its groups and a regular relay in the rest (its settings, on Machines).

## Pools

**Pools** limit which relays and CDN hosts a device gets: a device in a pool
gets its pools' and those in no pool, as the servers'
[`pools`](../server/devices.md#pools) takes them. Their members are picked, never
typed, in the pool's dialog (**New pool**, or **Edit** on its card): the
devices, each relay's own host, which the manager knows from the relay's
facts, so a relay shows there once its facts are read, and the
[CDNs](cdns.md), each whole, with the hosts a relay's facts report that no CDN
holds. A pool also shows the relays held from it:
[burnt for that pool](blocking.md#burnt-for-a-pool) by the canaries speaking for it.
**In no pool** lists the devices in none and the hosts every device gets.

## Leaked links

With the `device-traffic` profile on the servers and relays
([server](../server/operations.md#device-traffic), [relay](../relay/reference.md)),
their facts carry how many bytes each device has moved; a relay counts each by
its [pseudonym](../relay/gateway.md#pseudonyms), which the manager maps back. The
manager adds each device's bytes up by day, and names a device whose day
reached five times its median day and at least 2 GB, once it has 7 days to
judge by. With the `device-addresses` profile on the relays
([relay](../relay/operations.md#devices-at-several-addresses)), it names a device
at three or more addresses at once on one relay, or on two relays within 15
minutes. Each shows as a warning beside the device. Only counts reach the
manager, never an address, and renewing the device stays yours: a long call or
a big download can look the same.
