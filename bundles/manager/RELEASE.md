# dotdash-manager 0.25.0

Update the manager before any machine: its image carries morzer 0.21.0, and a machine that ran morzer 0.21 publishes fleet rows a manager on morzer 0.20 can't read. The bundle needs morzer 0.20.0 or later on its own machine, as 0.24 did.

**Going back is a restore of the pre-update backup, never `morzer rollback`.** The first unlock on 0.25.0, or a restore, writes `manager.key` again in forze's key-file layout, under the same passphrase and a new master key, which 0.24 can't open. Snapshots from before still restore with their passphrase. Take a snapshot after that first unlock, so Verify has one to open.

Then, on each machine joined before: `sudo morzer self-update` for morzer 0.21, its own update, and **Take over again** on its page. Its new ticket has it update itself by kind and hour, report every minute, read the sync hint, take the release control, and, for a relay, sync through its tunnel where you switch it on.

- **Checks**, in the sidebar: the fleet's security and recovery, rule by rule, with evidence and a fix. **Verify** reads the newest snapshot back from the bucket and the mirror, daily, and opens it as Restore would. **Diagnostics** saves one support snapshot, allowlisted, with names by pseudonym.
- **Deployments**, under Apply: each time documents went out, and what each machine did with its own.
- **Machines update themselves**, servers at 02:00 UTC, relays at 04:00, canaries at 06:00. Under Settings, Network, **Hold every machine's updates**, or **Every server's release** (relay's, canary's) moves a whole kind to a release with one Publish; a machine's own **Release** holds it or names its release. A release a machine leaves staged gets **Update to …** on its page.
- **A sync hint**: after each publish, the manager changes a name in your acme-dns zone, which machines read each minute. Register it on the machine running dotdash-utils 0.2.0's acme-dns, `sudo morzer task run register --output -- --hint`, and paste the line it prints on the Sync hint card.
- **A history**, sealed under the passphrase: each round for 7 days, by the hour for 90, charted on a server's or relay's page.
- **Telegram alerts**, once a bot token and a chat are set under Settings, Alerts.
- **A name of yours over HTTPS**, through the bundle's own Caddy front, once `domain` is set (`cert_issuer`, `allow`, `https_port`; the `acme_dns` secret for `cert_issuer=acme-dns`), or behind a TLS front of yours on the same machine with `front=external`. A passkey works at the name it was enrolled at: enrol one there too. TOTP with the passphrase, and the SSH tunnel, work at both.
- **A proxy** for every request it makes, to the bucket, Telegram and acme-dns: the `proxy` secret.
- **Limits per address:** a stranger who reaches it can no longer lock you out. Failed sign-ins, unlocks, codes and tickets lock only the address they come from (an IPv6 /64).

```sh
sudo morzer update --stage
sudo morzer update --to 0.25.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
