# Server

The `dotdash` bundle (`ghcr.io/morzecrew/dotdash/server`) runs on one Docker
host outside the restricted network. Devices connect to it on 443, and it
sends their traffic out through your upstreams.

![Inside the server: gate holds the public ports and the upstream's credentials, Xray answers clients, Caddy serves the cover site](../assets/diagrams/server.light.svg#only-light)
![Inside the server: gate holds the public ports and the upstream's credentials, Xray answers clients, Caddy serves the cover site](../assets/diagrams/server.dark.svg#only-dark)

- **gate** is the only container with a route out. It holds the upstreams'
  credentials.
- **Xray** answers on 443 with REALITY and hands anything else to Caddy.
- **Caddy** serves the cover site, the subscription URLs, and XHTTP on a
  secret path.

With every upstream down, devices get nothing, never the server's own
address ([What leaks where](leaks.md)).

## Steps

1. [Install](install.md) the server.
2. [Connect devices](devices.md).
3. Add what you need:
   - your own [cover site](cover-site.md)
   - a [DNS tunnel](dns-tunnel.md) for networks that pass little but DNS
   - [XHTTP with REALITY](xhttp-reality.md), [mKCP](mkcp.md) or
     [Hysteria2](hysteria2.md)
   - more [upstreams](upstreams.md)
   - a [CDN](cdn.md) in front of XHTTP
   - [several servers](several-servers.md) sharing one set of keys
4. Keep it running with [Operations](operations.md) and
   [Moving to a new server](move-server.md).
