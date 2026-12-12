# dotdash-canary 0.36.0

**Nothing changes on a canary.** Its Xray image is rebuilt from the same Xray 26.11.9, with a change to how a client fetches its subscription at start, which a canary doesn't do. Like 0.35, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.35, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.36.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
