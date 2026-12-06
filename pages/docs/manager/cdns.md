# CDNs

A [CDN](../server/cdn.md) in front of a relay or a server is one of the
manager's own: what it is in front of, its kind, its hosts and a name. The
relay keeps its profiles, its door's port and its certificates; from 0.28 it
takes its SNI names and its door's edge addresses from its CDNs here. The
manager tells devices which CDNs lead to it. The manager's API holds them (`/api/cdns`):
listed with their state, added, edited, moved to another machine, paused and
deleted, each change in the draft until Publish.

## The CDNs page

**CDNs**, under Network, lists them, the failing first: each one's kind, what
it is in front of, its hosts, its share through over the last day as a
sparkline against its line, its last reading and its pools. As on Machines,
**Needs you** keeps the ones asking for something (down, off, under their
line, or not checked for a reason you can fix: no canary watches the
machine, or it reports no CDN path and wants an update), and the filter
finds one by its name or any of its hosts. Below, **Not in a CDN yet** lists
the hosts relays report that no CDN holds, each with **Make it a CDN**. **Add a CDN** asks its kind, what it is in front of (a
door, a relay only; a relay before 0.29 on a borrowed site can't take one,
and says so), an optional name and its hosts, a door's edge addresses, a door's
gateway path and a host's XHTTP extra behind a disclosure. It then shows the
CDN's checklist, with the commands to run on the relay, ready to copy. A
CDN's page is laid out as a machine's: its figures, then **Overview** with
its hosts (a door's port and the addresses it answers below them) and each
canary's newest reading, and **History** with a card per host, its share
through, its change and its trend, each opening the chart of every host over
24 h, 7 d or 30 d, as every canary or one read them, its line dashed. It has
**Settings** (its name, hosts, a door's edge addresses and own line) and
**Actions**: its checklist, Move, Pause or Resume, and Delete, each saying
what happens before it does. While planned or in trial, a **Setup** card
atop its Overview ticks each step as the manager sees it done: in the draft,
published, carried by its machine, read through by a canary. A relay's or a server's Overview lists
its CDNs, each opening its page.

## How it works

- **Its kind.** HTTPS: the CDN fetches the machine's site, a relay's or a
  server's. Door: it fetches a relay's
  [plain-HTTP door](../server/cdn.md#a-cdn-that-fetches-in-plain-http), and a
  host may carry the path its shared name needs after it. That path is
  often a token: Apply, the deployments and the machines' pages never show
  it, and a CDN's read says only that a host has one. In the dialogs it is a
  write-only row under the host's disclosure, **Set…** or **Change…**, and
  dropping it there takes effect at Save. A host given none keeps the path
  the relay reports for it.
- **Its name**, optional and unique ignoring case: 1 to 32 letters, digits,
  spaces, dots, underscores and dashes. The manager shows it wherever it
  shows the host, which stays in the tooltip; one without a name goes by its
  domain, `example.net` for `q0.edge.example.net`. Servers of 0.28 and later
  also title their devices' links through it by that name (`cdn_names`):
  every device's app shows it, so pick one that says nothing of the CDN's
  provider or the account. Older servers get no `cdn_names`.
- **What devices get.** The servers' line for a relay carries the hosts its
  CDNs hold, each where its kind puts it, and the hosts its facts report that
  no CDN holds, as the relay says them, so nothing changes until a CDN holds
  them. A host one relay's CDN holds leaves any other relay's line. A
  server's `cdn_hosts` are its CDNs' hosts. A relay's `cdn_only`, in its
  settings, overrides the relay's own, and never stands with no CDN left.
- **A relay's SNI names and door**, on 0.28 and later. Publish sets the
  relay's `cdn_hosts`, the names its site completes TLS for, to its HTTPS
  CDNs' hosts, paused ones too (`none` with none), and its `http_origin_from`
  to its door CDNs' **Edge addresses**, one per line or `any`: every door
  CDN's together, `any` if one says it. A door CDN with none leaves the
  relay's own. The relay's Caddy restarts for a moment when either changes,
  and refuses to start on a value it can't use, so the change is undone. The
  CDN publishes its edge addresses, and they change: set them again when it
  lists new ones. A door CDN's page shows the port and the addresses the door
  answers as the relay reports them, what Publish sets in the tooltip where
  they differ. An older relay keeps both its own, and the field is disabled.
  A host such a relay reports that no HTTPS CDN holds leaves its SNI names at
  the next Publish: make it a CDN first.
  On 0.29 and later Publish sets its `http_origin_host` too, to its door
  CDNs' hosts, each with its path (the relay's, where the CDN has none), and
  its `cdn_only` as its settings say, so a host you take out of a CDN leaves
  the relay's line and the servers' links at once, and a door host no CDN
  holds leaves at the next Publish. On the relay, `config set` of any
  then refuses, naming the authority; `--force` changes it there until the
  next document sets it back
  ([morzer](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/#changing-a-managed-value-on-the-machine)).
- **A host new to its relay**, one the relay never reported, goes out once
  the relay's facts carry its CDN path (which a relay before 0.29 on a
  borrowed site never does),
  and stays off devices' links (`off=cdn:<host>`) until one of its canaries
  reads it through once. A host the relay already reported has no trial.
- **Paused**, a relay's CDN goes off devices' links (`off=cdn:<host>`) at
  Publish and is still checked; a server's leaves its `cdn_hosts` and the
  pools. Resumed, it's back at the next Publish.
- **Pools** take a CDN whole: the servers' `pools` get its hosts.
- **Its extra**, the XHTTP settings a host takes (`cdn_extra`), is the
  host's. The network's `cdn_extra` (Settings, Advanced) keeps the hosts no
  CDN holds.
- **Its state** is its worst host's, as what is live stands: planned (not
  out yet), in trial, through or below its line over the last day, off (its
  canaries find it blocked), paused, not checked (no canary watches its
  machine, it has a `cdn_extra`, which canaries don't carry, the relay
  reports no CDN path, or the server is older than 0.28), or its origin
  down. Its line is its own, else the default CDN line (Settings, General).
  Its readings are its hosts', whatever it was in front of then, so a CDN
  moved keeps its history.
- **Checks** says, under *Each CDN is set up and checked*, of a door CDN on
  a relay whose facts show no door, a host missing from the relay's SNI names
  (have the CDN send the relay's domain, or add the host to the relay's
  `cdn_hosts`; on 0.28, until the relay applies its document), a host a
  relay of 0.28 reports that no CDN holds, which the next Publish drops from
  its SNI names, a host waiting for the relay's CDN path, a CDN no canary
  watches, and a `cdn_only` relay with no CDN.
- **Its checklist** says, from its machine's facts, the origin to give the
  CDN, a door's port, whether it's on and the addresses it lets in, the
  XHTTP settings to give the CDN, whether each host is among the relay's SNI
  names, and the check a server runs through it. On a relay of 0.28 it runs
  neither `cdn_hosts` nor `http_origin_from`: Publish sets them, and a door
  CDN with no edge addresses is asked for them in its Settings. On 0.29 it
  runs no `http_origin_host` either. The door's
  profile stays a step on the relay, once. The server's check:
  `sudo morzer task run cdn-check --output`. It carries the relay's CDN
  path, so it needs a sign-in in the last 10 minutes.
- **Telegram alerts** name a CDN by its name, an unnamed one "a CDN".
- **On Topology**, **Show** › **CDNs** draws each beside its machine, a
  relay's on the devices' side: a small pill with its name and share through,
  on a solid line for HTTPS and a dashed one for a door, faded while paused.
  Selecting one shows its figures, its hosts and what it is in front of, with
  **Open CDN** for its page; **Find** takes a CDN's name or host.

## CDNs from before 0.28

The first start of 0.28 makes them from the roster, by the facts kept for
its relays:

- each of a server's CDN hosts, an unnamed HTTPS CDN of it;
- each host a relay's facts report, a CDN of that one host, named as the
  relay's **CDN names** named it, else unnamed, its kind as the facts report
  the host: in `cdn_hosts`, HTTPS; in `http_origin_host`, a door, whose edge
  addresses are those the door answers (`any` or the list; none where it
  answers no one). A host two relays' facts report, or one reports both ways,
  stays out, its name too: give it to a new CDN. A name with other characters
  gets dashes for them (`door/a` becomes `door-a`), and one taken already a
  number. A host a relay reports later stays under **Not in a CDN yet**;
- a host's `cdn_extra`, its place in pools and a relay's `off=cdn:<host>`,
  its CDN's: its extra, the CDN in the pool, the CDN paused.

Its first Publish sends what 0.27 did, but `cdn_names` to servers of 0.28,
whose devices' links then show the names those relays' **CDN names** gave,
which before stayed in the manager: rename any that says too much before
you publish. Relays of 0.28 get their `cdn_hosts` and `http_origin_from` as
they had them. The relay's **CDN names** and the server's **CDN hosts** leave
their settings.
