# dotdash-client 0.20.0

Released with dotdash 0.20.0. Nothing needs doing before updating from 0.19.0, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.19.0 did.

- **The package has a new name,** `ghcr.io/morzecrew/dotdash/client`, and this release is the last under `dotdash-client`: the first line below moves the machine to it.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/client:stable
sudo morzer update --stage
sudo morzer update --to 0.20.0
```

### Changed

- The bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`: `server`, `relay`, `client`, `canary`. This release is the last under the old `dotdash-<bundle>` names, so move each machine with `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/<bundle>:stable`.

### Fixed

- A client's gateway check could pass a host whose FORWARD drops the LAN's traffic, and a health check could call a running `xray`, `vpn` or `warm` missing, now and then. A `grep -q` at a pipe's end, quitting early, killed the command before it and failed the pipe.
