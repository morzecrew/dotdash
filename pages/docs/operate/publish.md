# Publish and update

How an edit reaches the machines through **Apply** and **Publish**, which
releases machines install and when, and the sync hint.

## Apply and Publish

Every edit goes to a draft: groups, devices, machines, pools, and the settings
under Settings, **General**, **Updates** and **Advanced**. Machines get only
what was last published.

**Apply** says whether Publish can go:

- **Ready** lists what was checked and the canary verdicts that go out with
  it.
- **Before Publish** lists what is still open: the bucket and authority, a
  recovery kit, or the facts of a machine taken over.

Below, Apply shows what each machine would get, against its last document.
Secrets never show. Keys appear as 8-character fingerprints, `vless_clients`
by device, and `relays`, `servers` and `via` by relay or group.

To publish:

1. Press **Publish**. The dialog lists the machines it sends to and what to
   tell device owners.
2. Confirm and sign in again. Publish is refused if the draft or the facts
   changed since Apply.

Each machine pulls its document within its sync interval, 2 minutes or 5 for a
canary. No document changes the interval. To fetch at once, run
`sudo morzer sync now` on the machine. Apply tracks the rollout for 10
minutes. A machine that took a document naming a new release reads
**updating to** it there until it runs it.

### What the manager does by itself

While unlocked, the manager reads every machine's facts and row each minute
(**Read machines every**, under Settings, **Advanced**). Each read costs a few
bucket requests per machine. Servers and relays report every 3 minutes, so a
block shows within about 5 minutes of starting. It
also:

- **renews** each document every 3 days. Documents are valid for 30
  (**Documents valid for**).
- **publishes what the canaries find**, with **Auto-apply** on: a relay burnt
  or back, a path off or on, the hello split, a spare standing in. Your own
  edits always wait for Publish.

### Deployments

**Deployments**, under Apply, lists each time documents went out: a Publish,
an auto-apply, a rollout wave or a renewal. Each entry shows every machine's part as
**applied**, **refused**, **superseded** or **waiting**. The newest 100 are
kept.

## Updates

Machines follow their bundle's `:stable` channel. Each installs by itself any
release that can be rolled back and has no database to restore. It installs
at its kind's hour, plus up to 30 minutes:

| Kind | Installs at |
| --- | --- |
| server | 02:00 UTC |
| relay | 04:00 UTC |
| acme-dns | 05:00 UTC |
| canary | 06:00 UTC |

Update the manager itself by hand, before the night after a release. Every
start leaves it locked.

Settings, **Updates** says what happens next. **Next** lists, in time order,
each line's hour and what it installs, what waits in the draft or for a
ticket, and in its foot the lines with nothing to do. **Lines** groups the
kinds by the release they follow, with its date and whether it needs you. The
Overview's **Updates** shows Next's first rows. The manager reads the registry
about hourly.

### Updating one machine

A release that needs you first waits staged. The machine's **Release** tile,
its row on Machines and its **Actions** then offer **Update to …**. The
dialog links the release notes and installs it one of two ways:

