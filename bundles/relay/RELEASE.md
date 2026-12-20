# dotdash-relay 0.41.0

**Xray and the relay's Caddy pass connections to each other over Unix sockets in memory** instead of the Docker network, so the site and CDN links take less CPU per MiB, and pages stay quicker behind another device's big download. Nothing to set. The xray image now restarts on its socket after it is killed, as it would on a port.

**The `shaper` profile caps everything the relay sends** at `shaper_rate` Mbit/s, shared flow by flow, so one device's long download can't fill a small relay's CPU and slow every other device. It is off until you add the profile; set the rate to about 90% of what the relay sends at full CPU or its plan's port speed, whichever is lower:

```sh
sudo morzer config set installation.profile=<its profiles>,shaper shaper_rate=<Mbit/s> --wait
```

Like 0.40, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.40, and `morzer rollback` back to it works; with the `shaper` profile on, take it out first, since 0.40 doesn't know it.

```sh
sudo morzer update --stage
sudo morzer update --to 0.41.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
