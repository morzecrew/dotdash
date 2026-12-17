# dotdash 0.39.0

**Its facts carry the host's CPU and memory** (`load`): counters from `/proc/stat` and `/proc/meminfo`, which a 0.39 manager charts on the server's History beside its latency. `hooks/policy --json` prints its violations as a JSON array. Nothing else changes in how it runs.

Like 0.38, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.38, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.39.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
