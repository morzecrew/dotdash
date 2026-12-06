# Hysteria2

A link over QUIC on a UDP port of its own, for a network that lets UDP
through. It runs in the server's own Xray. To the network it looks like an
HTTP/3 connection to your domain, under the site's certificate, and a client
with no login gets the cover site over HTTP/3.

Some networks block a server's whole address for minutes after they see UDP
to it from abroad, TCP links included. Where you can, give Hysteria2 a
server, or an address, of its own, and measure it on a
[canary](../canary/index.md) (its line's `hy2=`) before relying on it.

## Turning it on

1. Open `hysteria2_port` (`443`, UDP) in the provider's firewall. It must
   differ from `kcp_port`, and from 53 with the DNS tunnel on.
2. Add the profile:

    ```sh
    sudo morzer config set installation.profile=hysteria2   # with the DNS tunnel: xdns,hysteria2
    ```

On a fresh install, Xray retries until Caddy has taken the certificate,
which takes seconds with Let's Encrypt.

## What devices get

Each device gets an [`s1 · hy2`](devices.md#links-and-the-xray-config) link
and an outbound in the Xray config. Happ, v2rayN, v2rayNG, Hiddify,
Streisand, mihomo and the sing-box apps read `hysteria2://` links, and
dotdash-client takes it from its subscription. Under
[its own certificate](#its-own-certificate), fewer apps do.

- **The login** is a password of the device's own, derived from its UUID
  under the `hysteria2_key` secret. Whoever reads it gets no VLESS link, and
  no Hysteria2 login beyond this group's servers.
- Revoking a device in `vless_clients` revokes it here too.
- A new `hysteria2_key` moves every device's password: devices need their
  links or subscription again.
- **`hysteria2_up`** is `0` by default: BBR, which backs off on loss as TCP
  does. Set it to the Mbit/s each device may get, and a device that asks for
  a rate gets Brutal, a steady send at that rate whatever is lost, which
  holds up on lossy mobile links. Never set it above what the server's
  uplink can give each device, or it floods the line.

A [relay](../relay/index.md) serves Hysteria2 too, under its own
`installation.profile=hysteria2` ([relay reference](../relay/reference.md#profiles)).
Devices then get an `r1 · hy2` link through it, whether or not this server
runs the profile.

## Its own certificate

Under a [wildcard](certificates.md), every machine under the parent holds a
key valid for this one's name. Whoever takes one, most likely a relay seized
from its host, can sit in the path as this machine and read devices'
Hysteria2 passwords and every destination they visit over the link. REALITY
and XHTTP links lose nothing this way.

`hysteria2_cert=own` gives Hysteria2 a self-signed certificate for the
domain alone, pinned in every device's link (`pinSHA256=`) and Xray config
(`pinnedPeerCertSha256`). No CA signs it, no certificate log lists it, and
its key is on no machine outside the group. It derives from the
`hysteria2_seed` secret and the domain, so it never changes or expires.

```sh
sudo morzer config set hysteria2_cert=own
```

- **Apps that pin** a `hysteria2://` link's certificate: v2rayNG, v2rayN,
  Happ (reported, not checked here), mihomo and dotdash-client. Hiddify
  takes no pin and loses the Hysteria2 link to this server; its REALITY and
  XHTTP links stay. Streisand and Shadowrocket are not known: check one link
  on a device before turning it on for all.
- **Existing devices** keep their old link, which fails, until they refresh
  their subscription; the app moves to another link meanwhile. A device
  without a subscription needs its new links by hand. Back on `site`, the
  old link works again and the pinned one fails.
- **What a prober sees.** The handshake comes only for the domain itself.
  Asked for the domain, which a censor reads in devices' QUIC handshakes, it
  shows a self-signed certificate on UDP where TCP shows a public one: the
  port is not a plain website.
- **Several servers.** Turn it on for all of them alike. Each server in
  `servers` serves its own certificate and prints the others' pins, as long
  as they share `hysteria2_seed` ([several servers](several-servers.md)). A
  server `servers` names by its address gets no Hysteria2 link.
- **The seed** is as secret as the certificates' keys. A new one
  (`sudo morzer secret generate hysteria2_seed`, copied to the other
  servers) is a new pin on every server, and devices need their subscription
  again.
- **Canaries** pin it too: `canary-config` prints it at the end of each
  line's `hy2=`, and the [manager](../manager/index.md) sends it from the
  facts.
- **A relay** takes the same parameter, from a seed of its own. Its pin goes
  in its `relay/1` line ([relay reference](../relay/reference.md#profiles)).

## Troubleshooting

- **A frozen connection.** When a network stops passing a connection
  without closing it, a device gives it up after 15 s of silence and opens a
  new one. The Xray config devices get sends a keepalive every few seconds,
  so an idle connection stays open. A client from the `hysteria2://` link
  without keepalives of its own closes an idle connection after 15 s, with
  whatever it carried, then reconnects.
- **The certificate** is Caddy's. Xray reads it from Caddy's data and
  reloads it hourly.
- **A name it doesn't serve** gets the handshake refused, as on TCP. Under a
  wildcard, though, every name under the parent gets it.

## Turning it off

Set the previous profile (`xdns`) or
`sudo morzer config unset installation.profile`. Do it before any rollback
to a release without the profile.
