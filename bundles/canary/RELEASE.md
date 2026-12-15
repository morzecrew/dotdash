# dotdash-canary 0.38.0

Nothing changes in how it runs: its Xray image is rebuilt from the same Xray 26.11.9, carrying the client's early subscription fetch, which stays off here.

Like 0.37, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.37, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.38.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
