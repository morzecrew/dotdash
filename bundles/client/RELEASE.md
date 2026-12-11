# dotdash-client 0.35.0

**Breaking for a Mac: its TUN and kill switch are under the `tun` profile**, as on Linux. Without it, dotdash-client is the proxy port alone. A Mac on 0.34.0 keeps its TUN by setting the profile once the update is in:

```sh
sudo morzer update --stage
sudo morzer update --to 0.35.0
sudo morzer config set installation.profile=tun
```

- **`killswitch=off` turns the kill switch off under `tun`**, on Linux and on a Mac, and `killswitch=on` turns it back on. It holds across restarts, updates and reboots. The `killswitch-off` task now takes the rules out on Linux too, after `sudo morzer stop`, for when Xray can't start.
- **`through-dotdash` checks the machine's resolver under `tun`**: the client is no longer healthy while apps' lookups go to another resolver, such as another VPN's.
- **On a Mac, dotdash's resolver comes first beside a mesh VPN's.** Names under `ts.net` go to the VPN's resolver at `100.100.100.100`. Its peers beyond the LAN stay unreachable while the kill switch is on.

On Linux nothing needs doing before updating from 0.34, and `morzer rollback` back to it works. On a Mac, run `sudo morzer config unset installation.profile` before going back to 0.34, which has no such profile there.

See [On a Mac](https://morzecrew.github.io/dotdash/latest/guides/client/mac/) and [TUN](https://morzecrew.github.io/dotdash/latest/guides/client/tun/). Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
