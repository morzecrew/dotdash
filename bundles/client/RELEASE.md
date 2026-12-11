# dotdash-client 0.34.0

**dotdash-client runs natively on a Mac**, under launchd, with no Docker: a TUN sends the whole Mac through dotdash, with a pf kill switch that lets nothing out around it and the proxy port beside it. See [On a Mac](https://morzecrew.github.io/dotdash/latest/guides/client/mac/).

**It needs morzer 0.25.0: run `sudo morzer self-update` first.** On Linux nothing else needs doing before updating from 0.33, and `morzer rollback` back to it works:

- Under the `tun` profile, morzer puts the kill switch's rules in at every boot, before the network, and systemd-networkd no longer deletes them. A unit added by hand from **From boot** is no longer needed: disable it and delete its two files.

A Mac running dotdash-client in Docker Desktop can't take this release, as Compose now runs on Linux alone: `morzer update` refuses it. Remove it, then install natively, as [On a Mac](https://morzecrew.github.io/dotdash/latest/guides/client/mac/) shows.

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.34.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
