# dotdash 0.29.0

Update the manager first: it reads the new figures, and its latency split needs them. Nothing needs doing on a server before updating from 0.28, and `morzer rollback` back to 0.28.0 works while `upstream_probe_url` is left at its default: unset it first if you set it. It needs morzer 0.18.0 or later, as 0.28 did.

- **An upstream's delay drops by about one round trip:** the gate times each line by the new `upstream_probe_url`, plain HTTP by default, where it fetched `probe_url` over HTTPS and timed the TLS handshake too. `probe_url` is the health check's alone.
- **Its facts carry `upstream_mode`,** so the manager's **Where the time goes** knows which line carried a canary's reading.

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.0
```

### Added

- A server's facts carry its `upstream_mode`, for the manager's latency split to tell which line carried a reading.

### Changed

- The gate times each upstreams line by `upstream_probe_url`, plain HTTP by default, so a line's delay is about one round trip through it, where `probe_url`'s HTTPS added the TLS handshake, a second. `probe_url` is the health check's alone.
