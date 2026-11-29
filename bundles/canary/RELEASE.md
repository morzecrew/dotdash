# dotdash-canary 0.21.0

Released with dotdash 0.21.0, its one change that it is published only as `ghcr.io/morzecrew/dotdash/canary`. Nothing needs doing before updating from 0.20.0, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.20.0 did.

- A machine still following `dotdash-canary` sees no release after 0.20.0: the first line below moves it.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/canary:stable
sudo morzer update --stage
sudo morzer update --to 0.21.0
```

### Removed

- Bundles are published only as `ghcr.io/morzecrew/dotdash/<bundle>`, no longer as `dotdash-<bundle>`. A machine on an old name sees no release after 0.20 until `update.channel` moves: `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable` (`relay`, `client`, `canary` alike).
