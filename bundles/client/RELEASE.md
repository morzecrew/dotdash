# dotdash-client 0.36.0

**Security, on Linux under `tun`: a mesh VPN's own traffic no longer leaves directly while Xray is down.** Tailscale's connections to its relays and peers go through dotdash, as they already did while Xray was up, and stop with Xray. Its names under `ts.net` now resolve.

**`bypass` sends named traffic around dotdash under `tun`**, with Xray up or down:

- **On Linux:** `tailscale`, a socket mark, a user or a network. The uplink needs `src_valid_mark=1` where `rp_filter` is on; `doctor` names it. See [around dotdash](https://morzecrew.github.io/dotdash/latest/guides/client/tun/#around-dotdash).
- **On a Mac:** `tailscale`, for the open-source `tailscaled` run in group `_tailscale`, which keeps Tailscale working with the kill switch on, and `group:<name>` for another daemon. The Tailscale app can't be let out this way: move to `tailscaled` as [a mesh VPN](https://morzecrew.github.io/dotdash/latest/guides/client/mac/#a-mesh-vpn) shows, or keep the app with `killswitch=off`.

A client also fetches its subscription through its own Xray as soon as Xray listens, so a Mac under `tun` no longer starts without links for up to a minute.

Nothing needs doing before updating from 0.35, and `morzer rollback` back to it works once `bypass` is unset: `sudo morzer config unset bypass`.

```sh
sudo morzer update --stage
sudo morzer update --to 0.36.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
