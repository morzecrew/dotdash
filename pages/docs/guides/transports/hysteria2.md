# Hysteria2

A link over QUIC on its own UDP port, for a network that lets UDP through. To
the network it looks like HTTP/3 to your domain. A client with no login gets
the cover site.

Some networks block a server's whole address for minutes after seeing UDP to
it from abroad, TCP links included. Where you can, give Hysteria2 its own
server or address. Measure it on a [canary](../../get-started/canary.md) (its line's
`hy2=`) before relying on it.

## Turning it on

1. Open `hysteria2_port` (`443`, UDP) in the provider's firewall. It must
   differ from `kcp_port`, and from 53 with the DNS tunnel on.
2. Add the profile:

    ```sh
    sudo morzer config set installation.profile=hysteria2   # with the DNS tunnel: xdns,hysteria2
    ```

## What devices get

- An [`s1 · hy2`](../devices.md#links-and-the-xray-config) link and an outbound
  in the Xray config.
- Happ, v2rayN, v2rayNG, Hiddify, Streisand, mihomo, the sing-box apps and
  dotdash-client read it. Fewer do under [its own
  certificate](#its-own-certificate).
- A login derived from the device's UUID under the `hysteria2_key` secret. It
  opens nothing beyond Hysteria2 on this group's servers.
- Revoking a device in `vless_clients` revokes its login too.
- A new `hysteria2_key` changes every login. Devices then need their links or
  subscription again.

A [relay](../../get-started/relay.md) with its own `installation.profile=hysteria2`
gives devices an `r1 · hy2` link ([relay
reference](../../reference/relay.md#profiles)). This server's profile doesn't
matter for it.

## Speed

`hysteria2_up` is `0` by default, which keeps BBR. Set it to the Mbit/s each
device may get, and a device that asks for a rate gets Brutal. Brutal sends at
that rate whatever is lost, which holds up on lossy mobile links. Never set it
above each device's share of the server's uplink.

## Its own certificate

Under a [wildcard](../certificates.md), every machine under the parent holds a
key valid for this one's name. Whoever seizes one, such as a relay, can sit in
the path and read devices' Hysteria2 logins and destinations. REALITY and
XHTTP lose nothing this way.

`hysteria2_cert=own` gives Hysteria2 a self-signed certificate for the domain
alone. Every device's link (`pinSHA256=`) and Xray config
(`pinnedPeerCertSha256`) pin it. It derives from the `hysteria2_seed` secret
and the domain, so it never changes or expires.

```sh
sudo morzer config set hysteria2_cert=own
```

- Apps that pin it: v2rayNG, v2rayN, Happ (reported, not checked), mihomo and
  dotdash-client.
- Hiddify takes no pin and loses the Hysteria2 link. Its REALITY and XHTTP
  links stay.
- Streisand and Shadowrocket are unknown. Check one device before turning it
  on for all.
- A prober sees a self-signed certificate on UDP for the domain, and a refusal
  for any other name.
- On several servers, turn it on for all of them alike. They must share
  `hysteria2_seed` ([several servers](../several-servers.md)).
- A server that `servers` names by address gets no Hysteria2 link.
- Keep the seed as secret as a private key. A new one
  (`sudo morzer secret generate hysteria2_seed`, copied to every server)
  changes every pin, and devices need their subscription again.
- Canaries pin it too, at the end of each line's `hy2=` from `canary-config`
  or the [manager](../../get-started/manager.md).
- A relay takes the same parameter, with a seed of its own. Its pin goes in
  its `relay/1` line ([relay reference](../../reference/relay.md#profiles)).

## Troubleshooting

- Existing devices' Hysteria2 links fail after the switch: refresh their
  subscription, or send new links by hand. Switching back to `site` revives
  the old links.
- An idle connection drops after 15 s: the client from the `hysteria2://` link
  sends no keepalives. The Xray config devices get sends them.
- A device opens a new connection after 15 s of silence: the network stopped
  passing the old one. This is expected.
- Xray retries at a fresh install: it waits for Caddy's certificate, which
  takes seconds. Xray reloads it hourly.
- Every name under the parent gets the handshake: the site certificate is a
  wildcard. Use [its own certificate](#its-own-certificate).

## Turning it off

Set the previous profile (`xdns`), or run
`sudo morzer config unset installation.profile`. Do it before any rollback to
a release without the profile.
