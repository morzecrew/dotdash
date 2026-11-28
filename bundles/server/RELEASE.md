# dotdash 0.20.0

Nothing needs doing before updating from 0.19.0, and `morzer rollback` back to it works. It needs morzer 0.18.0, as 0.19.0 did.

- **The package has a new name,** `ghcr.io/morzecrew/dotdash/server`, and this release is the last under `dotdash-server`: the first line below moves the machine to it. Move each relay, client and canary to its own (`dotdash/relay` and the rest) with its update.
- **Relays switch to XHTTP with REALITY** as they update, wherever this server runs the `xhttp-reality` profile, for about twice the CPU here for their traffic. Short of it, give the relays `server_link=reality` (or the manager's roster `server_link = "reality"`) before they update.
- **With `direct=false`,** subscriptions now carry the exit as their name, as with `direct=true`.

```sh
sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable
sudo morzer update --stage
sudo morzer update --to 0.20.0
```

### Changed

- The bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`: `server`, `relay`, `client`, `canary`. This release is the last under the old `dotdash-<bundle>` names, so move each machine with `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/<bundle>:stable`.

- With `direct=false`, subscriptions are named after the exit too, as any site that shows a visitor's IP names it to the device anyway. They carried no name, so Happ showed the subscription's host.

### Fixed

- The subscription's name, the server's exit, goes in `Profile-Title` as plain UTF-8, at most 24 bytes. Its `base64:` form ran to 31 to 39 characters, past the 25 Happ takes, so newer Happ showed the subscription's host instead.

- A client's gateway check could pass a host whose FORWARD drops the LAN's traffic, and a health check could call a running `xray`, `vpn` or `warm` missing, now and then. A `grep -q` at a pipe's end, quitting early, killed the command before it and failed the pipe.

- Uploads over a CDN link got through only up to about 5.5 KiB a request, so a larger upload hung and reset the link: its 8 KiB requests carry some 11 KB of headers, past the 8192 bytes Xray takes by default. The server's and relay's CDN inbounds now take up to 32 KiB.
