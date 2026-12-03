# dotdash-relay 0.26.0

Nothing needs doing before updating from 0.25, and `morzer rollback` back to 0.25.0 works. It needs morzer 0.18.0 or later, as 0.25 did.

- **A backup stops nothing:** the one before an update included, it no longer stops Xray or the own-site Caddy, REALITY's target, so new tunnels keep connecting while it runs. On a relay without the own-site profile, `doctor` notes two volumes it declares and doesn't define, `caddy_data` and `door_log`: harmless.
- **A stopped Caddy exits within about 2 s,** instead of the 10 an open XHTTP stream held it, so new tunnels connect again that much sooner after an update.

```sh
sudo morzer update --stage
sudo morzer update --to 0.26.0
```

### Fixed

- A backup, the one before an update included, no longer stops a server's Caddy, a relay's Xray or own-site Caddy, a canary's probe or a client's proxy: no new tunnel connected while it ran. An update's restart of Caddy follows Xray within a second, not five.

- A server's or relay's Caddy, stopped by an update, exits within about 2 s, not the 10 s an open XHTTP stream through it held it: new tunnels connect again that much sooner.
