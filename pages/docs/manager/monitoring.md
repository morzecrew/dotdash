# Monitoring

What the manager shows of the network: the Overview and its activity, the
history it keeps, the checks, latency and its slow line, exits and
certificates, and the alerts it sends.

## The Overview

After the first Publish the Overview is the network at a glance. Its first
line says whether anything needs you, how many paths go through and machines
are on time, and when the facts were read. Under it:

- **Needs attention**: each problem, with the machines it names and where to
  act on it. Nothing to say, no section.
- **Path success** and **median latency** across every canary's readings,
  over the last 24 hours or 7 days, each against the period before. The
  latency tile reads amber while any path's last reading is over its own
  [slow line](#the-slow-line), and says how many: the median of every path
  has no one line to compare against.
- Tiles for machines healthy, relays live, devices, the newest snapshot and
  the nearest certificate, each opening its page.
- **Groups**, each as a chain: its relays, each with its leg's time to the
  server, the server, its upstream lines' delay and the exit.
- **[Activity](#activity)**, the last few lines, and **Updates**: the
  release out, who runs what, and when it installs. In the bar of who runs
  what, the newest release is in the accent and each older one a step
  greyer than the one after it.

## Activity

The Overview's activity is what happened to the network, newest first, each
with when, how it went and the machines it names: every publish, auto-apply
and renewal with how many machines applied it, each snapshot and where it
went, each Verify, each machine renamed, and each check going from pass to
a warning or a fail, and back. It keeps the last 500, of 30 days at most, in
the sealed store. A machine renamed since a line is named by its name now.

## History

Each round of reading adds what it read to `history.db`, beside
`network.sealed`: each canary's reading of each path and CDN, through or not
and how long it took, once per reading; each server's upstream lines, up or
down and their delay; each relay's legs to its servers (to the next relay,
with `via`), live or not and their time; and whether each machine's own row
is fresh.

A machine's **History** tab charts it over 24 hours, 7 days or 30 days, a
card per series with its latest value, its change since the period before
and its trend: for a server or relay the latency through each path and each
CDN's share through (red below the [CDN line](#the-slow-line)), a server's
upstream lines, and a relay's legs, each named by its group and the server it
reaches, the host in the card's tooltip; and, where its facts carry them, the
devices on a relay's list for each group,
the devices connected to it (the `device-addresses` profile) and the bytes
they moved (`device-traffic`). A canary's tab has a card per target it
reads. A card opens its family's full chart: every series of it, which a
click hides or shows and a shift-click shows alone, the share through in
place of latency, a readout of each series at an hour under the pointer or
the arrow keys, a hatched band where nothing was read, and a table of each
series' figures over the range. A rename shows as a mark on every chart. The Overview's trends are every canary's readings of
every path as one: the share through and the median latency over the last
24 hours or 7 days, against the period before. Latencies show
by median, p90 or max, so a few slow requests stand out. The paths show as
one canary read them: where two or more watch the machine, pick which under
**As read by**, as a canary near it and one far away read different
latencies. A machine no canary watches has no path charts: add it to a
canary's watches. A server works too with `direct=false`, which keeps its
address out of devices' links, not the canary out.

**Machines** shows each one's **Through · 24 h** on every tab: a server's or
relay's share of its canaries' readings of its paths that got through, as a
CDN's on CDNs; a canary's of its own readings of every target, so a dip on
all of them points at its own network rather than at them; a client's is —,
as nothing reads it. Beside it, its trend by the hour, in the colour of its
health. It sorts, the lowest first, — last either way. One read of the
history makes it for the whole list, as for CDNs.

- **How long**: every round for 7 days, then each hour's count, mean,
  median, p90 and max for 90 days. Older is dropped. The median and p90 are
  within 5% of the readings'. Ten canaries reading every minute keep a few MB
  a day. After more than a week switched off, the 24 hours chart is by the
  hour for the first day.
- **Sealed** under the master key, as `network.sealed` is: only when each
  round ran is in clear, never a machine, an address or a number. It opens
  once the manager is unlocked, and a new passphrase seals it again.
- **One that doesn't open**, damaged or sealed by another manager, is set
  aside as `history.db.unreadable-<time>-<random>` and a new one started: delete the
  old one when you like. Snapshots and the recovery kit don't carry it, so a
  restored manager starts its history anew.

## Checks

**Checks**, in the sidebar, is the fleet's security and recovery in one
list, rule by rule: pass, warning, fail, unknown (nothing to judge by yet) or
n/a. Each says what it found, names the machines, and how to fix it. It reads
what the manager holds already, the last round's rows and facts, the
snapshots and their last Verify, and asks nothing of any machine.

- **Documents:** the authority, rows that verify and are fresh, documents
  refused, documents near their expiry.
- **Backups and recovery:** the recovery kit, snapshots here, in the bucket
  and the mirror (after a restart, the newest each lists), each copy's last
  Verify, each server's and relay's backups. A canary or a client machine
  holds nothing a restore needs: its ticket makes it again.
- **Machines:** a machine on the manager's credential, which reaches the
  documents and every machine's backups, rather than its own (whose scope
  is your configuration's claim, not checked); certificates, facts, files
  changed by hand, a kind on two releases, morzer before 0.21, and a machine
  that refuses a release from the manager.
- **The manager:** whether it is served beyond localhost (the front's
  `allow` isn't visible to it, so that one says unknown), the recovery codes
  left, and alerts.

The page's tabs are **Needs attention**, worst first, **Dismissed** and
**Passing**; with nothing to look at and nothing dismissed, it says so and
keeps the passing list behind one line. A warning or an unknown you have
looked into can be dismissed, for every operator: until it changes, until
the next release of the manager, or for a week. Whichever you pick, it comes
back as soon as it says anything else (its state, its words or the machines
it names), and a check that passes drops its dismissal. **Restore** shows it
again at once. A fail can't be dismissed: it stays until it passes.

**Diagnostics**, on the same page, makes one support snapshot to attach to
an issue or hand to someone helping: versions, sync and document state,
backups, canary paths, the checks, recent deployments, and the manager's
settings as on or off. Machines and groups go by pseudonym (`server-1`,
`relay-2`, `group-1`), alike from one report to the next, and every field is
on an allowlist: no address, domain, key, id, URL or credential goes in, and
a problem a machine wrote is only said to be there. You see exactly what
saves, as Markdown or JSON, and which machine each pseudonym is: that table
is for you, and never goes in the file.

## The slow line

Latency depends on where a canary and its target sit, so the line above
which the manager's pages call a path slow is per canary and target:

- **Slow lines**, in a canary's Settings, one per server or relay it
  watches, in milliseconds from 50 to 5000. Empty, the target takes the
  default.
- **Slow path above, by default**, under Settings, General, This manager:
  the line of every target without its own, and of what no canary reads (a
  server's upstream lines, a relay's legs). 300 by default.

Every paths table, metric card, chart and the Topology's readings hold a
latency to the line of the canary that read it. **Default CDN line**, beside
the default, is the share through, in percent, under which a CDN's card and
chart read red: 80 by default, as some CDNs get through 80 to 90 % of the
time, and that is normal. A CDN's own line, in its Settings, overrides it. All of them are the manager's own: they save at
once, outside the save bar and the draft, and are never published to a
machine. A rename carries a canary's lines along.

## Where the time goes

Select a latency in a paths table, or **Break down** on a canary's row on
Topology, to see where one canary's round trip on one path goes: the way to
the entry, the relay's leg to the server that carried it and that server's
upstream line, each with its last 24 hours. The line is the figure its server
reports and the way to the entry the canary's own connect to it; the relay's
leg is what those leave of the round trip, marked "about". The relay's own
figure on its line in Topology is a fetch on a new connection, several round
trips, so it plays no part. The new connection splits into the tunnel's setup
and the site's two round trips, beside the canary's own direct fetch. Under
it, a line or two on what stands out. A figure that is missing, or from a
release before 0.29, is never guessed, nor are parts read minutes apart that
add up to more than the round trip: the bar stays whole and says why. A relay that doesn't report which
server it picks is taken to use its fastest live leg, and a server's line by
failover, its default; the tips say "assumed" where they do.

## Exits

With subscriptions on, a server's panel on Topology shows its upstream
exit's IPv4 and the exit's risk score, 0 to 100, as the server last
[asked for it through its upstream](../server/operations.md#the-exits-score):
plain to 25, amber above, red above 50. Its tooltip names the network's
type and whether the exit is listed as a proxy, a VPN or hosting. The
manager asks no such service itself; it reads the servers' facts.

A server's page shows each of its
[upstreams lines](../server/upstreams.md#order-and-modes) by its tag, up with
its last probe's time or down, and Topology how many of them are up. A
backup line gone dead shows there before the first one fails.

## Certificates

The facts of servers and relays carry how many days their site's certificate
has left. Under 14, the manager warns: renewal has been failing. Once it runs
out, XHTTP on the site, Hysteria2 and the CDN links stop while REALITY keeps
working, and canaries take those paths off as if they were blocked.

## Telegram alerts

Opt-in: with a Telegram bot's token and a chat set, under Settings, Alerts,
each observe round ends with one message saying what changed since the last
one, a line per change:

- a relay or server burnt or back, a path off or on, a spare standing in or
  waiting again;
- a machine's own fleet row gone stale or its services down, and up again;
- a document a machine refused, and once it refuses none;
- a canary whose own network lost the internet, or that gets through to none
  of its targets, and once it gets through again;
- a site's certificate with under 14 days left, run out, or renewed.

Each change is sent once, not every round while it lasts. An item alerted
waits 30 minutes before its next alert, so one that flaps back meanwhile
sends nothing. What was sent is kept in the sealed store, so a restart sends
nothing again, and a round that can't read a machine's row or facts changes
nothing of it. A message Telegram refuses or doesn't answer is logged and
shown under Settings, Alerts, and the next round sends what still differs.
The manager sends only while it runs unlocked: with the laptop off, nothing
comes.

Telegram's servers read every message. Each line names a machine as the
roster does, its kind and a verdict word, such as `relay r1: burnt`: never an
address, a domain, a key or an id. A CDN in front of a relay is "a CDN".

To set it up:

1. In Telegram, message `@BotFather`, send `/newbot` and follow it: it
   answers with the bot's token, `123456:ABC…`.
2. Send your bot a message, or add it to a group, or make it an admin of a
   channel, then open `https://api.telegram.org/bot<token>/getUpdates` in a
   browser and read `chat.id` (a group's or channel's starts with `-100`). A
   public channel may be given as `@name` instead.
3. Under Settings, Alerts, **Set…** the token, which saves from its own
   dialog, then type the chat, save, and press **Send a test**: the chat gets
   a test message, or the card says why it didn't.

The token is write-only, as the mirror's credential: no read shows it again,
and its row offers only Change…, or Set… beside Not set. Dropping it, from
the row's menu, turns alerts off.
