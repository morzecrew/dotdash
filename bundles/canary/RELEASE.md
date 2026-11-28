# dotdash-canary 0.20.0

Released with dotdash 0.20.0, its one change the package's name. It needs morzer 0.17.0 or later, as 0.19.0 did.

- **The package has a new name,** `ghcr.io/morzecrew/dotdash/canary`, and this release is the last under `dotdash-canary`: the first line below moves the machine to it.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/canary:stable
sudo morzer update --stage
sudo morzer update --to 0.20.0
```

### Changed

- The bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`: `server`, `relay`, `client`, `canary`. This release is the last under the old `dotdash-<bundle>` names, so move each machine with `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/<bundle>:stable`.
