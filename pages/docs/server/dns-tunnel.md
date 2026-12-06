# DNS tunnel

A slow fallback for networks that pass little but DNS. Devices switch to it
when every other link fails.

## Turning it on

1. Delegate the tunnel's zone to the server. By default, `xdns_domain` is `t`
   under the domain:

    ```text
    ns.example.com.  A   <server IP>
    t.example.com.   NS  ns.example.com.
    ```

2. Open 53/udp in the provider's firewall.
3. Add the `xdns` profile, with `--profile xdns` at `init`, or:

    ```sh
    sudo morzer config set installation.profile=xdns
    ```

## A domain of its own

A resolver that flags tunnel queries blocks the domain above them, site
included. Give the tunnel a cheap, unrelated domain:

```text
; at example.net's DNS provider
ns.example.net.  A   <server IP>
t.example.net.   NS  ns.example.net.
```

```sh
dig +short NS t.example.net                       # ns.example.net. once delegated
sudo morzer config set xdns_domain=t.example.net
sudo morzer task run client-config --output -- --full phone   # resend: the config names the zone
```

## What devices get

- An `xdns` outbound in the Xray config (`client-config --full`), used only
  when no other link answers.
- A `standby` relay takes that place when there is one.
- Share links don't carry the tunnel.
- Under `direct=false`, devices get no tunnel.

## Troubleshooting

- Port 53 is taken by `systemd-resolved`: set `xdns_bind` to the public IP.
- Replies get lost: lower `xdns_mtu` (`900`).
- Resolvers refuse the queries: raise `xdns_tti` (`50`).
- Only the network's own resolver answers: put its address in
  `xdns_resolvers`.
