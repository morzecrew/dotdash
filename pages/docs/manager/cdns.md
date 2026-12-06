# CDNs

The manager holds each [CDN](../server/cdn.md) in front of a relay or server:
what it fronts, its kind, its hosts and an optional name. From them it writes
devices' CDN links and the relay's SNI names and door addresses. The relay
keeps its profiles, door port and certificates. Every change goes to the draft
until Publish.

## The CDNs page

**CDNs**, under Network, lists every CDN, failing ones first, with its share
through over the last day. **Needs you** filters the ones that need action.
**Not in a CDN yet** lists hosts relays report that no CDN holds, each with
**Make it a CDN**.

A CDN's page has an **Overview** (hosts, a door's port and addresses, each
canary's newest reading) and a **History** of each host's share through. Its
**Settings** hold its name, hosts, edge addresses and line. Its **Actions**
are its checklist, **Move to another machine**, **Take off devices' links**,
**Give devices its links again** and **Delete**.

## Adding a CDN

1. **Add a CDN**: its kind, what it fronts, a name and its hosts. A door
   fronts a relay only. Edge addresses, a gateway path and XHTTP extra sit
   behind a disclosure.
2. Run the commands its checklist shows on the relay.
3. **Apply**, then **Publish**.

A **Setup** card on its Overview ticks each step: in the draft, published,
carried by its machine, read through by a canary.

## Kinds and names

- **HTTPS · site** fetches the machine's own site.
- **HTTP · door** fetches a relay's
  [plain-HTTP door](../server/cdn.md#a-cdn-that-fetches-in-plain-http). A host
  may carry a write-only **Gateway path**. Without one, it keeps the path the
  relay reports.

A name is optional, unique ignoring case, and 1 to 32 letters, digits, spaces,
dots, underscores and dashes. Unnamed, a CDN goes by its domain: `example.net`
for `q0.edge.example.net`.

!!! warning
    Every device's app shows the CDN's name in its link titles (`cdn_names`).
    Pick a name that says nothing of the provider or the account.

## What devices get

- A relay's line carries its CDNs' hosts, and any host it reports that no CDN
  holds yet.
- A host one relay's CDN holds leaves every other relay's line.
- A server's `cdn_hosts` are its CDNs' hosts.
- **CDN links only** (`cdn_only`) in the manager overrides the relay's own.
  With no CDN left, devices get the relay's own paths again.
- Pools take a CDN whole.
- Set a host's XHTTP extra on its CDN. **CDN extra**, under Settings,
  **Advanced**, covers hosts no CDN holds.

## What Publish sets on a relay

| Relay parameter | Set to |
|---|---|
| `cdn_hosts` | its HTTPS CDNs' hosts, paused ones too; `none` with none |
| `http_origin_from` | its door CDNs' **Edge addresses** (one per line, or `any`); left as is when none are set |
| `http_origin_host` | its door CDNs' hosts, each with its path |
| `cdn_only` | its setting in the manager |

- On the relay, `config set` of these refuses. `--force` lasts until the next
  document ([morzer](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/#changing-a-managed-value-on-the-machine)).
- A reported host no CDN holds leaves the relay at the next Publish. Make it a
  CDN first.
- The relay's Caddy restarts for a moment when `cdn_hosts` or
  `http_origin_from` changes.
- CDNs change their edge addresses. Update them when the CDN lists new ones.

## Trial, pause and state

A new host stays off devices' links (`off=cdn:<host>`) until a canary reads
through it once. A paused CDN goes off devices' links at Publish and is still
checked.

| State | Meaning |
|---|---|
| planned | not out yet |
| in trial | off devices' links until a canary reads through it once |
| through, or under its line | its share through over the last day |
| off | its canaries find it blocked |
| paused | devices don't get it |
| not checked | no canary watches its machine, it has a `cdn_extra`, or the relay reports no CDN path |
| origin down | the machine behind it is burnt or down |

A CDN's state is its worst host's. Its line is its own, else the **Default CDN
line** (Settings, **General**). A moved CDN keeps its history.

## Checklist and checks

The checklist shows the origin and XHTTP settings to give the CDN, a door's
port and allowed addresses, and the server's check. The door's profile is a
one-time step on the relay. Showing the check needs a sign-in in the last 10
minutes:

```sh
sudo morzer task run cdn-check --output
```

**Checks**, under *Each CDN is set up and checked*, flags door CDNs on relays
with no door, hosts missing from SNI names, hosts the next Publish drops,
hosts waiting for a CDN path, CDNs no canary watches, and `cdn_only` relays
with no CDN.

On **Topology**, **Show** › **CDNs** draws each CDN beside its machine.
**Find** takes a CDN's name or host.

## Troubleshooting

- **A host is missing from the relay's SNI names**: have the CDN send the
  relay's domain, or wait for the relay to apply its document.
- **A host stays planned**: the relay's facts don't carry its CDN path yet.
- **The relay's Caddy rejects a value**: the change is undone. Fix the edge
  addresses or hosts.

## Upgrading

- **Relay before 0.28**: keeps its own `cdn_hosts` and `http_origin_from`. Its
  checklist runs them.
- **Relay of 0.28**: doesn't take `http_origin_host` or `cdn_only`. Its
  checklist runs `http_origin_host`.
- **Relay before 0.29 on a borrowed site**: can't take a CDN.
- **Server before 0.28**: gets no `cdn_names`. Its CDNs read as not checked.

The first start of a 0.28 or later manager turns known CDN hosts into CDNs:

- a server's CDN hosts become unnamed HTTPS CDNs;
- each host a relay reports becomes a one-host CDN, named by the relay's **CDN
  names**. Characters a name can't take become dashes (`door/a` → `door-a`);
- a host reported twice stays under **Not in a CDN yet**;
- `cdn_extra`, pools and `off=cdn:<host>` move to the CDN.

!!! warning
    The first Publish after that shows these names in devices' links. Rename
    any that says too much before you publish.
