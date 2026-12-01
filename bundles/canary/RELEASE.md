# dotdash-canary 0.24.0

**Breaking:** a canary checks several servers and relays, each as one group's device, from a `targets` secret of `canary/1` lines, with a reading per target in its facts. Its profiles and `dotdash_*` settings are gone, and without `targets` its health check fails the update. It needs morzer 0.17.0 or later, as 0.23 did.

- **With the manager:** update the manager to 0.24.0 first. It sends each canary it follows its `targets`, and Apply says which canaries wait for this release.
- **Set up by hand:** set `targets` before updating, from the server's `canary-config` task and the relay's `relay-entry`, with the group, the canary's id there and its Hysteria2 password filled in.
- **With a profile** (`xhttp`, `xhttp-reality`, `mkcp` or `hysteria2`): take it off first, as this release has none.
- **Going back** is a restore of the pre-update backup, never `morzer rollback`.

```sh
sudo morzer config unset installation.profile   # with a profile only
sudo EDITOR=nano morzer secret edit targets     # set up by hand only
sudo morzer update --stage
sudo morzer update --to 0.24.0
```

### Changed

- **Breaking for canaries:** a canary checks several servers and relays, each as one group's device, from a `targets` secret of `canary/1` lines, with a reading per target in its facts. Its profiles and `dotdash_*` settings are gone. Update the manager first; on a canary set up by hand, set `targets` before updating it.

- A canary's `control_url` takes several sites, comma-separated: `internet` is true when any of them answers, and `direct_ms` is the first one's that did.
