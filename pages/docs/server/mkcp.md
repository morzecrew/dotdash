# mKCP

A link over UDP on its own port, for a network that blocks the TCP
transports but lets UDP through. mKCP has no TLS underneath. Its packets are
encrypted under the `kcp_seed` secret and start with a fake header, so they
look like neither KCP nor TLS. VLESS Encryption still protects what they
carry.

## Turning it on

1. Open `kcp_port` (`8447`, UDP) in the provider's firewall. It must not be
   53 with the DNS tunnel on.
2. Add the profile:

    ```sh
    sudo morzer config set installation.profile=mkcp   # with the DNS tunnel: xdns,mkcp
    ```

## What devices get

Each device gets an [`s1 · kcp`](devices.md#links-and-the-xray-config) link
and an outbound in the Xray config, which picks it, as any other link,
whenever it answers fastest.

v2rayN and v2rayNG use it. mihomo has no mKCP: it treats the link as TCP,
which never answers, and its health check skips it. sing-box apps can't use
it either.

## Options

| Parameter | Default | |
| --- | --- | --- |
| `kcp_header` | `dtls` | what each packet starts as: `dtls` a DTLS 1.2 record, as WebRTC calls and some VPNs send; `wireguard` WireGuard data; `utp` and `wechat` those; `srtp` Xray's own, which doesn't start as real RTP does; `none` bare encrypted packets |
| `kcp_open` | `none` | `quic` sends a QUIC-Initial-shaped packet before the flow, so a network that lets QUIC out sees the start as QUIC |

Devices take a change of either from new links (`kcp_open` as `fm=`) or
their subscription. Both ends must match.

## Limits

- No header is known to pass everywhere. If one is blocked, try another,
  then let devices refresh their subscription or send them new links.
- `kcp_open=quic` sends one fixed shape. Measure it on a
  [canary](../canary/index.md) (`quic` in its line's `kcp=`) before relying
  on it.
- mKCP resends lost packets eagerly, so on a lossy line it uses more
  bandwidth than TCP would.

## Turning it off

Set the previous profile (`xdns`) or
`sudo morzer config unset installation.profile`. Do it before any rollback
to a release without the profile.
