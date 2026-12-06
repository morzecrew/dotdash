# Add a server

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
address ([What a device can leak](../operate/leaks.md)).

## Install

You need a domain, a Linux host outside the restricted network, and an
upstream proxy. `example.com` stands for your domain.

1. Point the domain at the server:

    ```text
    example.com.  A  <server IP>
    ```

    Certificates put the domain in public logs. To keep it out later, use a
    name under a parent kept for servers, such as `x7k2.s.example.com`
    ([Certificates](../guides/certificates.md)).

2. Open 80/tcp and 443/tcp in the cloud provider's firewall. Docker's
   published ports bypass ufw and firewalld. Allow SSH with keys only.

3. Install Docker, sops, age and morzer. On Debian or Ubuntu, run
   [`bootstrap.sh`](index.md#what-every-machine-needs).

4. Make the recovery key, which decrypts the backups, and keep it off the
   machine. It prints the public half, `age1…`.

    ```sh
    morzer secret recipients generate-recovery-key ~/dotdash-recovery.key
    ```

5. Deploy:

    ```sh
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/server:stable \
      --domain example.com --recovery-recipient age1…
    sudo morzer secret set upstreams    # socks5://user:pass@host:port, one per line
    sudo morzer apply
    ```

    `upstreams` takes one `socks5://`, `socks5+tls://`, `http://`,
    `https://`, `wireguard://` or `openvpn://` line per way out. The first
    that answers carries the traffic. To change them later, edit the secret
    ([Upstreams](../guides/upstreams.md)).

    `init` trusts the signing key the release carries. To check this first
    release against the [release key](../index.md#releases), add
    `--signing-key RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B`.

6. Check it:

    ```sh
    sudo morzer doctor                        # health, and the failing layer if any
    sudo morzer task run exit-check --output  # the exit sites see
    ```

    `apply` succeeds only once Xray reaches the internet through the
    upstream and 443 serves the site with a trusted certificate.

## Next steps { #steps }

1. [Connect devices](../guides/devices.md).
2. Add what you need:
    - your own [cover site](../guides/cover-site.md)
    - a [DNS tunnel](../guides/transports/dns-tunnel.md) for networks that
      pass little but DNS
    - [XHTTP with REALITY](../guides/transports/xhttp-reality.md),
      [mKCP](../guides/transports/mkcp.md) or
      [Hysteria2](../guides/transports/hysteria2.md)
    - more [upstreams](../guides/upstreams.md)
    - a [CDN](../guides/cdn.md) in front of XHTTP
    - [several servers](../guides/several-servers.md) sharing one set of keys
3. Keep it running with [Server operations](../operate/server.md) and
   [Moving to a new server](../operate/move-server.md).
