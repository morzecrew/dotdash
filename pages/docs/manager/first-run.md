# First run

What the first start asks for, the bucket credentials and tickets that bring
each machine in, and the two ways to begin: take over a network you run
already, or start a fresh one.

## Setting it up

The first start prints a one-time setup code to the log, as Jupyter does with
its token: entering it proves you can read the log, so nothing else on the
machine can set the manager up before you. Then:

1. **A passphrase**, at least 12 characters: four or more random words. It
   seals everything, and nothing gets around it: lost, only the
   [recovery kit](access.md#backups-and-the-recovery-kit) brings the network back.
2. **A login factor**: a passkey, or an authenticator app's TOTP code, which
   signs in with the passphrase beside it. Linux browsers have no built-in
   passkey, so a security key, a phone, or a password manager's passkeys; TOTP
   alone is fine.
3. The rest is a checklist on the Overview, the page the manager opens on,
   until the first Publish: each step done, the next one open, and what
   each unlocks. **A recovery kit** must exist before that Publish: make it
   in the checklist, or under Settings, Backups and recovery.
4. **The bucket**: the target every machine reaches (`s3://<bucket>/<prefix>`),
   and the manager's credential for it, morzer's credential document. Test
   reads the target with it. No credential is ever shown again.
5. **The authority**: its signing key, which every machine pins, and its age
   identity, which every machine encrypts its facts to. Have them made, or
   paste the ones a network follows already (a key from `minisign -G -W` or
   `morzer state key generate`, an identity from `age-keygen`). Once a machine
   follows them, they stay.

Then one of three ways on:

- **[Take over](#take-over-a-running-network)** the machines you set up by
  hand, keeping what they hold.
- **[Start fresh](#start-a-fresh-network)**: groups, devices, then each
  machine installed by its ticket.
- **Restore**, on the setup screen in place of a new passphrase: a snapshot
  with the passphrase it was sealed under, or a recovery kit decrypted offline
  with a new passphrase. The network comes back as it was, following the same
  authority, and no machine needs taking over again.

## Bucket credentials

Each machine keeps everything of its own under a prefix of the target,
`backups/<name>/`, `<name>` being its name in the manager: its documents, its
fleet row and facts, and its backups. That is its `sync.target` and its
backup target both, as morzer publishes a machine's row and facts to the
targets it backs up to. The manager keeps its own snapshots under
`backups/manager/`, so no machine may be named `manager`.

| Whose | List | Read | Write | Delete |
| --- | --- | --- | --- | --- |
| the manager's | the target | everything under `backups/` | each machine's `backups/<name>/state/`, and `backups/manager/` | each machine's `backups/<name>/state/` (old documents), and `backups/manager/` (old snapshots) |
| a machine's | `backups/<name>/` | `backups/<name>/` | `backups/<name>/` (its row, facts and backups) | `backups/<name>/` (old backups) |

With one credential for every machine, the manager's, a seized relay can
delete or overwrite every machine's documents, rows, facts and backups:
signatures keep it from forging them, not from destroying them. Paste a
machine's own credential, scoped as above, when you add it or make its
ticket, and its script carries that one; without one, the ticket warns that
the manager's goes in. Versioning or Object Lock, where the bucket has them,
still guards against a seized machine deleting its own.

The [mirror](access.md#backups-and-the-recovery-kit) has one credential for the
manager and every machine, so a seized machine reaches every machine's
backups there: scope it to `backups/` (list the target, read, write and
delete under `backups/`), and turn on versioning or Object Lock there too.

Each such secret, a credential document, the bot token, the sync hint's
registration or a server's upstreams, is a row and never an open field:
**Change…** and dropping the kept one from the row's menu, or **Set…**
while none is, Not set beside it where the manager knows. On a page, Set… opens a dialog that saves
it at once; inside a dialog, such as a machine's Settings or a ticket, it
unfolds the field in place, and folding it back clears what was typed.

## Tickets

Every machine is taken over, installed or released by a one-time ticket,
which the manager shows as a one-liner for your terminal. On a machine's page
each is an item in **Actions**, under **On the machine**, behind a dialog that
says what it does: Install alone asks for a domain and upstreams, Take over
again reads the machine anew, Sync now fetches and applies its newest
document, and Release from the manager asks once more.

```sh
curl -fsS http://localhost:8470/api/t/<ticket>/script | ssh root@<host> sh | curl -sS --fail-with-body --data-binary @- http://localhost:8470/api/t/<ticket>
```

- **ssh is yours**: your keys, known hosts and prompts. The dialog's
  **How you reach it as root** field holds the `ssh` part, the machine's name
  to start with:
  give its address, a port (`ssh -p 2222 root@<host> sh`),
  `ssh <host> sudo sh` where root can't log in, or a jump host
  (`ssh -J <jump> root@<host> sh`), so your own address stays out of the
  machine's login records.
- **What the machine needs**: the script finds morzer, sops, age and Docker
  there, or runs [`bootstrap.sh`](../index.md#what-every-machine-needs) first.
- **The script holds credentials**, the machine's bucket credential and for a
  canary its first document, so it goes through the pipe alone. It prints what
  it does on the terminal; what it reads of the machine goes back to the
  manager alone, never onto your screen. The manager's answer comes last.
- **A ticket works once**: its script can be fetched within 10 minutes, and
  its output posted once, within 30 minutes of that. To run a script again,
  make a new ticket: every script is safe to run twice. Tickets live in the
  service's memory, so a restart ends them.
- **The dialog follows it** in three steps: the command fetched, running on
  the machine, then what its output came to, or why it stopped, as your
  terminal shows it, with the time left on the ticket beside them. You can
  close it: the run goes on. If the command stops before its output is
  posted, the manager never hears: **Cancel the ticket** spends it, so its
  script can't be fetched again.

## Take over a running network

The machines were set up by hand, so the manager reads them rather than you
typing them in. Take each over by its ticket, relays first, then servers, then
canaries: a server's `relays` come from its relays' facts, and its
`relay_flags` pin the relays already taken over.

- **A relay** is taken over under its own `name`, which its `relay/1` line and
  its id on every server carry. It keeps its own keys, name and nonce, so its
  line stays the same. The manager takes the groups its `servers` lines name,
  its `server_link`, `ipv6`, `tunnel_group`, `via`, `via_link` and
  `via_fingerprint`, and its `cdn_only` when on; each host in its
  `cdn_hosts` becomes an unnamed HTTPS CDN of it, each in its
  `http_origin_host` an unnamed door CDN of it (its path staying the
  relay's), and its `http_origin_from` its door CDNs' edge addresses, where
  they have none.
- **A server** becomes its group, by its `name` (or the group its ticket
  names, where it has none), with its keys and `relay_seed`, so relays keep
  their ids there, and its devices with their ids and `desktop`, so devices
  keep their links and subscription URLs. The first server taken over gives
  the network its `subscription`, `direct`, `cdn_extra` and `pools`; a later
  one whose `direct` differs gives its group a `direct` of its own. Its
  `relay_flags` give each relay its own `off=` and `split`, and `standby` in
  that group, and its `relays` the order devices' links come in. A second server of a group must
  hold the same keys and ids, or its takeover is refused.
- **A canary** of 0.24 or later needs what it watches named in its ticket.
  The id of its first `targets` line is kept, in that machine's group, so the
  servers there go on letting it in; a device line with its id becomes
  `canary-<name>`.
- **Client machines** stay run by hand for now.

Each script reads every name the machine's bundle lets a document manage, then
points the machine at the manager (`sync.target`, `sync.authority`,
`sync.recipient`), moves its backups under its prefix, names the recovery
recipient and publishes its facts. No document exists yet, so nothing changes
on it. The manager reads its facts at once.

**Apply** then shows each machine's first document against what the machine
held. The goal is an empty diff: the document sets what is there already. What
the manager can't keep shows with the reason it owns that value: a server's
relays sent in the parameter as well as the secret, for a server of 0.20; a
`vless_clients` line of a canary not taken over yet; a `servers` naming a
server not taken over. Publish waits while a machine taken over waits for its
facts, as a server's document rendered without a relay's line would drop that
relay from devices' links.

## Start a fresh network

1. **A group**, under Devices: a name, its keys made at once.
2. **Devices**, each in its group. A name need be free in its group alone:
   two groups may each have a `phone`, which the manager tells apart as
   `phone@<group>`, the way relays do.
3. **Machines**, each with its kind, its settings and its own bucket
   credential, then its install ticket:
    - **a server**: its domain, and its upstreams, one per line, which go into
      the script and are never kept. It comes up on keys of its own; its first
      document replaces them, and relays and canaries follow once its facts
      show the manager's;
    - **a relay**: its domain, which it requires, as a server does. It comes
      up idle under its name, with a nonce it makes, which its facts carry;
    - **a canary**: the servers and relays it watches. It checks each server
      in its group, and each relay in every group it serves that has a
      server, as that group's device, by an id of its own there. Its first
      document, a `targets` line per target, comes in its script once one of
      them has facts.
4. **Apply**, then **Publish**.

A second machine like one you have starts from it: **Add a server like …**
and **Add a relay like …**, in a server's or relay's **Actions**, open Add
machine under the next free name (`a1` makes `a2`, `edge` makes `edge-2`).
A server keeps its kind, its group and its own release: a group shares keys,
relay seed and exit, so a second server there is the group's fault
tolerance, which Publish wires in. A relay keeps its groups, tunnel groups,
server link, spare, standby and release. Neither copies its provider and
address date, your record per machine, its credential, its CDNs or its
pools; its domain and upstreams, which the manager never keeps, go in its
install ticket again. The dialog's first line says what came from it.

The script installs what the machine lacks (`scripts/bootstrap.sh`, on a fresh
Debian or Ubuntu), runs its `init` with the values it needs, points it at the
manager and applies. On a machine installed already it leaves the
installation as it is and only points it at the manager, whose document
brings the rest.
