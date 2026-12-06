# mKCP

A link over UDP on its own port, for a network that blocks the TCP transports
but lets UDP through. Its packets are encrypted under the `kcp_seed` secret
and start with a fake header, so they look like neither KCP nor TLS. VLESS
Encryption protects what they carry.

## Turning it on

1. Open `kcp_port` (`8447`, UDP) in the provider's firewall. It must not be 53
   with the DNS tunnel on.
2. Add the profile:

    ```sh
    sudo morzer config set installation.profile=mkcp   # with the DNS tunnel: xdns,mkcp
    ```

## What devices get

- An [`s1 · kcp`](../devices.md#links-and-the-xray-config) link and an outbound
  in the Xray config, used whenever it answers fastest.
- v2rayN and v2rayNG use it.
- mihomo and sing-box apps can't. mihomo's health check skips the link.

## Options

| Parameter | Default | |
| --- | --- | --- |
| `kcp_header` | `dtls` | what each packet starts as: `dtls` (a DTLS 1.2 record, as WebRTC and VPNs send), `wireguard`, `utp`, `wechat`, `srtp` (Xray's own, unlike real RTP) or `none` |
| `kcp_open` | `none` | `quic` sends a QUIC-Initial-shaped packet before the flow, for a network that lets QUIC out |

Devices take a change of either from new links (`kcp_open` as `fm=`) or their
subscription. Both ends must match.

## Limits and troubleshooting

- A header is blocked: try another, then refresh devices' subscriptions or
  send new links. No header passes everywhere.
- `kcp_open=quic` is one fixed shape. Measure it on a
  [canary](../../get-started/canary.md) (`quic` in its line's `kcp=`) first.
- mKCP resends lost packets eagerly. On a lossy line it uses more bandwidth
  than TCP.

## Turning it off

Set the previous profile (`xdns`), or run
`sudo morzer config unset installation.profile`. Do it before any rollback to
a release without the profile.
