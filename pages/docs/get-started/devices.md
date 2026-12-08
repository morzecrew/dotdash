# Add devices

**Devices** holds server groups, their devices, and pools, in three tabs:
**Devices**, **Pools** and **Groups**. Every change goes to the draft and out
with Publish.

## The device table

Each row shows a device's group, pools and link state: **Live**, **Kept**,
**After Publish**, **New links at Publish** or **Stop at Publish**.

**Add device** asks for a name, a group, pools and **Desktop**. A desktop gets
no CDN links. The row's menu has **Show links…**, **Edit…**, **Renew
link…** and **Revoke…**. **Edit…** holds its name, group, pools and
**Desktop**. To act on several devices together, press **Select** beside the
filters, tick them and pick an action in the bar; **Done** goes back.

## A device's id

A device keeps its id, links and subscription URL for life.

- **Renamed**: only its name on the servers changes, at Publish.
- **Moved**: it gets the new group's links and subscription URL at Publish.
  The old ones stop working. A group that holds a device of the same name
  can't be picked.
- **Renew link…**: a new id and new links, for a link that may have leaked.
- **Revoked and added again**: a new id and new links.

Old links keep working until Publish.

## Revoking

A device being revoked shows under **Leaving at Publish**. **Keep** takes the
revoke back and leaves the rest of the draft alone. After Publish, add the
device again instead. It gets a new id and new links.

## Showing links

**Show links…** asks you to sign in again. It shows one subscription URL per
server of the group, then one per relay, each named by its server or relay,
with a copy button and a QR code. All serve the same subscription. With subscriptions off, run
`client-config` on a server.

## Groups

**Groups** shows a card per server group: its relays, devices, servers and
**Direct links**. A group follows the network's setting (Settings,
**General**) unless **Edit…** in its card's menu sets its own. The same menu
removes a group with no devices.

To make a relay **Standby** in some groups only, set it in the relay's
settings on Machines.

## Pools

A device in a pool gets its pools' relays and CDN hosts, plus those in no
pool. A device in no pool gets everything. See the servers'
[`pools`](../guides/devices.md#pools).

**New pool**, or **Edit** on a pool's card, picks members:

- devices;
- relays, once their facts are read;
- [CDNs](../guides/manager-cdns.md), and hosts relays report that no CDN holds.

A pool's card lists the relays
[burnt for that pool](../guides/blocked.md#burnt-for-a-pool).

## Leaked links

The manager warns beside a device whose link may have leaked. A long call or
a big download can look the same, so renewing stays your call. Only counts
reach the manager, never addresses.

- **Traffic** (`device-traffic` profile on
  [servers](../operate/server.md#device-traffic) and
  [relays](../reference/relay.md)): a day at five times the device's median
  and at least 2 GB, after 7 days of data. Relays count devices by
  [pseudonym](../guides/relay-groups.md#pseudonyms).
- **Addresses** (`device-addresses` profile on
  [relays](../operate/relay.md#devices-at-several-addresses)): three or more
  addresses at once on one relay, or two relays within 15 minutes.
