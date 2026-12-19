# Monitoring

What the manager shows of the network: the Overview, history, checks, latency,
exits and certificates, and Telegram alerts.

## The Overview

After the first Publish, the Overview's first line says whether anything needs
you, how many paths go through, how many machines are on time, and when facts
were read. Below it:

- **What needs you** lists each problem, the machines it names and where to
  act.
- **Path success** and **Median latency** cover every canary's readings over
  24 hours or 7 days, as picked in **Range** above them. Latency turns amber
  while any path is over its [slow line](#the-slow-line).
- **Traffic** adds up what devices moved through the servers over the same
  span, as bars by the hour, against the span before. Servers count it with
  their `device-traffic` profile; a relay's devices count at the server they
  go on to.
- **Machines healthy**, **Relays live**, **Devices**, **Newest snapshot** and
  **Nearest certificate** each open their page.
- **Groups** shows each group as a chain: relays and their legs, the server,
  its upstream lines and the exit.
- **[Activity](#activity)** shows recent events; **Updates**, what installs
  next and what waits for you ([Update now](publish.md#update-now)).

A machine whose row was written during an update, a document's change or a
restart, or up to 5 minutes after one, reads **Updating**, **Applying** or
**Restarting** in blue, as an update on its Release tile, rather than down. It
isn't under **What needs you**, and relays' legs to it read **waits for** it.
Its next row settles it. One still running after 30 minutes reads down: set
how long under Settings, **Advanced**, **Updating for at most** (10 to 60
minutes).

A machine sent a release also reads **Updating**, from Publish until its row
runs that release with every service up, rather than **Document waiting**. Past **Updating for at
most** and one fetch, what holds it shows instead.

## Activity

**Activity** lists publishes, auto-applies and renewals, snapshots and
Verifies, renames, and checks changing state. It keeps 500 lines, from the
last 30 days at most.

## History

Each round adds its readings to `history.db`: canary readings of each path and
CDN, servers' upstream lines, relays' legs, whether each machine's row is
fresh, and each server's, relay's and canary's CPU and memory.

A machine's **History** tab charts it over 24 hours, 7 days or 30 days, a card
per series:

- **a server or relay**: latency through each path, and each CDN's share
  through, red below the [CDN line](#the-slow-line);
- **a server**: its upstream lines;
- **a relay**: its legs, by group and server, and its devices and traffic
  where its facts carry them (`device-addresses`, `device-traffic`);
- **a canary**: a card per target;
- **a server, relay or canary**: **Machine**, its host's **CPU** and
  **Memory**, where its facts carry them.

A card opens a full chart of its family. Click a series to hide it,
shift-click to show it alone. Latencies show by median, p90 or max. Renames
show as marks.

Each full chart of a machine but the CPU's own draws its CPU busy in a strip
under it, on the same time axis, so a slowdown sits next to the load at that
moment.

A CPU or memory reading is the average over one facts window: 5 minutes on
servers and canaries, 15 on relays. A short spike averages out: a relay at
100 % for 4 of its 15 minutes reads about 27 %. The figures are the host's,
not dotdash's alone. A canary under Docker Desktop reports Docker's VM, not
the Mac.

- **Busy** is the share of CPU time neither idle nor waiting on disk, softirq
  and steal included.
- **Softirq** is the kernel handling packets. On a relay or server it grows
  with the traffic it forwards.
- **Steal** is time the provider gave another machine on the same host. A
  host that doesn't report it reads 0.

The CPU card is marked ⚠ at busy 90 % or more, or steal 10 % or more. Busy
near 100 % for hours, with latency rising with it, calls for a bigger
machine, or fewer devices through it. Busy that peaks while one device
downloads can be [capped](#cap-what-one-device-can-take) instead. Steal of 10 % or more that lasts is the
provider taking CPU it sold: a resize may not cure it, a move to another host
might. Memory in use near 100 % calls for more memory.

Paths show as one canary read them. Pick which under **As read by**. A machine
no canary watches has no path charts. A server with `direct=false` can still
be watched.

**Machines** shows **Through · 24 h** for each machine: the share of its
paths' readings that got through. For a canary it is the share of its own
readings, so a dip on every target points at its own network.

History keeps every round for 7 days, then hourly figures for 90 days. Ten
canaries reading every minute keep a few MB a day. It is sealed under the
master key. Snapshots and the recovery kit don't carry it, so a restored
manager starts it anew.

## Cap what one device can take

A server or relay that is fine most of the day, and full while one device
pulls as fast as it can, can send at a cap below that: its CPU keeps room,
and every device gets its turn. The `shaper` profile caps everything the
machine sends out at `shaper_rate` Mbit/s, shared flow by flow, so a page
load or a click goes ahead of a download. Only what leaves is capped, which
caps a device's traffic both ways.

Read what the machine sends while its CPU card reads 90 % busy or more, on
the machine:

```sh
dev=$(ip route show default | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n 1)
a=$(cat /sys/class/net/$dev/statistics/tx_bytes); sleep 10
b=$(cat /sys/class/net/$dev/statistics/tx_bytes); echo "$(( (b - a) / 1250000 )) Mbit/s"
```

Set `shaper_rate` to about 90 % of that, or of the plan's port speed if that
is lower, then add `shaper` to the profiles the machine runs:

```sh
sudo morzer config get installation.profile   # such as xdns
sudo morzer config set shaper_rate=180
sudo morzer config set installation.profile=xdns,shaper
```

To turn it off, set the profiles back without `shaper`, or
`sudo morzer config unset installation.profile` where it was the only one:
the kernel's own queue comes back. With `shaper_rate` at `0`, or a queue of
your own on the uplink, which the shaper leaves alone, the apply fails and
is rolled back.

## Checks

**Checks**, in the sidebar, judges the fleet's security and recovery rule by
rule: pass, warning, fail, unknown or n/a. Each names the machines and the
fix.

| Area | What it checks |
|---|---|
| Documents | the authority, fresh verified rows, documents refused or near expiry |
| Backups and recovery | the recovery kit, snapshots here, in the bucket and the mirror, each copy's last Verify, servers' and relays' backups |
| Machines | machines on the manager's credential, certificates, facts, files changed by hand, a kind on two releases, morzer before 0.21, refused releases, servers or relays sharing one exit, network or provider |
| The manager | served beyond localhost (unknown behind `allow`), recovery codes left, alerts |

Three Machines checks warn when spare servers or relays share what can
fail for all of them at once:

- **One exit** compares the exit IPv4 each server reports. It shows with two
  servers or more and warns when they all leave through one.
- **One exit network** compares the network (AS) of each exit. It needs a
  [CleanIP](server.md#cleanip) or [ipapi.is](server.md#ipapiis) key and shows
  once two exits are looked up. It warns when they are all in one. An exit
  a `direct` line may give, or one from a server not yet updated, is
  [never looked up](server.md#cleanip), so it isn't compared.
- **One provider** compares the **Provider** set in each server's and relay's
  **Edit**, once published, ignoring case and spaces around it. It warns
  when two or more servers are labelled and all match, and the same for the
  relays of each group. Machines with no provider are named as not compared.

Its tabs are **Needs attention**, **Dismissed** and **Passing**. Dismiss a
warning or unknown for a week, until the next manager release, or until it
changes. It returns as soon as it says anything new. A fail can't be
dismissed.

**Diagnostics**, on the same page, saves a support snapshot as Markdown or
JSON. Machines and groups go by pseudonym (`server-1`, `relay-2`, `group-1`).
No address, domain, key, id, URL or credential goes in. The table mapping
pseudonyms to machines is shown to you and never saved.

## The slow line

A path reads slow above its line. Lines are set per canary and target:

| Setting | Where | Default |
|---|---|---|
| **Slow lines** | a canary's **Edit**, per target, 50 to 5000 ms | the default |
| **Slow path above, by default** | Settings, **General**, **This manager**; also for upstream lines and relay legs | 300 ms |
| **Default CDN line** | beside it; a CDN reads red below it, unless it sets its own | 80 % |

Some CDNs get through 80 to 90 % of the time, and that is normal. The lines
save at once and are never published.

## Where the time goes

Select a latency in a paths table, or **Break down** on Topology. The bar
splits one round trip into the way to the entry, the relay's leg and the
server's upstream line. The line is what the server reports. The way to the
entry is the canary's own connect. The relay's leg is what those leave,
marked "about". The relay's own figure on Topology plays no part. A missing
figure is never guessed. Tips say "assumed" where the manager guesses a
relay's pick or a server's line.

## Exits

With subscriptions on, a server's panel on Topology shows its exit's IPv4 and
risk score, 0 to 100, as the server last
[read it through its upstream](server.md#the-exits-score). Up
to 25 is plain, above is amber, and above 50 is red. The tooltip says whether
the exit is listed as a proxy, a VPN or hosting.

A server's page shows each of its
[upstreams lines](../guides/upstreams.md#order-and-modes) as up or down. A dead
backup line shows before the first one fails.

## Certificates

The manager warns when a site's certificate, or acme-dns's own, has under 14
days left. That
means renewal is failing. Once it expires, XHTTP on the site, Hysteria2 and
CDN links stop, and canaries take those paths off. REALITY keeps working.

## Telegram alerts

With a bot token and a chat set under Settings, **Alerts**, each round ends
with one message listing what changed:

- relays or servers burnt or back, paths off or on, spares standing in;
- machines' rows stale or services down, and back, never for a row written
  mid-update;
- documents refused, and once none are;
- canaries offline or reaching none of their targets, and back;
- acme-dns's API or zone not answering the manager, and back;
- certificates under 14 days, expired or renewed.

Each change is sent once. An item waits 30 minutes before its next alert.
Alerts go out only while the manager runs unlocked.

Telegram reads every message. Lines name a machine, its kind and a verdict,
such as `relay r1: burnt`. They never carry an address, domain, key or id. An
unnamed CDN shows as "a CDN".

1. In Telegram, message `@BotFather`, send `/newbot`, and copy the token
   (`123456:ABC…`).
2. Message your bot, add it to a group, or make it a channel admin.
3. Open `https://api.telegram.org/bot<token>/getUpdates` and read `chat.id`.
   A group's or channel's starts with `-100`. A public channel can be
   `@name`.
4. Under Settings, **Alerts**, **Set…** the token, type the chat, save, and
   press **Send a test**.

Drop the token from its row's menu to turn alerts off.

## Troubleshooting

- **Every target of one canary dips**: its own network is down, not the
  targets.
- **A machine has no path charts**: add it to a canary's watches.
- **`history.db.unreadable-<time>-<random>` appears**: the old history didn't
  open, damaged or sealed by another manager. A new one was started. Delete
  the old file when you like.
- **A check says unknown**: there is nothing to judge by yet.
- **No alert arrived**: Settings, **Alerts** shows a message Telegram refused
  or didn't answer. The next round retries.
- **The bar in Where the time goes stays whole**: a figure is missing, a
  machine runs a release before 0.29, or parts read minutes apart add up to
  more than the round trip.
