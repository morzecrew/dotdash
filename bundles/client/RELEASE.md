# dotdash-client 0.41.0

Nothing changes in the client but its xray image, which now restarts on a Unix socket after it is killed; the client listens on none. This release carries Unix sockets and the `shaper` profile for servers and relays, and manager fixes.

Like 0.40, it needs morzer 0.26.0 or later. Nothing needs doing before updating from 0.40, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.41.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
