# dotdash-relay 0.25.0

Update the manager first: it carries morzer 0.21.0, and a machine that ran morzer 0.21 publishes fleet rows an older manager can't read. Nothing needs doing before updating from 0.24. From this release on, `morzer rollback` back to 0.24.0 works and an unattended update may install a release; a relay before 0.19.0 takes 0.24.0 by hand first. It needs morzer 0.18.0 or later, as 0.24 did.

- **Its facts carry each leg's latency** through its tunnel, to each server of a group or the next relay on the way, measured every minute.
- **It can sync through its own tunnel,** on `127.0.0.1:10811`, so the bucket sees its servers' exits and not its address: **Sync through its tunnel** in its settings in the manager, off by default. It then reads the sync hint through the tunnel too, from the DNS over HTTPS resolver on the manager's Sync hint card.
- **It updates itself** at 04:00 UTC, after the servers, and reports every minute, once you **Take over again** on its page in the manager.

The sync hint and the manager's release control need morzer 0.21 on the relay:

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.25.0
```

### Added

- A relay's facts carry each leg's latency through its tunnel, to each server of a group or the next relay on the way, as its gateway measures it every minute. The manager shows the fastest beside each group on the relay's page, and every leg's in its tooltip.

- A relay can fetch its documents and send its facts and backups through its own tunnel, so the bucket sees its servers' exits and not its address: **Sync through its tunnel** in its settings, set by Take over again while it reaches one of its groups, and undone by a run that reaches none.

### Changed

- A relay and a canary may now install a release unattended, as a server may: going back from this release to an earlier one loses nothing. A relay before 0.19.0, or a canary before 0.24.0, takes 0.24.0 by hand first.
