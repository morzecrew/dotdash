# Relay

The `dotdash-relay` bundle (`ghcr.io/morzecrew/dotdash/relay`) runs inside a
network that lets only some addresses through, for a region or for mobile
data. It carries each device on to its own server group: one server, or
several sharing keys. One relay can serve several groups
([gateway](gateway.md)).

![A phone of group a connects to the relay inside the restricted network on 443 under the name of its site; the relay carries it on to group a's fastest server, and devices of group b to group b's](../assets/diagrams/relay.light.svg#only-light)
![A phone of group a connects to the relay inside the restricted network on 443 under the name of its site; the relay carries it on to group a's fastest server, and devices of group b to group b's](../assets/diagrams/relay.dark.svg#only-dark)

## How it works

- Devices connect to the relay on 443 with REALITY, under the relay's own
  domain. A probe without the relay's keys meets the site it serves there.
- A device keeps its id, with one link per relay, such as `r1 · reality`.
- The relay fetches each group's devices from its servers every minute.
- It reaches a group's servers as one client, and uses the fastest that
  answers.
- It can go through [another relay](operations.md#through-another-relay), so
  the servers never see its address.
- Traffic leaves only through the device's own group and its upstream.

A relay also helps where home and mobile lines slow down TLS to faraway
hosting.

## Before you start

- **The relay's address must get through.**
    - Host it on a network whose addresses get through, such as a large cloud
      or hosting provider inside the restricted network.
    - Treat public lists of such subnets as a first filter only.
    - Test it from each network that matters, on mobile data with Wi-Fi off.
    - Run at least two relays, on different networks. A spare can be
      [moved into place](operations.md#move-a-relay) with a DNS change.
    - Keep a [local CDN](../server/cdn.md) as another way in.
- Only 443 and TCP get through there, so the
  [DNS tunnel](../server/dns-tunnel.md) doesn't help.
- **Give devices the relay links before restrictions start.** Under them,
  apps can refresh subscriptions only through a relay
  ([Keep more than one way in](../ways-in.md)).
- **The relay needs a domain of its own**, pointing at it.
- The machine needs Docker, sops, age and morzer
  ([`bootstrap.sh`](../index.md#what-every-machine-needs)), and ports 443 and
  80 free.
- The official sing-box apps, Karing and NekoBox can't connect to dotdash.
  They lack VLESS Encryption and the key share Xray's REALITY requires.

Next: [set one up](install.md).
