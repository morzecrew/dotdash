# Publishing and updates

How an edit reaches the machines, from the draft through Apply and Publish;
which releases they install, and when; and the sync hint that lets them fetch
only what changed.

## Apply and Publish

Every edit goes to a draft: groups, devices, machines, pools, and the settings
every document shares (Settings, General, Updates and Advanced). Live is what
was last published,
and between publishes the manager renders from live alone, so an edit half
made never goes out.

**Apply** first says whether Publish can go. When it can, one line: Ready,
with what was checked (bucket, recovery kit, facts; hover each for its line)
and the canary verdicts that go out with it. When it can't, **Before
Publish** lists only what is still open, each with what clears it: set up the
bucket and authority, make a recovery kit, or read the facts of a machine
taken over that Publish waits for; Publish is off and says how many things it
waits for.

Below, Apply shows what Publish would send, machine by machine, against the
last document each was sent; machines whose documents don't change fold into
one line. Nothing secret shows: keys as 8-character
fingerprints, `vless_clients` by device, `relays`, `servers` and `via` by
relay or group, the rest as old → new. A device moved to another group is
one line on each side: moved to the new group on its old group's servers,
moved from the old group on its new group's. **Publish** asks once, in a
dialog listing the machines it sends to and, for device owners, what to do
once applied (new links to hand over, access ending, a name changing); then
it asks for a fresh sign-in, sends exactly what Apply showed, and is refused
when the draft or the facts moved since. Each machine pulls its document within its sync interval (2
minutes as its ticket sets it, 5 for a canary, 15 on one joined before this
release until Take over again) and applies it, or refuses it and says why.
Apply then tracks the rollout on top: each machine waiting to pick its
document up and how often it polls, a refusal first with its reason, and the
time each applied (hover it for the document's serial). The manager reads
their rows every 30 seconds until each says it applied or refused it, for 10
minutes at most; the tracker folds once nothing waits, unless one refused. No document sets the
interval: it stays the machine's own. On a machine, `sudo morzer sync now`
fetches and applies its document at once.

While the manager runs unlocked, every minute (Settings, Advanced, **Read
machines every**) it reads each machine's facts and fleet row, which each
machine publishes each minute, and judges what the canaries found: a block
shows a minute or two after it starts. Each read is a few requests to the
bucket per machine. Then it:

- **renews** each document every 3 days: a document is valid for 30
  (Settings, Advanced);
- **publishes what the canaries change**, with auto-apply on: a relay burnt or
  back (for every device, or for a pool), a path off or on, the hello split,
  a spare standing in. Your own edits
  always wait for Publish.

**Deployments**, under Apply, lists each time documents went out, newest
first: your Publish of a revision, auto-apply, or a renewal. An auto-apply
says what set it off, as far as its round tells: the canaries' verdicts that
changed (a relay burnt or back, a path off or on, a spare standing in), a
machine renamed, a machine's first document; else the names its documents
change with the facts and rows read. Each entry opens to each machine's
part: what changed, as Apply showed it, and what its row said at the rounds
after (hover its time for the document's serial): **applied**, **refused** with the step
and why, **superseded** when it applied a later document first, or still
**waiting**. A document in the bucket is not yet one a machine runs, so a
machine left waiting is one to look at. The newest 100 are kept, in the
sealed store, never a document itself: Apply shows the newest 10, and
**Show older** the rest.

## Updates

Every machine a ticket installs or takes over follows its bundle's `:stable`
channel and installs, by itself, each release that declares it may: one
that can be rolled back, with no database to restore. Its ticket sets the
hour by kind, so a night's release reaches the machines in order:

| Kind | Installs at |
| --- | --- |
| server | 02:00 UTC |
| relay | 04:00 UTC |
| canary | 06:00 UTC |

Each machine waits a fixed offset of up to 30 minutes past its hour. The
manager itself updates by hand, as every start leaves it locked: update it
before the night after a release.

### What is out

The manager reads each kind's channel itself, about hourly, anonymously
over HTTPS as morzer does, from the registry the bundles are published to:
the newest release, when it was published, whether it can be rolled back,
and whether a machine's timer installs it by itself. Settings, Updates and
the Overview say it as soon as it is out, before any machine staged it, with
a row per kind: its newest release, the day it came out, and whether a
timer installs it unattended. Offline, or refused, it says why and keeps the
last answer it had; one never read says unknown. It reads nothing until the
bucket and the authority are set up, and goes through the manager's proxy
where it has one.

A release that needs you first, as its notes say, declares it may not, and
waits staged. A machine's **Release** tile, its row on Machines (**Update
available** lists them) and **Actions** then offer **Update to …**: the
release its channel staged, or the channel's newest where that is past what
the machine runs, to have it now rather than at its hour. Its dialog says
which way it goes and why, then what happens, in order, whether the release
is marked safe to roll back, and links its release notes:

- **Through its document**, where the machine can take a named release
  (see [Holding a release, or naming one](#holding-a-release-or-naming-one)):
  **Add to draft** sets its **Release** to **Install 1.2.3, then stay on it**
  and leaves you on its page, and after Publish it backs itself up and
  installs it within its sync interval, rolling back if that fails. No
  command to run.
- **Through a command** otherwise: a release that needs you first, which
  fails morzer's gate; a morzer before 0.21; a machine whose sync is off, or
  that refused the last release its document named (its
  `sync.allow_release` is off); or while every update is held. The dialog
  makes a ticket that installs it as `morzer update` does: a backup, the
  install, and a roll back if it fails. The tile and the row say the update
  waits for its command, then that it runs, then how it went, for half an
  hour after the dialog closes; a failed one says on hover what its script
  said. Do what the notes ask before running it.

A machine joined before this release takes the hours with **Take over
again**.

### Update now

**Update now**, under Settings, Updates, or **Update…** on the Overview,
installs a release now rather than at the kind's hour:

1. **Choose** the release, then a kind (or every kind) or chosen machines.
   A machine with its own release keeps it unless you choose it by name.
2. **Confirm**: each machine, the release it goes from and to, and when it
   installs it, within its sync interval of Publish (15 minutes unless set),
   not at its hour; whether the release can be rolled back; and that the
   kind, or the machines, then stay on it until set back to **Nightly**.
3. It goes to the draft as **Install 1.2.3, then stay**, the kind's release
   or each machine's own, and the dialog closes where you were, its toast
   saying so. Publish sends it.

A release that needs you first stops at the confirm: it offers each
machine's update ticket instead of the draft, as **Update to …** on its page
does.

### Holding a release, or naming one

The manager's document can decide instead of the timer, on a machine with
morzer 0.21 or later whose ticket let it (its `sync.allow_release=gated`;
**Take over again** sets it on one joined before):

- **Hold every update**, under Settings, Updates: every server,
  relay and canary stays on the release it runs. A bad release caught on
  the servers at 02:00 then never reaches the relays at 04:00.
- **Release by kind**, for servers, relays and canaries, under Settings,
  Updates: **Nightly**, their update timers deciding, or **Stay where they
  are**. **Install 1.2.3, then stay** is what Update now sets, offered
  once a machine of the kind runs or staged 1.2.3, or the kind's channel
  has it as its newest; **Back to nightly** clears it. Each machine of the
  kind installs it once its own channel offers it, so moving every server
  to a release is one setting and one Publish.
- **Release** in a machine's settings: **Hold where it is**, or
  **Install 1.2.3, then stay on it**, offered once its channel staged
  1.2.3, over its kind's. It installs within a sync, as its timer would:
  only a release that can be rolled back, a backup first. Its timer then
  installs nothing else until you set it back to **As its kind**, and the
  kind's back to **Nightly**.

The hold wins over both, and a machine's own release over its kind's. They
go out with Publish. The machine's **Document & sync** tab shows what it made
of them: **By itself** says held, or refused with why, such as `gate` for a
release that needs you first, which still takes **Update to …**, and
**Waits for …** a release it is to install. A machine whose morzer is older gets no `release` in its
document, which it would refuse whole, and Apply says so.

## Sync hint

Machines fetch their document every 2 minutes. With a sync hint, they ask a
DNS name instead, every minute, and fetch only when it changed, plus an
hourly listing to be safe: a document still arrives within about a minute
and a half, and the bucket sees a request per machine per hour, not every
2 minutes. It needs morzer 0.21 on the machine.

The name lives in your [acme-dns](https://github.com/morzecrew/dotdash-utils)
zone, as a registration of its own, so nothing goes into any zone at your
DNS host, and the manager talks to acme-dns's API alone:

```sh
# on the acme-dns machine
sudo morzer config set registration=true
sudo morzer task run register --output -- --hint
sudo morzer config set registration=false
```

Paste the line it prints under Settings, Advanced, **Sync hint**. After each
publish that sent a document, the operator's or auto-apply's, the manager
sets a new random value there. **Change it now** sets one at once and says
whether acme-dns took it. A machine's ticket then has it read the name:
Take over again for one joined before.

- **The hint says nothing:** a random value, and a machine verifies its
  document as always, so a forged or stale hint costs a listing at most,
  and one that can't be read costs latency, never a wrong document.
- **A failed change fails nothing:** the documents are in the bucket, and
  machines get them at their hourly listing. Its card says why.
- **Who sees the lookups:** the resolvers machines use, a lookup a minute
  each, of one name in your acme-dns zone.
- **A relay that syncs through its tunnel** reads the name through it too
  once you give a **DNS over HTTPS resolver** on the same card (an
  `https://` URL): its local resolver then sees no lookup, and the resolver
  sees its servers' exits, as the bucket does. Empty, it asks its local
  resolver. Take each such relay over again to apply it; morzer 0.21 on
  the relay.
