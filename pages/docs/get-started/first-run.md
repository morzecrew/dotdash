# Set it up

The first start sets up a passphrase, a login factor, the bucket, the
authority and a recovery kit. Then you bring the machines in. To bring back a
manager you had, choose **Restore** on the setup screen instead
([Restoring](../operate/access.md#restoring)).

## Setting it up

1. Enter the **Setup code** the service printed to its log.
2. Choose a passphrase of at least 12 characters, such as four random words.
   Press **Seal and continue**.
3. Enrol a login factor: a passkey, or a TOTP code used with the passphrase.
   Linux browsers have no built-in passkey. Use a security key, a phone, a
   password manager, or TOTP.
4. Work through the checklist on the Overview:
    - **Bucket**: the target (`s3://<bucket>/<prefix>`) and the manager's
      morzer credential document. **Test** reads the target. The credential is
      never shown again.
    - **Signing authority**: the key every machine pins and the age identity
      their facts are encrypted to. **Make them here**, or **Paste my own**
      (a key from `minisign -G -W` or `morzer state key generate`, an identity
      from `age-keygen`). They can't change once a machine follows them.
    - **Recovery kit**: required before the first Publish.
5. [Take over a running network](#take-over-a-running-network), or
   [start a fresh one](#start-a-fresh-network).

!!! warning
    Nothing gets around the passphrase. If you lose it, only the
    [recovery kit](../operate/access.md#backups-and-the-recovery-kit) brings the network
    back.

## Bucket credentials

Each machine keeps its documents, row, facts and backups under
`backups/<name>/`. That prefix is its `sync.target` and its backup target. The
manager's snapshots live under `backups/manager/`, so no machine may be named
`manager`.

| Whose | List | Read | Write | Delete |
| --- | --- | --- | --- | --- |
| the manager's | the target | everything under `backups/` | each machine's `backups/<name>/state/`, and `backups/manager/` | each machine's `backups/<name>/state/` (old documents), and `backups/manager/` (old snapshots) |
| a machine's | `backups/<name>/` | `backups/<name>/` | `backups/<name>/` (its row, facts and backups) | `backups/<name>/` (old backups) |

Paste a machine's own credential, scoped as above, when you add it or make its
ticket. Without one, the ticket warns that the manager's goes in.

!!! warning
    A seized machine holding the manager's credential can delete every
    machine's documents and backups. Give each machine its own credential.
    Turn on versioning or Object Lock where the bucket has them.

The [mirror](../operate/access.md#the-mirror) takes one credential for everyone. Scope
it to `backups/` (list the target, read, write and delete under `backups/`),
with versioning or Object Lock on.

Credentials, the bot token, the sync hint's registration and upstreams are
write-only rows. **Set…** adds one, **Change…** replaces it, and the row's
menu drops it.

## Tickets

A one-time ticket takes over, installs or releases a machine. It is a
one-liner for your terminal:

```sh
curl -fsS http://localhost:8470/api/t/<ticket>/script | ssh root@<host> sh | curl -sS --fail-with-body --data-binary @- http://localhost:8470/api/t/<ticket>
```

A machine's tickets are under **Actions**, **On the machine**:

| Item | What it does |
|---|---|
| **Install** | Installs a new machine. Asks for its domain, a server's upstreams, and a server's or relay's certificate. |
| **Take over** | In place of **Install**, for one set up by hand already: reads it and joins it. |
| **Take over again** | Reads the machine anew and joins it again. |
| **Sync now** | Fetches and applies its newest document. |
| **Release from the manager** | Turns its sync off ([Leaving the manager](../operate/machines.md#leaving-the-manager)). |

- Edit **How you reach it as root** for an address, a port
  (`ssh -p 2222 root@<host> sh`), `ssh <host> sudo sh`, or a jump host
  (`ssh -J <jump> root@<host> sh`). A jump host keeps your address out of the
  machine's login records.
- The script runs [`bootstrap.sh`](index.md#what-every-machine-needs) where
  morzer, sops, age or Docker is missing.
- The script carries the machine's bucket credential. Run it only through the
  pipe.
- A ticket's script can be fetched within 10 minutes, and its output posted
  within 30 minutes of that. Scripts are safe to run twice, on a new ticket.
- A restart of the manager ends every ticket.
- Closing the dialog doesn't stop the run.

## Take over a running network

Take each machine over by its ticket (**Take over**, on Machines): relays
first, then servers, then canaries. **Take over instead**, in **Add machine**,
opens it with the name and kind typed there. Nothing changes on a machine until
its first document.

- **A relay** keeps its `name`, keys and nonce, so its line stays the same.
  The manager reads its groups, `server_link`, `ipv6`, `tunnel_group`, `via`,
  `via_link`, `via_fingerprint` and `cdn_only`. Its `cdn_hosts` and
  `http_origin_host` become unnamed CDNs, with `http_origin_from` as their
  edge addresses.
- **A server** becomes its group, named by its `name` or the ticket. The group
  keeps its keys, `relay_seed`, devices, ids and `desktop` flags, so devices
  keep their links. Its `relay_flags` and `relays` set each relay's `off=`,
  `split`, `standby` and order.
- **The first server** sets the network's `subscription`, `direct`,
  `cdn_extra` and `pools`. A later server with another `direct` keeps it for
  its group.
- **A canary** needs what it watches named in its ticket. Its first `targets`
  id is kept. A device line with that id becomes `canary-<name>`.
- **acme-dns** (kind **Acme**) keeps its `register_token`. What the servers
  and relays taken over hold as `acme_dns` becomes their parents'
  registrations ([Certificates](../guides/certificates.md#following-it-from-the-manager)).
- **Client machines** stay run by hand.

Then open **Apply** and aim for an empty diff. Publish waits for the facts of
every machine taken over.

## Start a fresh network

1. Under **Devices**, **Add group**.
2. Add devices. A name needs to be free in its group only.
3. On **Machines**, **Add machine** with its kind, settings and own bucket
   credential. Run its **Install** ticket:
    - **a server** needs its domain and upstreams. **Rows** lists them in
      order: **Edit** opens one with the fields its way out needs.
      **Lines** takes the `upstreams` secret's text, to paste from another
      server. Upstreams are never kept;
    - **a relay** needs its domain;
    - **Certificate**, for a server or relay, is Let's Encrypt, or Let's
      Encrypt over DNS where the manager follows
      [acme-dns](../guides/certificates.md#parents-from-the-manager);
    - **a canary** needs the servers and relays it watches. Its script carries
      its first document once one of them has facts.
4. **Apply**, then **Publish**.

On a machine installed already, the script only points it at the manager.

To copy a machine, use **Add a server like …** or **Add a relay like …** in
its **Actions**. It opens **Add machine** under the next free name (`a1`
makes `a2`). A second server is the group's fault tolerance. The provider,
address date, credential, CDNs and pools aren't copied. Give the domain and
upstreams again in its install ticket.

## Troubleshooting

- **A takeover is refused**: a second server of a group must hold the same
  keys and ids as the first.
- **Apply shows a value the manager can't keep**: it says why. Take over the
  canary or server it names first. On a server of 0.20, it flags relays sent
  in both the parameter and the secret.
- **The ticket expired**: make a new one.
- **The command died before posting its output**: press **Cancel the ticket**
  so its script can't be fetched again.
