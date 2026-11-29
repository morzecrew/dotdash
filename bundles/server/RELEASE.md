# dotdash 0.21.0

Nothing needs doing before updating from 0.20.0 once `client-config -- --check` warns of no relay line of 0.18, and `morzer rollback` back to it works. It needs morzer 0.18.0, as 0.20.0 did.

- **Published only as `ghcr.io/morzecrew/dotdash/server`.** A machine still following `dotdash-server` sees no release after 0.20.0: the first line below moves it.
- **Relay lines of 0.18 are refused,** and each one fails the server's health check. `--check` below warns of every one left: the relay's `relay/1` line replaces it, once the relay runs 0.19 or later.
- **The relays go in the `relays` secret.** This release still reads the `relays` parameter while it holds a line; the next one won't. Move them once you won't go back to 0.20.0, which reads only the parameter. The manager sends both alike until then.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable
sudo morzer task run client-config --output -- --check
sudo morzer update --stage
sudo morzer update --to 0.21.0
# later, once you won't roll back to 0.20.0
sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays
```

### Changed

- A server's relays go in a new `relays` secret, as each line names a relay's address and keys. This release alone reads the parameter instead while it holds a line: `sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays` moves it. The manager sends both alike.

### Removed

- Bundles are published only as `ghcr.io/morzecrew/dotdash/<bundle>`, no longer as `dotdash-<bundle>`. A machine on an old name sees no release after 0.20 until `update.channel` moves: `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable` (`relay`, `client`, `canary` alike).

- A server no longer reads the relay lines of 0.18, nor does `relay-config` serve a relay of 0.18: `client-config` refuses such a line, failing the change that brings it. Update the relay to 0.19 or later and put in the `relay/1` line its `relay-entry` prints; a fleet still at 0.18 does that under 0.20 first.

- dotdash no longer releases the `dotdash-acme-dns` bundle: it is `ghcr.io/morzecrew/dotdash-utils/acme-dns` now, the same bundle signed with that repository's key. Trust that key, set `update.channel` to it and `update --allow-older` once, as its page says.

### Fixed

- Apps other than Happ, such as those on Apple's network stack, showed the subscription's flag as `ð±ð»`: they read a header's plain bytes as Latin-1. They now get the name base64-encoded after `base64:`, as they read it; Happ still gets plain UTF-8.

- The manager built each relay's `relay/1` line from its facts' fields, so it dropped any field it didn't know, such as one a newer relay adds. A relay's facts now carry the line its `relay-entry` prints, word by word, and the manager hands the servers that line, checking its head against the facts' fields.

- `bootstrap.sh` stopped on a machine without morzer, before installing it, so a fresh server needed morzer installed by hand first. It installs morzer itself again.
