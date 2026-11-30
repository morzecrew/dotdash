# Hysteria2

A link over QUIC on a UDP port of its own (`hysteria2_port`, 443), for a
network that lets UDP through. Hysteria2 runs in the server's own Xray, so
it needs no other software. To the network it looks like an HTTP/3
connection to your domain, under the site's own certificate: a client that
brings no login gets the cover site over HTTP/3. Open the UDP port in the
provider's firewall, then:

```sh
sudo morzer config set installation.profile=hysteria2   # with the DNS tunnel: xdns,hysteria2
```

Each device gets a [`s1 · hy2`](devices.md#links-and-the-xray-config) link and an outbound in the Xray config. Its
login is a password of the device's own, derived from its UUID under the
`hysteria2_key` secret, never the UUID itself: whoever reads it gets no
VLESS link, and no Hysteria2 login beyond this group's servers. Revoking a
device in `vless_clients` revokes it here too. A new key moves every
device's password, and devices need their links or subscription again.

- **Clients:** Happ, v2rayN, v2rayNG, Hiddify, Streisand, mihomo and the
  sing-box apps read `hysteria2://` links. dotdash-client takes it from its
  subscription like any other outbound. Under
  [its own certificate](#its-own-certificate), fewer of them.
- **One address, two families.** Some networks block a server's whole
  address for minutes after they see UDP to it from abroad. That would take
  its TCP links with it, so give Hysteria2 a server, or an address, of its own
  where you can, and measure it on a [canary](../canary/index.md) (`--profile
  hysteria2`) before relying on it.
- **`hysteria2_up`:** `0` by default: Hysteria2 runs BBR, which backs off on
  loss as TCP does. Set it to the Mbit/s each device may get, and a device
  that asks for a rate gets Brutal: a steady send at that rate whatever is
  lost, which holds up on lossy mobile links. Never set it above what the
  server's uplink can give each device, or it floods the line.
- **A frozen connection.** When a network stops passing a connection
  without closing it, a device gives it up after 15 s of silence and opens
  a new one. The Xray config devices get sends a keepalive every few
  seconds, so a connection idle that long stays open; a client from the
  `hysteria2://` link keeps its own keepalives, and without any closes an
  idle connection after 15 s, with whatever it carried, then reconnects.
- **The certificate** is Caddy's: Xray reads it from Caddy's data and reloads
  it hourly. Under this profile Caddy starts first, and on a fresh install
  Xray retries until Caddy has taken the certificate, which takes seconds
  with Let's Encrypt.
- **A name it doesn't serve** gets the handshake refused, as on TCP, unless
  the certificate covers it: under a [wildcard](certificates.md), every name
  under the parent gets it, since Xray can't tell the domain from the rest.
  [Its own certificate](#its-own-certificate) names the domain alone.

Off: set the previous profile (`xdns`) or
`sudo morzer config unset installation.profile`, before any rollback to a
release without it.

A [relay](../relay/index.md) with a site of its own serves Hysteria2 too
(`installation.profile=own-site,hysteria2` on the relay, see its
[reference](../relay/reference.md#profiles)): devices then get a
`r1 · hy2` link through it, whether or not this server runs the
profile.

## Its own certificate

Under the site's certificate, Hysteria2 trusts whatever a public CA signs for
the name. Under a [wildcard](certificates.md), every machine under the parent
holds a key valid for this one's name. Whoever takes one of them, a relay
seized from its host most likely, can sit in the path, complete Hysteria2's
TLS as this machine, and read the device's Hysteria2 password and every
destination it visits over the link. The password opens nothing but
Hysteria2 on this group's servers; the destinations are lost all the same.
REALITY and XHTTP links lose nothing this way: REALITY checks a key of the
machine's own, and XHTTP carries VLESS Encryption inside.

`hysteria2_cert=own` gives Hysteria2 a certificate of its own instead:
self-signed, for the domain alone, and pinned in every device's link
(`pinSHA256=`) and Xray config (`pinnedPeerCertSha256`). No CA signs it, no
certificate log lists it, its key is on no machine outside the group, and a
device takes no other, whoever signed it. It derives from the
`hysteria2_seed` secret and the domain, the same on every start, so it never
expires and the pin holds.

```sh
sudo morzer config set hysteria2_cert=own
```

- **Which apps.** Those that pin a `hysteria2://` link's certificate:
  v2rayNG and v2rayN, Happ (reported, not checked here), mihomo, and
  dotdash-client. Hiddify takes no pin from a Hysteria2 link, so it can't
  check this certificate and loses the link to this server; its REALITY and
  XHTTP links stay. Streisand and Shadowrocket are not known: check one link
  on a device before turning it on for all.
- **Existing devices** keep their link until they refresh their
  subscription. Until then it fails, and the app moves to another link; one
  without a subscription needs the new links by hand. Back to `site`, the old
  link works again, and the pinned one fails.
- **What a prober sees.** The handshake comes only for the domain itself: a
  made-up name, or none, is refused. Asked for the domain, which a censor
  reads in devices' QUIC handshakes, it shows a self-signed certificate on
  UDP where TCP shows a public one. A browser would refuse it; a prober learns
  the port is not a plain website.
- **Several servers.** Each server in `servers` serves a certificate of its
  own, and prints the others' pins from their names, as long as they share
  `hysteria2_seed`, as they share the other keys
  ([several servers](several-servers.md)). Turn it on for all of
  them alike. A server `servers` names by its address gets no Hysteria2
  link: the certificate names a domain.
- **The seed** is as secret as the certificates' keys: a new one
  (`sudo morzer secret generate hysteria2_seed`, copied to the other
  servers) is a new pin on every server, and devices need their subscription
  again.
- **Canaries** pin it too: `canary-config` prints the
  `dotdash_hysteria2_pin` to set, and the [manager](../manager.md) sets it
  from the facts, on canaries of this release or later.

A relay takes the same parameter, from a seed of its own; its pin goes in
its `relay/1` line ([relay reference](../relay/reference.md#profiles)).
