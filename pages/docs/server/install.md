# Install

This page takes a fresh host to a running server. You need a domain, a Linux
host outside the restricted network, and an upstream proxy. `example.com`
stands for your domain throughout.

1. Point the domain at the server:

    ```text
    example.com.  A  <server IP>
    ```

    Every certificate the server takes names its domain in public logs. A
    name one label under a parent kept for servers, such as
    `x7k2.s.example.com`, can later take a wildcard that keeps it out of
    them and keeps servers apart from relays ([Certificates](certificates.md)).

2. Open 80/tcp and 443/tcp in the cloud provider's firewall (a VPC firewall
   rule on some clouds). Docker's published ports bypass ufw and firewalld,
   so the provider's firewall is the one that counts. Allow SSH with keys
   only.

3. Install Docker, sops, age and morzer. On Debian or Ubuntu,
   [`bootstrap.sh`](../index.md#what-every-machine-needs) does it.

4. Make the recovery key, which decrypts the backups, and keep it off the
   machine:

    ```sh
    morzer secret recipients generate-recovery-key ~/dotdash-recovery.key
    ```

    It prints the public half, `age1…`, for the next step.

5. Deploy:

    ```sh
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/server:stable \
      --domain example.com --recovery-recipient age1…
    sudo morzer secret set upstreams    # socks5://user:pass@host:port, one per line
    sudo morzer apply
    ```

    - `upstreams` lists the ways out, one per line, in order. The first that
      answers carries the traffic. A line is `socks5://`, `socks5+tls://`,
      `http://` or `https://` with `user:pass@host:port`, or a WireGuard or
      OpenVPN exit's `wireguard://` or `openvpn://` line
      ([Upstreams](upstreams.md)). Changing it later takes one
      `secret edit upstreams` and one restart.
    - `init` prints the release's signing key and trusts it. To check this
      first release against the [release key](../index.md#releases) too, add
      `--signing-key RWSodSvG4wmCA2FCL20MQ43y0Tw+/bcMnej3bzmFYr/yXmSKUx3YdF/B`.

6. Check. `apply` succeeds only once Xray reaches the internet through the
   upstream and 443 serves the site with a trusted certificate. Later, at any
   time:

    ```sh
    sudo morzer doctor                        # health, and the failing layer if any
    sudo morzer task run exit-check --output  # the exit sites see
    ```

Next: [connect devices](devices.md).
