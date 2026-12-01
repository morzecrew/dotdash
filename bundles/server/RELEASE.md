# dotdash 0.24.0

Update the manager first: its canaries need the manager of 0.24.0, and its morzer 0.20.0 reads the fleet rows of a machine on morzer 0.20.0, which an older manager can't. Nothing needs doing on a server before updating from 0.23, and `morzer rollback` back to 0.23.0 works. It needs morzer 0.18.0 or later, as 0.23 did.

- **A new service, `observatory`,** reads the gate's verdicts on the upstreams once a minute, on a network that reaches the gate alone, for the facts. It holds no secret and has no route out.
- **`client-config` prints a subscription URL for every server of the group,** this one first: each serves the same subscription.
- **`canary-config` prints a canary's `targets` secret,** a `canary/1` line per transport, for dotdash-canary 0.24.0.

```sh
sudo morzer update --stage
sudo morzer update --to 0.24.0
```

### Added

- A server's facts carry whether each upstreams line answers and how fast, by its tag alone, from the gate's probes, so a dead backup shows before the first line fails. The manager shows each on the server's page, and Topology how many are up.

### Changed

- A device's subscription comes from every server of its group that applied the keys, then its own-site relays: the manager's Links and `client-config` list each one's URL, a burnt or quiet server's last. A client machine takes them all, one a line, and its fetch tries each in turn.

- `canary-config` prints a canary's `targets` line for each server of the group, on every transport it serves, and `relay-entry` one for the relay, where the group, the canary's id and its Hysteria2 password are left to fill in.
