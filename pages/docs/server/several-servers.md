# Several servers

Servers that share keys, each under its own domain, form one group. Every
device's links cover every server, and the Xray config fails over between
them.

## Set up

1. On the first server, copy the shared secrets and `relay_flags` to each
   new one, here `b.example.com`, and set `servers` and `name`:

    ```sh
    # on the first server; sudo on b.example.com must not prompt
    for s in vless_clients vless_seed reality_key reality_short_id xhttp_path kcp_seed subscription_key relay_seed relays hysteria2_key hysteria2_seed; do
      sudo test -s /run/dotdash/secrets/$s || continue   # relays, while it holds no line
      sudo cat /run/dotdash/secrets/$s | ssh b.example.com sudo morzer secret set $s
    done
    sudo morzer config get relay_flags | ssh b.example.com sudo morzer config set --set-file relay_flags=-
    # on every server: the same servers, and the same name
    sudo morzer config set servers=example.com,b.example.com name=s1
    ```

2. Give every server the same profiles and transport parameters (below).

Add and revoke devices on each server.

## What must match

Each server prints every server's links with its own settings and keys, so
a mismatch gives devices dead links.

| What | Why |
| --- | --- |
| profiles and transport parameters: `https_port` (or `entry_port`), and the `xhttp-reality`, `mkcp` and `hysteria2` profiles with `xhttp_reality_port`, `kcp_port`, `kcp_header`, `kcp_open` and `hysteria2_port` | links name every server's ports and transports |
| `kcp_seed` | mKCP links carry it |
| `hysteria2_key`, `hysteria2_seed` | Hysteria2 links carry the device's password under the key and, under `hysteria2_cert=own`, pins derived from the seed |
| `subscription_key` | a device's URL is the same token on every server, and a relay fetches it from any of them: another key gives a 404 |
| `reality_key_second`, `reality_short_id_second` | while [rotating the REALITY key](operations.md#rotating-the-reality-key) |
| `relay_seed`, `name`, `relays`, `relay_flags` | the servers are one group to each relay (below) |

## Relays

Every server of the group lets a [relay](../relay/index.md) in by the same
id, derived from `relay_seed`, and prints it the same `server/1` line. That
line names the group and lists every server:
`server/1 s1 example.com,b.example.com …`. The relay holds that one line,
uses whichever server answers fastest, and fetches the group's devices from
any of them.

When you add a server later, print the line again with
`relay-config -- <relay>` and replace the group's line in each relay's
`servers`.
