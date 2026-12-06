# Keep more than one way in

Some networks, for a region or for mobile data, let through only listed
addresses. A relay inside the network and a local CDN can still answer when
your server can't. Set them up **before** restrictions start.

## Before

1. [Set up a relay](relay/install.md) in a network that stays reachable.
   Give `relay-entry` its domain, not its IP, so a move takes only a DNS
   change.
2. Set up a [canary](canary/index.md) on the kind of line devices use,
   checking the relay.
3. Add a [local CDN](server/cdn.md). Expect the account to be closed one day.
4. Send every device its links again. With subscriptions on, give devices
   inside the network their subscription URL through the relay
   (`through the relay …` in `client-config`).
5. Test on a phone on the network you care about, with mobile data, Wi-Fi
   off and only the relay link.

Hand links over by QR code in person, by file, or over any channel that still
works. A link or subscription URL is a credential that names your relay. Avoid
messengers whose operator may read your messages.

## During

Apps keep their links when the subscription is out of reach. Through the
relay, subscriptions keep bringing new relays, revocations and rotated keys.
The Xray config from `client-config` picks whichever way in answers.

- **Pages stall after a few KB while chat works.** The network freezes TCP
  connections abroad after 16-20 KB, REALITY and XHTTP alike. Small checks
  pass, so apps may keep a frozen link. Switch to a relay or local CDN link,
  or to Hysteria2 where UDP passes. UDP under such a freeze is untested. A
  canary there reports `blocked_by: freeze`, with the bytes it got under
  `stalled`.
- **Pages stall at once while single requests work, for about two minutes.**
  The network freezes a device that opens several connections to one address
  at once. REALITY with Vision does so on most pages. Use an XHTTP or
  Hysteria2 link. Links list XHTTP first.
- **A link may have leaked.** Delete the device from `vless_clients` and give
  it a new one. The manager's `device-traffic` and relay `device-addresses`
  profiles flag likely leaks ([Leaked links](manager/devices.md#leaked-links)).
- **Nothing gets through.** An [OpenFlux](server/openflux.md) channel uses a
  service the network still allows, at 1-2 Mbit/s, in a second app. Set it up
  in advance.
- **A relay's address is blocked.** Move the relay to a new address under the
  same domain. Its links and subscription URLs work again once DNS points
  there.
