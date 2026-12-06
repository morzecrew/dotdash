# dotdash-relay 0.30.0

**Nothing needs doing before updating from 0.29,** and `morzer rollback` back to it works while `gateway_interval` is unset: 0.29 doesn't know it, so unset it before going back. It needs morzer 0.18.0 or later, as 0.29 did.

- **`gateway_interval`** sets the seconds between the gateway's rounds, 60 by default. A device added or deleted on a server reaches the relay within it; shorter costs a request per group and leg each round.

```sh
sudo morzer update --stage
sudo morzer update --to 0.30.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
