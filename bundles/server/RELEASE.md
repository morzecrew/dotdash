# dotdash 0.26.0

Nothing needs doing before updating from 0.25, and `morzer rollback` back to 0.25.0 works. It needs morzer 0.18.0 or later, as 0.25 did.

- **A backup stops nothing:** the one before an update included, it no longer stops Caddy, so new tunnels keep connecting while it runs.
- **An update restarts Caddy within a second of Xray,** not five, and a stopped Caddy exits within about 2 s instead of the 10 an open XHTTP stream held it: new tunnels connect again that much sooner.

```sh
sudo morzer update --stage
sudo morzer update --to 0.26.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
