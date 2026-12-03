# dotdash 0.25.0

Update the manager first: it carries morzer 0.21.0, and a machine that ran morzer 0.21 publishes fleet rows an older manager can't read. Nothing needs doing on a server before updating from 0.24, and `morzer rollback` back to 0.24.0 works. It needs morzer 0.18.0 or later, as 0.24 did.

The bundle itself changes only by its images, rebuilt on the same upstream versions. What is new for a server comes from the manager of 0.25.0 once you **Take over again** on its page:

- **It updates itself:** it follows `:stable` and installs each release that may install unattended at 02:00 UTC, before the relays at 04:00 and the canaries at 06:00. In the manager, **Hold every machine's updates** stops it, and **Every server's release** or the server's own **Release** pins it.
- **Documents arrive within about a minute and a half:** it reports every minute, and reads the manager's sync hint each minute, fetching when it changed and hourly otherwise.
- **Its upstream lines are charted** on its page, over 24 h or 7 d.

The sync hint and the manager's release control need morzer 0.21 on the server:

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.25.0
```
