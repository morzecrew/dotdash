# Install

You need a domain, a Linux host outside the restricted network, and an
upstream proxy. `example.com` stands for your domain.

1. Point the domain at the server:

    ```text
    example.com.  A  <server IP>
    ```

    Certificates put the domain in public logs. To keep it out later, use a
    name under a parent kept for servers, such as `x7k2.s.example.com`
    ([Certificates](certificates.md)).

2. Open 80/tcp and 443/tcp in the cloud provider's firewall. Docker's
   published ports bypass ufw and firewalld. Allow SSH with keys only.

3. Install Docker, sops, age and morzer. On Debian or Ubuntu, run
   [`bootstrap.sh`](../index.md#what-every-machine-needs).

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
    ([Upstreams](upstreams.md)).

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

Next: [connect devices](devices.md).
