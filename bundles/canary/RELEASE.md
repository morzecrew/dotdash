# dotdash-canary 0.29.0

Update the manager first: it reads the new figures. Nothing needs doing before updating from 0.28, and `morzer rollback` back to 0.28.0 works. It needs morzer 0.17.0 or later, as 0.28 did.

- **`latency_ms` is one round trip through each path,** the probe's GET again on the connection it kept open, what a device that keeps its connections waits. It was the fetch on a new connection, about three times that, so its charts drop from this release. That fetch is now `first_ms`.
- **`hop_ms` is the network's distance to each entry machine,** a plain TCP connect to the target's own address each round, so the manager measures the way to the entry rather than working it out.
- **The health check takes far less memory:** one Docker command of about 40 MiB for the whole check, where it started one for each try, four at a time. It now checks every target, where with more than four it checked the first four alone, and it fails while the probe service is stopped.
- **On a 512 MB machine, add swap,** a 1 GiB swap file or zram: without it, 1 GiB is the realistic minimum.

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.0
```

### Added

- A canary times its network's distance to each entry machine, a plain TCP connect to its address each round, in its facts as `hop_ms`.

### Changed

- A canary's `latency_ms` is one round trip through each path: the probe's GET again on the connection it kept open, what a device that keeps its connections waits. It was the fetch on a new connection, about three times that, so charts drop from this release.

- A canary's facts carry `first_ms`, that fetch on a new connection with its handshakes.

- The canary's health check, which `status`, `doctor` and every install, update and sync run, uses far less memory on its machine: one Docker command of about 40 MiB for the whole check, where it started one for each try, four at a time.

### Fixed

- The canary's health check checks every target: with more than four, it checked the first four alone and counted the rest as getting through, so `doctor` passed with every target blocked.
