# dotdash 0.37.0

**Under the manager, update it first.** Devices now reach relays by an id of their own there, which no server accepts, so a seized relay's device list gets nobody onto a server. A server on 0.37 gives its relays those ids, and a manager before 0.37 would keep checking each relay with its canary's old id and, after 3 failed hourly readings, mark the relay burned. Every link through a relay changes once: devices pick the new one up at their next subscription refresh.

**Signed subscriptions, once every client runs 0.37:** set the `subscription_signing_key` secret and the `subscription_issued` parameter, each the same on every server of a group; `client-config` then prints the pin for each client's `subscription_pin`. Server facts also mark an exit a `direct` line gives, so the manager never looks up a server's own address.

Like 0.36, it needs morzer 0.24.0 or later. `morzer rollback` back to 0.36 works once `subscription_issued` and the `subscription_signing_key` secret are unset; links through relays then change back at each device's next refresh.

```sh
sudo morzer update --stage
sudo morzer update --to 0.37.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
