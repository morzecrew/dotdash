# mKCP

A link over UDP on its own port (`kcp_port`, 8447), for a network that
blocks the TCP transports but lets UDP through. mKCP has no TLS underneath:
its packets are encrypted under the `kcp_seed` secret and start with a fake
header (`kcp_header`), so they look like neither KCP nor TLS. VLESS
Encryption still protects what they carry. Open the UDP port in the
provider's firewall, then:

```sh
sudo morzer config set installation.profile=mkcp   # with the DNS tunnel: xdns,mkcp
```

Each device gets a [`s1 · kcp`](devices.md#links-and-the-xray-config) link and an outbound in the Xray config.

- **Clients:** v2rayN and v2rayNG. mihomo has no mKCP: it treats the link as
  TCP, which never answers, and its health check skips it. sing-box apps
  can't use it either.
- **`kcp_header`:** `dtls` by default: each packet starts as a DTLS 1.2
  record, as WebRTC calls and some VPNs send. `wireguard` starts it as
  WireGuard data; `utp` and `wechat` as those; `srtp` is Xray's own, which
  doesn't start as real RTP does; `none` sends bare encrypted packets. No
  header is known to pass everywhere: if one is blocked, try another, then
  let devices refresh their subscription or send them new links.
- **`kcp_open`:** `none` by default. `quic` sends a QUIC-Initial-shaped
  packet before the flow, so a network that lets QUIC out sees the start as
  QUIC. Both ends must match: devices take it from new links (as `fm=`) or
  their subscription. The packet is one fixed shape, so measure it on a
  [canary](../canary/index.md) (`quic` in its line's `kcp=`) before relying
  on it.
- **Bandwidth:** mKCP resends lost packets eagerly, so on a lossy line it
  uses more than TCP would. The Xray config picks it, as any other link,
  whenever it answers fastest.

Off: set the previous profile (`xdns`) or
`sudo morzer config unset installation.profile`, before any rollback to a
release without it.
