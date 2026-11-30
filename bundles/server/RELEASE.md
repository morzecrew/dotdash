# dotdash 0.23.0

Nothing needs doing before updating from 0.22: the manager of 0.22 and of 0.23 both read what a server of this release adds to its facts, and the manager of this release reads a server of 0.22 too. `morzer rollback` back to 0.22.1 works. It needs morzer 0.18.0, as 0.22 did.

- **With subscriptions on, a server now asks proxycheck.io about its exit,** through its upstream, at a new exit and otherwise once a day, for the score in its facts. The service sees only the exit asking about itself. `exit_score_url=none` asks nothing.
- **Devices fetch their subscription again every 6 hours,** as before; `subscription_refresh` changes it, and the manager sets it on every server from Settings, Network.

```sh
sudo morzer update --stage
sudo morzer update --to 0.23.0
```

### Added

- A server's facts carry its upstream's exit as its subscriptions' title shows it, the country's flag and IPv4, and the manager's Topology shows it on each server. A server with subscriptions off asks for no exit, so it shows none.

- How often devices fetch their subscription again is a server parameter, `subscription_refresh`, in whole hours from 1 to 24, 6 by default. The manager sets it on every server from Settings, Network; left empty, each server keeps its own.

- A server's facts carry its exit's score from proxycheck.io: its risk from 0 to 100, its network's type and its proxy, VPN and hosting flags, asked through the upstream at a new exit and otherwise daily. The manager's Topology shows the risk beside the exit, the rest in its tooltip; `exit_score_url=none` asks nothing.
