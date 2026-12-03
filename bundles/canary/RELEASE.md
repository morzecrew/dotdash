# dotdash-canary 0.25.0

Update the manager first: it carries morzer 0.21.0, and a machine that ran morzer 0.21 publishes fleet rows an older manager can't read. From 0.24, nothing needs doing before updating. From this release on, `morzer rollback` back to 0.24.0 works and an unattended update may install a release; a canary before 0.24.0 takes 0.24.0 by hand first, as its notes say. It needs morzer 0.17.0 or later, as 0.24 did.

- **It checks its targets all the time,** in a new `probe` service: each path every minute (`check_interval`), its freeze checks and burst every 10 (`freeze_interval`), and each CDN hourly (`cdn_interval`), as a CDN bills what crosses it. `facts` answers in seconds with each target's latest reading. On a metered line, raise them as their descriptions say.
- **Its health check passes while any target gets through,** naming the blocked ones, so one blocked target no longer fails its install or an update.
- **Its facts say why a CDN failed:** unreachable, its download stalled, or its upload stalled.
- **It updates itself** at 06:00 UTC, after the servers and relays, once you **Take over again** on its page in the manager.

The sync hint and the manager's release control need morzer 0.21 on the canary:

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.25.0
```

### Added

- A canary checks its targets all the time, in a `probe` service: each path every minute, its freeze checks and burst every 10, and each CDN, which bills what crosses it, hourly (`check_interval`, `freeze_interval`, `cdn_interval`). `facts` answers in seconds with each target's latest reading and when it began.

- A canary's facts say why a CDN in front of a relay failed: unreachable, its download stalled, or its upload stalled. The manager shows it beside the CDN in the canary's reading.

### Changed

- A relay and a canary may now install a release unattended, as a server may: going back from this release to an earlier one loses nothing. A relay before 0.19.0, or a canary before 0.24.0, takes 0.24.0 by hand first.

### Fixed

- A canary failed its health check, and so its install and every update, while any one of its targets was blocked, which is what a canary watches for. It passes now while any target gets through, naming the blocked ones, and `doctor` fails, as before, when none does.
