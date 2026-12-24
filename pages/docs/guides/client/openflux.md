# OpenFlux fallback

For a client on Linux: a Mac and Windows don't have this profile.

When every dotdash link fails its probe, the `openflux` profile hands traffic
to an [OpenFlux](https://github.com/p1neappleXpress/OpenFlux) client. It
reaches this device's exit on a dotdash server over a call service the
network still lets through. The server needs its
[`openflux` profile](../transports/openflux.md), with a channel for this
device.

1. On the server, print the device's link:

    ```sh
    sudo morzer task run openflux-link --output -- laptop
    ```

2. On the client, paste the line and turn the profile on:

    ```sh
    sudo morzer secret edit openflux_link
    sudo morzer config set installation.profile=openflux
    ```

## Limits

- **Speed:** 1-2 Mbit/s in the lab, enough for messages and pages.
- **Switching back:** traffic returns to dotdash within a minute of a link
  answering its probe.
- **One channel per device.** Another app on the same link pushes this
  client off. Give each its own line on the server.
- **Not with `tun`.** It serves only the proxy port.
- **Only carriers that need no account.** The client can't answer a captcha.
