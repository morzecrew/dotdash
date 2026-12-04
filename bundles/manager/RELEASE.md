# dotdash-manager 0.27.0

Nothing needs doing before updating from 0.26. **Going back is a restore of the pre-update backup, never `morzer rollback`:** 0.27.0 keeps what 0.26 can't read, such as the Slow path above setting and the activity timeline. The bundle needs morzer 0.20.0 or later on its own machine, as 0.26 did, and its image still carries morzer 0.21.0.

The manager, redrawn on one design:

- **Graphite by default,** one type scale and the same components on every page. Explanations sit in tooltips on what they explain, and charts fade under their lines.
- **Every edit in a dialog:** a device's Links with its QR, Settings, Rename, Move, Pools, Renew and Revoke, and Groups' direct links in an Edit dialog. Tables and cards only read.
- **The Overview charts the fleet** over 24 hours or 7 days against the span before, path success and latency, beside a timeline of publishes, auto-applies and why, snapshots, verifies, renames and checks.
- **Settings › Updates** shows each kind's newest release, its date and whether it rolls back safely, and **Update now** installs it on that kind. A machine's Release tile offers it too and follows it to done.
- **Slow path above,** in Settings › General, 300 ms by default: every latency past it turns amber.
- **Devices at Publish:** one being revoked can be kept until Publish, and one moved to another group reads as moving until then. A renamed device is one Renamed row and one change in Apply, and Undo in the toast renames it back.
- **Diagnostics** shows which pseudonym stands for which machine before you share it. A machine's history marks its renames and carries on across them, and a chart opens to its median, p90 and max.
- **Backups:** the passphrase moved to Settings › Backups and recovery, where each snapshot says why it was taken. Snapshots from before a restart no longer read as "None yet", and canaries and clients aren't counted among the machines to back up.

```sh
sudo morzer update --stage
sudo morzer update --to 0.27.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
