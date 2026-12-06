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

Each device gets an [`s1 · xhttp+reality`](devices.md#links-and-the-xray-config)
link and an outbound in the Xray config. Xray-core clients (v2rayN, v2rayNG)
and mihomo read it.

Relays can reach the servers over it too. `relay-config` then adds `xr=` to
each relay's `server/1` line, and a relay holding that line uses it under its
default [`server_link`](../relay/reference.md#parameters).

## Turning it off

Set the previous profile (`xdns`) or
`sudo morzer config unset installation.profile`. Do it before any rollback
to a release without the profile.
