# dotdash-relay 0.37.0

**Devices reach this relay by an id of their own here**, which no server accepts, so a seized relay's device list gets nobody onto a server. The list comes from the relay's servers, so it changes once they run 0.37, and every link through the relay changes with it: devices pick the new one up at their next subscription refresh. `relay-entry` now asks for the canary's id at this relay, which its group's `canary-config` prints.

Like 0.36, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.36, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.37.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