- **Through its document**, where the machine can take a named release
  ([below](#holding-a-release-or-naming-one)). **Add to draft** sets its
  **Release** to **Install 1.2.3, then stay on it**. After Publish it backs up,
  installs, and rolls back on failure.
- **Through a command** otherwise. The dialog makes a ticket that backs up,
  installs, and rolls back on failure. The tile follows it for half an hour.

!!! warning
    Do what a release's notes ask before you run its update command.

### Update now

**Update now…** on Next or the Overview's **Updates** updates many machines
at once. It is the card's main button while a line is behind, else under
Next's **⋯**, for going back to an older release:

1. Choose the release: the newest patch of each recent minor. Then choose
   **A kind**, **Every kind** or **Chosen machines**. A kind's machines with
   a release of their own go back to the kind's. Only one that holds stays.
   The cover apps and acme-dns take dotdash-utils' releases, listed apart:
   choosing one of them offers **Cover apps** and **Acme** alone.
2. **Continue**, check each machine's release from and to, then **Add to
   draft**.
3. Publish. Each machine reads **Updating** until it runs the release, which
   it installs at its next fetch.

What the line does after:

- **Nightly**, given the channel's newest: a one-off. The line still reads
  Nightly, and once each of its machines runs the release the manager sets it
  back, so the next one installs at the kind's hour. With auto-apply off,
  that waits in the draft for your next Publish, and Next says so.
- **Through the manager**: it stays so. Update now only names the release.
- **An older release, or chosen machines**: they stay on it until set back
  to **Nightly**.

A release that needs you first offers each machine's update ticket instead.
So does a machine whose document can't name a release: its morzer is older
than 0.21 or has no fleet row yet, or its sync is off. The check before
**Add to draft** says why beside it.

#### Waves

A named release for more than one machine goes out in waves. Apply lists them
before you Publish.

| Wave | Machines |
| --- | --- |
| Servers | One of each group per wave, the groups side by side |
| Relays | Half of them per wave, after every server |
| Canaries, clients, acme-dns and cover apps | One last wave |

Until its wave, a machine keeps the release it had. One its update timer
decided holds meanwhile, so a rollout paused overnight doesn't become every
relay updating at 04:00. A wave is done once each of its machines runs the
release, with every service up. The next wave goes a minute later.

The rollout pauses and sends nothing more when a machine of the wave:

- fails its update or apply,
- refuses its document, or
- isn't done within **Updating for at most** (Settings, **Advanced**).

The Overview and Apply show the wave, its machines and when it went, or why
it paused. Two actions, each asking you to confirm it is you:

- **Go on now** sends the next wave at once, paused or not.
- **Stop** ends it. The machines it hasn't reached keep the release they had,
  written to live and the draft as their own. One that followed **Nightly**
  holds where it is.

Holding, or going back to **Nightly**, goes out at once. While a rollout runs,
Publish refuses another change of release.

### Holding a release, or naming one

Machines with morzer 0.21 or later and `sync.allow_release=gated` take these
from Publish:

- **Hold every update** (Settings, **Updates**, under Next's **⋯**) keeps
  every machine on what it runs. A bad release caught on the servers at 02:00
  never reaches the relays. **Release hold…** ends it.
- **Servers**, **Relays**, **Canaries**, **Cover apps** and **Acme**
  (Settings, **Updates**, **Lines**) each open to **Nightly**, **Through the
  manager** or **Stay**, each said for that line, or **1.2.3, then stay**
  from Update now. **Back to nightly** clears it. Cover apps and Acme show
  once the manager follows one.
- **Release**, in a machine's settings, takes **Hold where it is** or
  **Install 1.2.3, then stay on it**. **As its kind** clears it.

The hold wins over both. A machine's own release wins over its kind's. A
named release installs only if it can be rolled back.

The machine's **Document & sync** tab shows the result. **By itself** says
held, or refused with why. **Waits for …** names a release it will install.

### Through the manager

On a kind's line set to **Through the manager**, the manager names each new
release its channel offers, in place of each machine's update timer. The
switch names the release its machines run, the lowest where they differ, so
after that Publish none updates itself:

- **With auto-apply on**, a release goes out at the kind's hour: servers at
  02:00 UTC, relays 04:00, acme-dns 05:00, canaries 06:00, cover apps 06:30.
  More than one machine goes in [waves](#waves), one rollout at a time, so a
  night's kinds go in that order.
- **With auto-apply off**, it waits in the draft for Publish. A newer release
  replaces it there.
- **A release that needs you** waits in the draft either way. So does a
  cover app release that moves its data to a newer generation than a
  machine's release reads. Next says so: after Publish, **Make ticket** on
  each machine's row, or **Update to** on its page.

To leave one out, **Not now** beside it on Apply, under **Drafted by the
manager**, takes it out of the draft and keeps your other edits. The manager
then neither drafts nor sends it, auto-apply on or off, and Next shows it set
aside with **Draft it**, which puts it back in the draft. With auto-apply on,
one that installs unattended then goes out at the next read, its hour having
passed. A newer release ends the set-aside and goes as above.

The kind's release only moves forward. A machine's own release and **Hold
every update** still win. Nightly keeps working while the manager is down;
this doesn't.

## Sync hint

With a sync hint, machines look up a DNS name each minute and fetch only when
it changed, plus an hourly listing. Documents still arrive within about 90
seconds, and the bucket sees one request per machine per hour. It needs
morzer 0.21.

The name is its own registration in your
[acme-dns](https://github.com/morzecrew/dotdash-utils) zone. Your machines'
resolvers see one lookup a minute each.

1. On the acme-dns machine:

    ```sh
    sudo morzer config set registration=true
    sudo morzer task run register --output -- --hint
    sudo morzer config set registration=false
    ```

2. Paste the line it prints under Settings, **Advanced**, **Sync hint**.
3. **Take over again** each machine joined before.

The manager sets a new random value after each publish. **Change it now** sets
one at once. A forged or stale hint costs latency, never a wrong document.

A relay that syncs through its tunnel can read the name through it. Set a
**DNS over HTTPS resolver** (an `https://` URL) on the same card, then take
the relay over again.

## Troubleshooting

- **A machine stays waiting**: a document in the bucket isn't one it runs.
  Check its sync, or run `sudo morzer sync now` there.
- **A machine refused its document**: Deployments shows the step and why.
- **Update to … offers only a command**: the release needs you first, the
  machine runs morzer before 0.21, its sync or `sync.allow_release` is off, or
  every update is held.
- **`gate` under By itself**: the release needs you first. Use **Update to …**.
- **Apply says a machine gets no `release`**: its morzer is too old. Update it.
- **Settings, Updates shows a stale release**: the registry didn't answer. It
  says why and keeps the last answer.
- **A sync hint change failed**: machines still get documents at their hourly
  listing. The card says why.

## Upgrading

A machine joined before dotdash 0.25 fetches every 15 minutes, has no install
hour and takes no release from the manager. **Take over again** fixes all
three.
