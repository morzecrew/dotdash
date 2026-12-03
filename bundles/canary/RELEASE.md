# dotdash-canary 0.26.0

Nothing needs doing before updating from 0.25, and `morzer rollback` back to 0.25.0 works. It needs morzer 0.17.0 or later, as 0.25 did.

- **A backup no longer stops the probe:** the one before an update included, it copies the probe's readings live, so its checks go on while it runs.

```sh
sudo morzer update --stage
sudo morzer update --to 0.26.0
```

### Fixed

- A backup, the one before an update included, no longer stops a server's Caddy, a relay's Xray or own-site Caddy, a canary's probe or a client's proxy: no new tunnel connected while it ran. An update's restart of Caddy follows Xray within a second, not five.
