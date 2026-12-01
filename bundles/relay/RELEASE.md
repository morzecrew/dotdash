# dotdash-relay 0.24.0

Nothing needs doing before updating from 0.23, and `morzer rollback` stays refused, as before: restore the pre-update backup instead. It needs morzer 0.18.0 or later, as 0.23 did.

- **`tunnel_group` takes several groups,** comma-separated, such as `b,a`: a cover app's `tunnel_host` goes through whichever of their servers answers the relay's probe fastest. One group, as before, works unchanged.
- **`relay-entry` prints a dotdash-canary's `canary/1` line for this relay,** in place of the `dotdash_*` settings a canary of 0.23 took.

```sh
sudo morzer update --stage
sudo morzer update --to 0.24.0
```

### Added

- A relay's `tunnel_group` takes several groups, comma-separated, such as `b,a`: a cover app's `tunnel_host` goes through whichever of their servers answers the relay's probe fastest, so it still works while one group's servers are down. In the manager, tick them in the relay's settings.
