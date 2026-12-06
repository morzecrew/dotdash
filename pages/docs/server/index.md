# Server

The `dotdash` bundle (`ghcr.io/morzecrew/dotdash/server`) runs on one Docker
host outside the restricted network. Devices connect to it on 443, and it
sends their traffic out through your upstreams.

![Inside the server: gate holds the public ports and the upstream's credentials, Xray answers clients, Caddy serves the cover site](../assets/diagrams/server.light.svg#only-light)
![Inside the server: gate holds the public ports and the upstream's credentials, Xray answers clients, Caddy serves the cover site](../assets/diagrams/server.dark.svg#only-dark)

- **gate** is the only container with a route out. It forwards the public
  ports to Xray, carries Xray's traffic to the upstreams, and alone holds
  their credentials.
- **Xray** answers on 443 with REALITY. A dotdash device goes on through the
  upstream. Anything else, such as a scanner or a browser, is handed to
  Caddy, so 443 looks like an ordinary HTTPS site.
- **Caddy** serves that site with a trusted certificate, each device's
  subscription URL, and XHTTP on a secret path, which lets XHTTP pass
  through a CDN.

The upstreams are proxies and VPN exits you choose, usually with residential
exits. With all of them down, devices get nothing, never the server's own
address ([What leaks where](leaks.md)).

## Steps

1. [Install](install.md) the server.
2. [Connect devices](devices.md) with links, an Xray config or subscriptions.
3. Optional:
   - [your own cover site](cover-site.md);
   - a [DNS tunnel](dns-tunnel.md) for networks that pass little but DNS;
   - [XHTTP with REALITY](xhttp-reality.md) on another port;
   - more [upstreams](upstreams.md): backups, balancing, a separate IPv6
     exit, WireGuard and OpenVPN exits;
   - a [CDN](cdn.md) in front of XHTTP, for restricted networks or against
     address blocking;
   - [several servers](several-servers.md) sharing one set of keys.
4. [Operations](operations.md): updates, alerts, backups and
   [moving to a new server](move-server.md).
