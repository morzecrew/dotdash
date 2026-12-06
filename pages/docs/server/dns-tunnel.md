# DNS tunnel

A slow fallback for networks that pass little but DNS. Devices switch to it
when every other link fails.

## Turning it on

1. Delegate the tunnel's zone to the server. `xdns_domain` is `t` by
   default, a name under the domain:

    ```text
    ns.example.com.  A   <server IP>
    t.example.com.   NS  ns.example.com.
    ```

2. Open 53/udp in the provider's firewall.
3. Add the `xdns` profile, with `--profile xdns` at `init`, or:

    ```sh
    sudo morzer config set installation.profile=xdns
    ```

If `systemd-resolved` holds port 53, set `xdns_bind` to the public IP.

## A domain of its own

A resolver that flags tunnel queries blocks the domain above them, which
would take the site with it. Give the tunnel a cheap, unrelated domain
(`example.net`) of its own:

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

The Xray config from `client-config --full` gains an `xdns` outbound, used
only when no other link answers. A `standby` relay takes that place when
there is one. Share links don't carry the tunnel, and under `direct=false`
devices get none: its zone points at a server.

## Troubleshooting

- Replies get lost: lower `xdns_mtu` (`900`) to fit the EDNS0 size resolvers
  on the path advertise.
- Resolvers start refusing the queries: raise `xdns_tti` (`50`).
- Only the network's own resolver answers: put its address in
  `xdns_resolvers`.
