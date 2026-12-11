# dotdash-canary 0.35.0

**Nothing changes on a canary.** Its Xray image is rebuilt from the same Xray 26.11.9, with fixes for the Mac client's resolver that a canary doesn't use. Like 0.34, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.34, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.35.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
