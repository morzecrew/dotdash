# XHTTP with REALITY

A third link on its own TCP port, for a network that passes another port
better than 443.

## Turning it on

1. Open `xhttp_reality_port` (`8443`) in the provider's firewall. It must
   differ from `https_port` and `http_port`.
2. Add the profile:

    ```sh
    sudo morzer config set installation.profile=xhttp-reality   # with the DNS tunnel: xdns,xhttp-reality
    ```

## What devices get

- An [`s1 · xhttp+reality`](../devices.md#links-and-the-xray-config) link and an
  outbound in the Xray config.
- Xray-core clients (v2rayN, v2rayNG) and mihomo read it.
- Relays use it too, once their `server/1` line carries the `xr=` that
  `relay-config` adds ([`server_link`](../../reference/relay.md#parameters)).

## Turning it off

Set the previous profile (`xdns`), or run
`sudo morzer config unset installation.profile`. Do it before any rollback to
a release without the profile.
