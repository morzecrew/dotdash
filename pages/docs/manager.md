# Manager

`dotdash-manager` runs a whole network from a local web UI: server groups and
their devices, servers, relays and canaries. It makes each group's keys, gives
each group's servers its devices, writes the servers' `relays` and each
relay's `servers` from what each machine reports, keeps canaries pointed at
what they watch, and takes a relay its canaries find blocked out of devices'
links.

It never logs in to a machine, and nothing on a machine reaches it. Each
machine follows it through morzer's
[desired state](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/):
it pulls a signed, encrypted document from a bucket within its sync interval
(2 minutes as its ticket sets it, 5 for a canary) and publishes its
[facts](server/operations.md#managed-from-elsewhere) there each minute.

```text
the browser ──▶ dotdash-manager ──▶ one document per machine ──▶ the bucket ──▶ each machine
http://localhost:8470     ▲                                          │
                          └──────── servers' and relays' facts ◀─────┘
```

It runs on your own Linux machine and answers there alone: it listens on
127.0.0.1, takes requests for `localhost:8470` only, and keeps everything it
knows (each group's keys, every device's id, the authority's key, the bucket
credentials) sealed on disk under a passphrase. Run it where you keep the
authority, never on a managed machine: whoever holds it sets every device and
key.

## Run it

On your own machine with Docker Compose, or on a server or VM of yours with
morzer. Either way it answers on that machine alone, unless the bundle
[serves it under a name](#serving-it-under-a-name).

### On a laptop, with Docker Compose

From a checkout of this repository at the tag your machines run:

```sh
docker compose -f bundles/manager/compose/compose.yaml up -d
docker compose -p dotdash-manager logs manager      # its one-time setup code
```

Then browse to <http://localhost:8470>: `localhost`, not `127.0.0.1`, which
passkeys refuse and the service answers with 421.

- **The image** is `ghcr.io/morzecrew/dotdash/images/manager`, released with
  dotdash: `:stable` by default, or a release's own tag with
  `DOTDASH_MANAGER_IMAGE_MANAGER=ghcr.io/morzecrew/dotdash/images/manager:<version>`
  before `up`. It carries the morzer and age it needs. Run the release your
  machines run, or a later one: an older manager may not render what a newer
  machine takes.
- **The host's network.** It runs on it, bound to 127.0.0.1, so nothing beyond
  the machine reaches it, which no published port can promise. Docker Desktop
  on macOS and Windows runs containers in a VM, whose loopback isn't yours:
  there, run it with uv, below.
- **Its data** is the `dotdash-manager_data` volume: `manager.key`,
  `network.sealed`, [`history.db`](#history) and `backups/`, sealed under the passphrase. Nothing outside
  them names a server, relay, bucket or device.
- **To update**, `docker compose -f bundles/manager/compose/compose.yaml pull`,
  then `up -d` again. It starts locked, as every start does.
- **Hardened** as the bundles are: an unprivileged user, a read-only root,
  every capability dropped, no core dumps, and 1 GiB of memory, which
  unlocking needs (Argon2id at 256 MiB).

### On a server or VM, with morzer

The bundle `ghcr.io/morzecrew/dotdash/manager` runs the same compose file,
on a machine of its own: never one it manages. With Docker, sops, age and
morzer on it ([`bootstrap.sh`](index.md#what-every-machine-needs)), and the
public half of a recovery key kept off it, as a
[server's](server/install.md):

```sh
sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/manager:stable \
  --recovery-recipient age1…
sudo morzer apply
sudo morzer logs manager      # its one-time setup code
```

From your own machine, forward your `localhost:8470` to it over SSH, then
browse to <http://localhost:8470> there. Tickets' one-liners run there too,
through the same tunnel:

```sh
ssh -N -L 8470:127.0.0.1:8470 <the VM>
```

- **The image** is the release's own, pinned by digest: the bundle's `X.Y.Z`
  runs `images/manager:X.Y.Z`.
- **To update**, `sudo morzer update --stage`, then
  `sudo morzer update --to <version>`. It starts locked, as every start does,
  so unlock it afterwards. Unattended updates
  (`update.channel=oci://ghcr.io/morzecrew/dotdash/manager:stable`) would
  leave it locked, renewing nothing, until you do.
- **Backups**: `sudo morzer backup`, which every update takes first, copies
  its data volume while it runs; `sudo morzer backup target add` keeps them
  off the machine. `sudo morzer restore --force --confirm <installation id>`
  puts one back, locked, under the passphrase as it was then. Its own
  [snapshots and recovery kit](#backups-and-the-recovery-kit) work as on a
  laptop.
- **`sudo morzer doctor`** passes while the service answers, locked or not.

### Serving it under a name

The bundle can serve the manager at `https://<name>` too, through a Caddy
front of its own on the same machine, so a browser reaches it without the
tunnel. Point the name's `A` (and `AAAA`) record at the machine, then:

```sh
sudo morzer secret set acme_dns          # under acme-dns: the registration, then Ctrl-D
sudo morzer config set domain=x7.m.example.net cert_issuer=acme-dns
sudo morzer config set --set-file allow=allow.txt     # optional, below
sudo morzer apply
```

| Parameter | Default | |
|---|---|---|
| `domain` | empty | the name; empty runs no front, and nothing listens beyond loopback |
| `front` | `caddy` | `caddy`, the bundle's own, or `external`, a front of yours on the same machine ([below](#behind-a-front-of-yours)) |
| `cert_issuer` | `acme` | `acme` (Let's Encrypt, which needs port 80 reachable while it checks), `acme-dns` (a wildcard over the name's parent, the `acme_dns` secret) or `internal` (Caddy's own CA, for a machine the internet can't reach) |
| `allow` | empty | the addresses the front answers, one IPv4 or IPv6 address or CIDR range per line, `#` starting a comment; empty answers every address |
| `https_port` | `443` | the port the front listens on, when 443 is taken; the address is then `https://<name>:<port>` |

A change of `domain` takes `sudo morzer apply`, which starts Caddy, or removes
it once `domain` is empty again, and restarts the service, so unlock it
afterwards. `allow` and `cert_issuer` restart Caddy alone, `https_port` the
service too.

- **Its own parent, never the fleet's.** Under `acme-dns` the certificate is
  a wildcard over the name's parent, `*.m.example.net` for
  `x7.m.example.net`, as for [servers and relays](server/certificates.md),
  with a registration of its own. Any machine that holds the key of the
  wildcard over a parent can pass for every name under it, so with the
  manager under the fleet's parent a server or relay could stand in for it
  and relay your passkey sign-in to the real one. Set the secret and
  `cert_issuer` before the `apply` that sets `domain`: one `apply` under
  `acme` puts the name in the logs for good.
- **The name is not a secret.** The wildcard keeps it out of the Certificate
  Transparency logs, where `acme` puts it, but every visit still sends it in
  the clear, in the DNS lookup and in the TLS SNI. Anyone who learns it finds
  the manager's sign-in, which is what the passphrase, the login factor and
  the per-address sign-in limits are for.
- **`allow` is the strongest gate, and costs nothing.** Any other address gets
  no answer at all: the connection is closed before the manager sees the
  request. Your own servers' exit addresses make a good list, with your
  browser going out through your own network. A home or mobile address that
  changes locks you out until you edit `allow` over SSH. Tickets' one-liners
  then fetch from the name, so run them from an allowed address too.
- **Passkeys are bound to the name** they were enrolled at: one enrolled at
  `localhost:8470` doesn't sign in at the name. Sign in there with TOTP and
  the passphrase, which work at both (set TOTP up over the tunnel first if
  you have none), then enrol a passkey at the name too.
- **The tunnel still works**: the service still answers `localhost:8470`, the
  way in when the front doesn't.
- **The front** sets `X-Forwarded-For` to the address the connection came
  from and drops any a client sends, which the per-address limits rely on;
  it caps request bodies at 32 MiB, cuts off a client that sends slowly, and
  speaks HTTP/1.1 and HTTP/2 alone. Under `acme` port 80 opens only while the
  CA checks; under `acme-dns` and `internal`, never.

#### Behind a front of yours

Where a TLS front of yours already holds the machine's 443, such as a Caddy
serving other names, `front=external` has the manager answer the name and
runs no front of the bundle's: yours passes requests on to it.

```sh
sudo morzer config set domain=x7.m.example.net front=external
sudo morzer apply
```

```caddy
x7.m.example.net {
	request_body {
		max_size 32MiB
	}
	reverse_proxy 127.0.0.1:8470
}
```

- **On the same machine:** the service listens on its loopback alone, so
  yours runs there too, as a process or a container on the host's network.
- **As Caddy does by default:** the browser's `Host` passed on, and
  `X-Forwarded-For` set to the connection's address, replacing any the
  client sent (no `trusted_proxies`). The manager trusts that header from
  `127.0.0.1` alone and limits sign-in failures by it; a front that passes
  a client's own lets anyone pick the address they're limited as.
- **The certificate, `allow` and the rest are yours:** `cert_issuer` and
  `allow` do nothing here. The same advice holds: a name under a parent of
  its own, never under a wildcard the fleet's machines hold.
- **Another port:** `https_port` names the one yours serves the name on, when
  it isn't 443.
- **Without the bundle,** with uv, serve it with `--origin https://<name>`
  (or `DOTDASH_MANAGER_ORIGIN`) behind such a front.

### For development

From `images/manager/`, with morzer and age on your `PATH`:

```sh
(cd web && npm ci && npm run build)             # the web UI, which the service serves at /
uv run dotdash-manager serve --data ./data      # http://localhost:8470
```

`npm run dev` in `web/` serves the UI with live reload on a port of its own,
passing `/api` on to the service.

### Through a proxy

Every request the manager makes, to the bucket, to Telegram, to acme-dns and
to the registry it reads each kind's newest release from,
can leave through a proxy instead of its own address, so the bucket's log
names the proxy's: `http://`, `socks5://` or `socks5h://`, with a login
before `@` or none. Nothing then goes directly, and its own loopback stays
its own.

```sh
# on a server or VM, the bundle (morzer 0.20 or later)
sudo morzer secret set proxy <<'END'
socks5h://user:pass@203.0.113.9:1080
END
# on a laptop, Compose: an env file of your own, beside compose.yaml
echo 'DOTDASH_MANAGER_PROXY=socks5h://user:pass@203.0.113.9:1080' > proxy.env
printf 'services:\n  manager:\n    env_file: %s/proxy.env\n' "$PWD" > proxy.yaml
docker compose -f bundles/manager/compose/compose.yaml -f proxy.yaml up -d
# for development
uv run dotdash-manager serve --data ./data --proxy socks5h://…
```

A proxy that doesn't answer fails the manager's reads and publishes, which
Apply and the machines' page then say, rather than sending them directly.
The value reaches the service as a variable, which `docker inspect` shows to
root on that machine.

## First run

The first start prints a one-time setup code to the log, as Jupyter does with
its token: entering it proves you can read the log, so nothing else on the
machine can set the manager up before you. Then:

1. **A passphrase**, at least 12 characters: four or more random words. It
   seals everything, and nothing gets around it: lost, only the
   [recovery kit](#backups-and-the-recovery-kit) brings the network back.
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

The [mirror](#backups-and-the-recovery-kit) has one credential for the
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
  there, or runs [`bootstrap.sh`](index.md#what-every-machine-needs) first.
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

## Devices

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

A device gets its id when it is added and keeps it from then on, moved to
another group too, where it gets that group's links and subscription URL and
its old ones stop working; one revoked and added again gets a new id, so new
links. **Rename** keeps its id too, so its links and subscription URL: only
its name on the servers changes, with Publish. Until then its row shows the
new name, renamed, and what it was. A device moved stays one row too, and
says the group it is moving from; one renamed as well says its old name
beside it. Its old links keep working, and show under its links, until
Publish.

A device being revoked moves under **Leaving at Publish** at the table's
foot, with **Keep**, which takes the revoke back in the draft: the device
returns as live has it, with its id, so its links, its desktop and its pools
(those the draft still has). The rest of the draft stays as it is, where
**Discard** would drop every edit. Keep can't bring back a device whose
revoke is published: add it again, with a new id and new links. If the list
was out of date (the revoke taken back elsewhere, or the device gone), Keep
says so and the list shows the device as it is now.

**Show links…** asks for a fresh sign-in, then shows the device's
subscription URLs in a dialog of their own, one per host it enters through,
with the QR code of the one picked and a copy button on each; the URL itself
is copied, never printed. It says so while the draft changes them: each
server's of its group that applied the keys, one burnt or whose row says
down last, then each relay's. Every one serves the same
subscription. A client machine gets them all, and tries each in turn. With
subscriptions off, `client-config` on a server prints its links.

**Groups** shows a card per server group: the relays that carry it, its
devices and the servers it reaches, and its **Direct links**. Those are the
network's setting (Settings, General) unless the group sets its own, with
**Edit…** in the card's menu: so one group's devices may reach their servers
straight while another's go through relays alone. A group whose setting the
draft changes says so until Publish. A group with no device left can be
removed from the same menu. A relay may likewise be **standby** in some of
its groups and a regular relay in the rest (its settings, on Machines).

**Pools** limit which relays and CDN hosts a device gets: a device in a pool
gets its pools' and those in no pool, as the servers'
[`pools`](server/devices.md#pools) takes them. Their members are picked, never
typed, in the pool's dialog (**New pool**, or **Edit** on its card): the
devices, each relay's own host, which the manager knows from the relay's
facts, so a relay shows there once its facts are read, and the
[CDNs](#cdns), each whole, with the hosts a relay's facts report that no CDN
holds. A pool also shows the relays held from it:
[burnt for that pool](#burnt-for-a-pool) by the canaries speaking for it.
**In no pool** lists the devices in none and the hosts every device gets.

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

## Burnt relays

Before every fleet publish, each minute, each canary reports whether each
path to each of its targets gets through: a server it watches, or a relay it
watches in one group. A relay's readings are those of it in every group.
When every canary's every reading of a relay got through none of its paths
three readings in a row, the manager takes every path of that relay off in
the servers' `relay_flags`, and the relay out of their `pools`, and says so.
It stays in their `relays`: out of them, the servers would no longer know its
id, and its canaries could never get through it again. A reading counts
only beside the newest of the other canaries watching the same relay within
90 minutes, so a canary gone quiet can't hold the relay up with an old
success.

Devices stop getting its links at their next subscription refresh. The relay
keeps its own document and its canaries keep watching it, so a single reading
that gets through brings it back. To replace it, add a relay on a fresh
address, then remove the burnt one.

The verdict also says what the relay's own fleet row says of it. A relay whose
row is fresh and whose services all run is blocked on the way, and a new
address is the fix. One whose row has gone quiet for three hours, or whose
services aren't all running, is likelier down than blocked: the verdict says
to fix it first.

- **A canary whose own network is down says nothing**, given a `control_url`:
  a site its network reaches without dotdash. Without one, an offline canary
  looks like a burnt relay.
- **A canary's clock may run ahead by ten minutes.** A reading stamped further
  ahead doesn't count.
- **Every relay at once is kept.** If every relay would be left out at once,
  the manager keeps them all and says to check the canaries' network.
- **A burnt server is only reported.** Relays reach the servers, so leaving one
  out would cut them off.
- **A relay no canary watches is never judged.** Run canaries where devices
  are: [on a mobile line](canary/index.md#on-a-mobile-line).
- **A group a relay reaches no server of says nothing of the relay.** While
  its own facts don't say it reaches a group, its canaries' readings there
  neither burn it nor take a path off; the verdicts say so. One group failing while another
  gets through, with the relay saying it reaches both, is reported only: its
  leg to that group's servers is down.
- **A canary of an earlier release gets no document** from this manager, which
  sends a `targets` secret it would refuse, and says to update it. Its readings
  count meanwhile, as of its first target.
- **A [CDN-only relay](server/cdn.md#the-cdns-origin-only) is judged by its
  CDNs alone**, which its canaries [check](canary/index.md#a-relays-cdns).

## Burnt for a pool

One verdict per relay suits one canary network. With canaries on two, a home
line and a mobile network say, tick in each canary's settings the pools whose
devices are on its network. Every canary still counts toward the verdict
above; one with pools also counts, apart, toward each of its pools'. When
every canary speaking for a pool got through none of a relay's paths three
readings in a row, while the relay isn't burnt for every canary, the devices
in that pool stop getting it, and no one else's change. The manager does it
through the servers' `pools` alone:

- the relay's hosts leave the pool;
- where they were in no pool, so every device got them, they join every other
  pool, and `held`, a pool of hosts alone, so they are no longer in no pool
  for this one; devices in no pool still get every relay.

A reading of the pool's canaries that gets through brings it back for them.

- **Its paths stay on**, as `relay_flags` has no `off=` per pool: a path
  [blocked](#blocked-paths) is taken off for every device.
- **Burnt for every canary wins**: the relay is burnt as above, whatever its
  pools' canaries say.
- **Every relay a pool's devices get at once is kept**, and the verdict says
  to check the network of that pool's canaries; with one relay, that leaving
  it out gains them nothing.
- **A device in two pools gets what either of them gets.**
- **A pool deleted, or renamed, leaves its canaries**, which count for every
  device again. No canary can speak for a pool named `held`.

## Spare relays

A spare takes a burnt relay's place by itself. Add a relay with `spare` on and
a canary watching it. It gets its document and runs like any relay, but
devices don't get it: every path of it is off in the servers' `relay_flags`,
and it is out of their `pools`. When a relay burns, the first spare that isn't
burnt itself stands in for it, taking its place in the pools; spares a canary
has got through to go first. A spare stands in only while the relay it
replaces is burnt, and each burnt relay takes one.

A relay [burnt for a pool](#burnt-for-a-pool) takes one of the spares left,
which that pool's canaries don't find burnt too. It joins that pool alone and
its paths come on: the pool's devices get it, and those in no pool, while
other pools' don't, as it is listed in one.

## Blocked paths

Short of burnt, a relay can lose one path while its others get through: its
REALITY port cut while XHTTP through its own site still answers, mKCP dropped,
or one path's connections frozen after their first few kilobytes, which a
canary's [freeze download](canary/index.md#what-it-checks) catches. When every
canary watching a relay got through none of its readings on one path three
times in a row, and another path got through, the manager puts that path in
the servers' `relay_flags` as `off=`, by the relay's name. Devices then get
its other links at their next refresh, and a reading where the path gets
through again takes it off.

- **A path blocked on every relay that has it is kept**, as that is likelier
  the canaries' network refusing the transport.
- **A server's blocked paths are only reported.**
- **A CDN in front of a relay goes off alone**, as `off=cdn:<host>`, as a
  host new to its relay does until a canary reads it through, and a paused
  CDN's ([CDNs](#cdns)).
- **A path you take off yourself** goes in the relay's own `off`, and `split`
  likewise, on Machines: the manager writes `relay_flags` whole, so a flag set
  on a server by hand lasts only until its next document.

## A name blocked by SNI

A box can block a server's name by the SNI in each ClientHello, reading one TLS
record at a time. Its canaries see REALITY fail while
[REALITY with its hello split](canary/index.md#what-it-checks) into small TLS
records gets through. After three readings like that in a row, the manager
sets the server's `hello_split`: devices running Xray from their
subscription's config split their REALITY hello to it from their next
refresh, while share links can't carry the split. It goes off once REALITY
gets through again, or once the split fails too. It isn't always on, as the
split hello is a fingerprint of its own. A relay's canaries can find the same
of its site's name: its `relay_flags` line then gets `split` beside
`off=reality`.

## Leaked links

With the `device-traffic` profile on the servers and relays
([server](server/operations.md#device-traffic), [relay](relay/reference.md)),
their facts carry how many bytes each device has moved; a relay counts each by
its [pseudonym](relay/gateway.md#pseudonyms), which the manager maps back. The
manager adds each device's bytes up by day, and names a device whose day
reached five times its median day and at least 2 GB, once it has 7 days to
judge by. With the `device-addresses` profile on the relays
([relay](relay/operations.md#devices-at-several-addresses)), it names a device
at three or more addresses at once on one relay, or on two relays within 15
minutes. Each shows as a warning beside the device. Only counts reach the
manager, never an address, and renewing the device stays yours: a long call or
a big download can look the same.

## Certificates

The facts of servers and relays carry how many days their site's certificate
has left. Under 14, the manager warns: renewal has been failing. Once it runs
out, XHTTP on the site, Hysteria2 and the CDN links stop while REALITY keeps
working, and canaries take those paths off as if they were blocked.

## Exits

With subscriptions on, a server's panel on Topology shows its upstream
exit's IPv4 and the exit's risk score, 0 to 100, as the server last
[asked for it through its upstream](server/operations.md#the-exits-score):
plain to 25, amber above, red above 50. Its tooltip names the network's
type and whether the exit is listed as a proxy, a VPN or hosting. The
manager asks no such service itself; it reads the servers' facts.

A server's page shows each of its
[upstreams lines](server/upstreams.md#order-and-modes) by its tag, up with
its last probe's time or down, and Topology how many of them are up. A
backup line gone dead shows there before the first one fails.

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

## CDNs

A [CDN](server/cdn.md) in front of a relay or a server is one of the
manager's own: what it is in front of, its kind, its hosts and a name. The
relay keeps its profiles, its door's port and its certificates; from 0.28 it
takes its SNI names and its door's edge addresses from its CDNs here. The
manager tells devices which CDNs lead to it. The manager's API holds them (`/api/cdns`):
listed with their state, added, edited, moved to another machine, paused and
deleted, each change in the draft until Publish.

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

- **Its kind.** HTTPS: the CDN fetches the machine's site, a relay's or a
  server's. Door: it fetches a relay's
  [plain-HTTP door](server/cdn.md#a-cdn-that-fetches-in-plain-http), and a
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

### CDNs from before 0.28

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

## Backups and the recovery kit

- **Snapshots** of the sealed store are taken after every publish and daily,
  and kept in the data volume's `backups/` (the newest 30) and in the bucket
  under `backups/manager/` (the newest 30), when the manager's credential may
  write there. Each opens with the passphrase as it was when it was taken.
- **A mirror**, under Settings, Backups and recovery: a second bucket, at
  another provider or in another jurisdiction, so one bucket lost loses no
  backup. The snapshots go there too, and each machine's script adds it as a
  second backup target under the same `backups/<name>/`, its credential in a
  secret of its own (`backup_mirror`), so morzer pushes every backup to both.
  A mirror that refuses a snapshot is reported beside it, and one that doesn't
  answer a script is skipped with a word on your terminal. Documents stay on
  the first bucket alone: every `sync.target` names it, and the manager
  publishes there and reads rows and facts there alone, though morzer copies
  each machine's row and facts beside its backups on the mirror too. A
  machine joined before the mirror
  takes it with Take over again; Apply now doesn't run the script. Scripts
  add a mirror and never remove one: clearing or replacing it shows the
  `morzer backup target remove` to run on each machine, and the backups there
  stay.
- **The recovery kit** is the network encrypted to an age identity you keep
  offline: the only way back from a lost passphrase. Publish waits for one.
  Have an identity made, which shows once, or give the recipient of one you
  keep already, such as the machines' recovery key. Every snapshot carries a
  kit too, made to the same recipient, so no device added since the kit you
  saved is lost: `jq -r .kit <snapshot> | age -d -i <identity>`.
- **To restore**, set a new manager up with Restore: a snapshot and its
  passphrase, or the kit decrypted
  (`age -d -i <identity> dotdash-manager-recovery-kit.age`) and a new
  passphrase.
- **Each snapshot** says why it was taken: after a publish, after
  auto-apply, daily, or by hand. **Show all** lists the ones kept here by
  day and time, in UTC.
- **The passphrase** changes under Settings, Backups and recovery, beside
  the kit, as it seals every snapshot: the current one, then the new one
  twice. The manager then restarts locked; see
  [Sharing it](#sharing-it-and-taking-someone-off).
- **Verify**, on the Snapshots card, reads the newest snapshot back from the
  bucket and from the mirror and opens it as Restore would, with the master
  key the unlocked manager holds: a copy that went up is then known to
  restore, and whether it holds the network publishing now. The manager
  verifies daily too, after its daily snapshot. It never sees your recovery
  identity, so a kit is only known to be there: open one offline now and
  then (`jq -r .kit <snapshot> | age -d -i <identity> | jq .revision`).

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
upstream line, each with its last 24 hours. The relay's leg and the line are
the figures those machines report; the way to the entry is what the round
trip leaves, marked "about", unless the canary times it itself. The new
connection splits into the tunnel's setup and the site's two round trips,
beside the canary's own direct fetch. Under it, a line or two on what stands
out. A figure that is missing, or from a release before 0.29, is never
guessed: the bar stays whole and says why. A relay that doesn't report which
server it picks is taken to use its fastest live leg, and a server's line by
failover, its default; the tips say "assumed" where they do.

## Locking

Every start leaves the manager locked: an update, a reboot, a crash. Until the
passphrase unlocks it, it answers nothing but its status, setup, restore and
unlock, and **nothing renews**. Sessions don't survive a restart either. Lock,
in the UI's top bar, asks once, then ends the process, and Compose starts it
again, locked.

A machine whose document passes its expiry keeps running what it applied: it
refuses only a new document that has expired already. Documents are valid for
30 days and renewed every 3, so a machine has weeks left whenever the laptop
sleeps. Stop the manager when you don't need it, and keep full-disk encryption
and encrypted swap on its machine: unlocked, everything is in its memory.

## Lost access

- **A lost passkey**, with TOTP still there: sign in with a TOTP code and the
  passphrase, enrol a new passkey and revoke the old one, under Settings,
  Login. Recovery codes made there sign in with the passphrase too, each once.
- **Every factor lost**: "Lost access?" on the sign-in screen prints a
  one-time code to the service's log (`docker compose -p dotdash-manager logs
  manager`, or `sudo morzer logs manager`). That code, within 10 minutes,
  and the passphrase reset every login factor and session, and you enrol a
  new one.
- **The passphrase lost**: only the recovery kit, on the setup screen of a new
  manager. Without it, every machine needs a new authority, and devices lose
  their links.

## Sharing it, and taking someone off

The manager has one operator: whoever holds the passphrase and a login
factor. To run it with someone else, give them the passphrase and a TOTP
code once (a shared password-manager vault holds both), and have them enrol a
passkey of their own under Settings, Login, from their own browser. Each
passkey revokes on its own.

To take someone off, revoke their passkey, turn TOTP off and enrol it again,
make new recovery codes, then **Change…** the passphrase under Settings,
Backups and recovery. A
new passphrase comes with a new master key, so a snapshot from before, which
the old passphrase still opens, opens nothing sealed after it. The manager
then restarts locked, ending every session, theirs too. What they saw while
signed in stays seen: the bucket's credential is one to rotate, and the
authority's signing key, which every machine pins, one only a new authority
replaces.

## Renaming a machine

**Name**, at the top of a machine's **Settings** (S on its page), renames it
in the manager at once, and nothing changes on the machine itself. The field
says as you type whether the name is free and well formed: lowercase letters,
digits and dashes, up to 24 for a relay and 32 for the others. Save renames
it first, then puts the dialog's other changes in the draft, as its foot
says, and opens the machine's new page. The rename isn't part of the draft,
so Discard doesn't undo it: the **Undo** in its toast renames it back as it
was, the name its devices see too.

- It stays in the folder on the target it joined under, `backups/<old name>/`,
  which its settings, its backup targets and its own credential name. Its
  page shows the folder once it differs from its name, and a Take over again
  keeps it there.
- The canaries watching it and the relays going via it follow it; a canary
  keeps its ids on the servers, and a client machine its password. It keeps
  its record too: a burnt relay stays burnt.
- The documents that name it, a watching canary's line and a canary's name on
  the servers, go out with the next round's auto-apply, or with Publish while
  auto-apply is off. A canary's readings of it pause until it takes its new
  line, a round or two, which counts neither way.
- Its history goes on: what was kept under its former names reads as its
  own, as a target and, for a canary, as the one reading. Its charts mark
  each rename, from this release on: one made before shows no mark, as the
  manager kept no time for it.

No device sees a server's, canary's or client machine's name. They do see a
relay's: its own name, given at install, is the `r1` in `r1 · reality`, and
a rename in the manager alone leaves it as it was (its page says what devices
see). **Also in its devices' links** sends the new name there too, with
Publish: every device through it shows the new name at its next subscription
refresh. The servers derive the relay's id from that name, so the relay and
its servers change it in the same Publish; its devices may go without it for
a minute or so while each applies its document. This needs the relay at
0.28.0 or later, which lets its document set its name: an older one keeps
its own name in its links, and Apply says to update it, or to set `name` on
it by hand.

A group can't be renamed: its keys and every device's links are made from its
name, so a renamed group is a new one.

## A rebuilt machine

A machine installed afresh has a new installation id, signing key and age
identity; one brought back from its backup (`installation import`) keeps its
id but has a new key and identity. Either way the manager's documents don't
decrypt there. Make an install ticket for it under the same name: on a machine
installed already, its script only points it at the manager, and the next
Publish sends it its document.

- **A server** comes back with its group's keys and devices from its first
  document, so devices keep their links and subscription URLs.
- **A relay installed afresh** comes back with new keys and a new nonce, so its
  line and its id on every group change, and devices' subscriptions pick up
  its new links. One [moved from its backup](relay/operations.md#move-a-relay)
  keeps its keys, nonce and line.

## A lost server

A server lost with no backup comes back with its group's keys and
`relay_seed`, so devices keep their links and relays their ids: bring up a new
machine, point the server's domain at it, and install it by a ticket under the
server's name, with its domain and upstreams. Relays reconnect once its DNS
points at the new address.

## Leaving the manager

A machine's release ticket turns its sync off: it keeps what its last document
set, and `morzer config set` works on those values again. Its backup targets
stay, the mirror's too, until `morzer backup target remove`. Then remove it on
Machines. Read `relay_flags` and `hello_split` on the servers afterwards: what
the manager set there stays until you edit it. The recovery kit holds every
key and id.

## What it leaves alone

The upstreams, ports, profiles, domains and anything else a machine alone
knows stay the operator's, set on that machine. A value the manager sets is
refused by `config set` on the machine while sync is on; `--force` changes it
until the next document. A relay's own keys, `name` and `nonce` stay its own
too.

Give every server of a group the same profiles and transport ports: each
server's links name the others with its own `https_port`, XHTTP with REALITY,
mKCP and Hysteria2 ports, and the manager says when they differ.

To change a relay's transports, change them on the relay: a profile, a port,
and before 0.28 `cdn_hosts`. Its facts carry its new line after the apply, and the manager's
next round puts it in the `relays` of every group it serves; devices get the
new links at their next refresh. Which parameters go into the line is in the
[relay reference](relay/reference.md#what-changes-the-relays-line). Its
CDNs are the manager's to name: its `cdn=`, `origin=` and `cdn-only` words
are rewritten from them ([CDNs](#cdns)), the rest of the line kept.
