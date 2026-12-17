# dotdash-manager 0.39.0

**Each server's, relay's and canary's History shows its CPU and memory**: CPU and Memory cards, the CPU marked ⚠ at busy 90 % or steal 10 %, and its CPU busy in a strip under its other charts, on their time axis. They fill once the machine runs 0.39 and has sent its facts twice: about 10 minutes on servers and canaries, 30 on relays.

Its image carries morzer 0.26.0. Nothing needs doing before updating from 0.38. Going back from it is a restore, not `morzer rollback`, as for 0.38.

```sh
sudo morzer update --stage
sudo morzer update --to 0.39.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
