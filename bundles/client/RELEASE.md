# dotdash-client 0.27.0

It needs morzer 0.18.0 or later, up from 0.17.0: self-update an older one first. Nothing else needs doing before updating from 0.26, and `morzer rollback` back to 0.26.0 works.

- **It runs on a Mac,** Apple silicon with Docker Desktop, as a proxy port: apps set to use it go through dotdash, with the same rules. The `tun` profile stays Linux-only ([On a Mac](https://morzecrew.github.io/dotdash/latest/client/mac/)).
- **Under `tun`, a service your router forwards answers again:** list its local TCP ports in `inbound_ports`, such as `22 443`. Only replies to those connections leave by the physical uplink; everything this machine opens still goes through dotdash, and the kill switch stays closed.

```sh
sudo morzer self-update      # if older than 0.18.0
sudo morzer update --stage
sudo morzer update --to 0.27.0
```

### Added

- The client's tun profile can answer connections from off its networks, such as SSH or HTTPS a router forwards: list the local TCP ports in `inbound_ports`. Only replies to those inbound connections leave by the physical uplink; everything this machine opens still goes through dotdash, and the kill switch stays closed.

- The client runs on a Mac with Apple silicon and Docker Desktop, as a proxy port: apps set to use it go through dotdash, with the same rules. Nothing routes the rest of the Mac; the tun profile and its LAN gateway stay Linux-only, and a Mac refuses them.

### Changed

- The client needs morzer 0.18.0 or later, up from 0.17.0: the first that reads which platforms a bundle and its profiles run on.
