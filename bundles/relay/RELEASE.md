# dotdash-relay 0.20.0

Released with dotdash 0.20.0. Nothing needs doing before updating from 0.19.0, in any order with its servers. `morzer rollback` stays refused, as for 0.19.0: restore the pre-update backup instead. It needs morzer 0.18.0, as 0.19.0 did.

- **The package has a new name,** `ghcr.io/morzecrew/dotdash/relay`, and this release is the last under `dotdash-relay`: the first line below moves the machine to it.
- **XHTTP with REALITY to the servers by default,** wherever a group's line has `xr=`: about 100 ms sooner to each new connection's first byte, for about twice the CPU on the server and 1.5 to 1.9 times here. `--set server_link=reality` with the update keeps REALITY. The manager of this release sends `xhttp-reality` unless the roster says `reality`.
- **`device-addresses`** is a new profile, off unless added: `installation.profile` takes it beside the others.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/relay:stable
sudo morzer update --stage
sudo morzer update --to 0.20.0
```

### Added

- A relay's `device-addresses` profile puts in its facts how many addresses each device is connected from right now, an IPv6 /64 counted once, never an address. The manager names a device at three or more at once on one relay, or on two relays at once: a link that may have leaked.

### Changed

- The bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`: `server`, `relay`, `client`, `canary`. This release is the last under the old `dotdash-<bundle>` names, so move each machine with `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/<bundle>:stable`.

- A relay reaches each group's servers over XHTTP with REALITY by default (`server_link=xhttp-reality`) where the group's line has `xr=`: about 100 ms sooner to each new connection's first byte, for about twice the CPU on server and relay. `server_link=reality` keeps the old way.

### Fixed

- Uploads over a CDN link got through only up to about 5.5 KiB a request, so a larger upload hung and reset the link: its 8 KiB requests carry some 11 KB of headers, past the 8192 bytes Xray takes by default. The server's and relay's CDN inbounds now take up to 32 KiB.
