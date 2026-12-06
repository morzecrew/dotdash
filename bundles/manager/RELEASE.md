# dotdash-manager 0.30.0

**Nothing needs doing before updating from 0.28 or later, but going back is a restore, not `morzer rollback`:** 0.30 keeps fields 0.29 refuses (the Updating setting, a rollout in waves), so `morzer rollback` is refused and the pre-update backup takes it back. It needs morzer 0.20.0 or later on its own machine, as 0.29 did.

**Publish once after updating if auto-apply is on.** Before 0.30, the round after a Publish sent every machine its document again without its release, so a release or hold set in the manager went back to the machine's update timer. 0.30 sends what Publish does; the next Publish, or Apply's renewal, puts each release back.

- **Updates in waves:** a release named for more than one machine goes out one server of each group at a time, then half the relays, then canaries and clients. A failed update, a refused document or a slow wave pauses it; the Overview and Apply offer **Go on now** and **Stop**.
- **Updating, not Down:** a machine mid-update, mid-sync or restarting reads **Updating** in blue, as its Release tile, for up to **Updating for at most** (Settings, Advanced; 30 minutes by default). It stays out of What needs you and alerts nothing; a relay's leg to it reads **waits for** it; it keeps its place in its group, so auto-apply sends its relays nothing meanwhile.
- **A device's Edit** holds its name, group, pools and desktop; a move to a group holding the name is offered disabled. Its Links name each link by its server or relay.
- **Edit** with a pencil on machine and CDN pages (E on a machine's page).
- **Fixed:** Down and refused are red everywhere; a facts problem is said once, without the installation's id; a row read between its write and its signature's reads again before it is called unverified.

```sh
sudo morzer update --stage
sudo morzer update --to 0.30.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
