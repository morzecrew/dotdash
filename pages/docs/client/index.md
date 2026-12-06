# Client

The `dotdash-client` bundle (`ghcr.io/morzecrew/dotdash/client`) runs Xray
from one device's subscription URL. It sends traffic through dotdash over the
fastest of that device's links. It runs on a Linux machine, such as a home
server, a Raspberry Pi or an office VM, or [on a Mac](mac.md) as a proxy port.

![Apps set to a proxy, the machine's own connections, and LAN devices that use it as their gateway all reach Xray, which sends the direct rules around dotdash and everything else through it](../assets/diagrams/client.light.svg#only-light)
![Apps set to a proxy, the machine's own connections, and LAN devices that use it as their gateway all reach Xray, which sends the direct rules around dotdash and everything else through it](../assets/diagrams/client.dark.svg#only-dark)

| | What goes through dotdash | Set up |
| --- | --- | --- |
| **Proxy port** | apps set to use a SOCKS5 or HTTP proxy, on this machine or, [shared](network.md), on the LAN | the default |
| **Whole machine** | every connection on this machine, its containers' too | the [`tun` profile](tun.md) |
| **LAN gateway** | every device whose gateway is this machine | [`tun` with `gateway=true`](tun.md#a-gateway-for-the-lan) |

[Rules](rules.md) send chosen destinations around dotdash or refuse them.
With dotdash out of reach, nothing else leaves. The
[`openflux` profile](openflux.md) adds a fallback over OpenFlux.

## The subscription

- The client fetches it through dotdash every `subscription_interval`
  seconds (an hour), and directly when that fails.
- Under [`tun`](tun.md), Xray fetches it directly while no link answers.
- It takes the outbounds of `client-config --full` and restarts Xray when
  they change.
- It keeps the last good outbounds, and retries every 30 seconds after a
  start without a fetch.
- Relays in the subscription are outbounds like the others.

Next: [install it](install.md).
