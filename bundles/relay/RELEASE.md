# dotdash-relay 0.21.0

Released with dotdash 0.21.0. Nothing needs doing before updating from 0.20.0, in any order with its servers. `morzer rollback` stays refused, as before: restore the pre-update backup instead. It needs morzer 0.18.0, as 0.20.0 did.

- **Published only as `ghcr.io/morzecrew/dotdash/relay`.** A machine still following `dotdash-relay` sees no release after 0.20.0: the first line below moves it.
- **Its facts carry its `relay/1` line** as `relay-entry` prints it, which the manager of this release hands the servers whole, fields it doesn't know included. `relay-entry` names the servers' `relays` secret as the place for it.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/relay:stable
sudo morzer update --stage
sudo morzer update --to 0.21.0
```

### Removed

- Bundles are published only as `ghcr.io/morzecrew/dotdash/<bundle>`, no longer as `dotdash-<bundle>`. A machine on an old name sees no release after 0.20 until `update.channel` moves: `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable` (`relay`, `client`, `canary` alike).

### Fixed

- The manager built each relay's `relay/1` line from its facts' fields, so it dropped any field it didn't know, such as one a newer relay adds. A relay's facts now carry the line its `relay-entry` prints, word by word, and the manager hands the servers that line, checking its head against the facts' fields.
