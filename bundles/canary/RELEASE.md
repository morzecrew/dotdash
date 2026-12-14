# dotdash-canary 0.37.0

**A canary checks a relay by its id at that relay**, not the one its servers know, once those servers run 0.37. Under the manager it gets the id from the manager, which sends it once the group's servers report it. On a canary set up by hand, replace the id in each relay line with the one that group's `canary-config` prints. Its Xray image is rebuilt from the same Xray 26.11.9.

Like 0.36, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.36, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.37.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
