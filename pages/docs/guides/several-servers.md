# Several servers

Servers that share keys form one group. Each device's links cover every
server, and the Xray config fails over between them.

## Set up

1. Copy the shared secrets and `relay_flags` to each new server, and set the
   same `servers` and `name` everywhere.

    ```sh
    # on the first server; sudo on b.example.com must not prompt
    for s in vless_clients vless_seed reality_key reality_short_id xhttp_path kcp_seed subscription_key subscription_signing_key relay_seed relays hysteria2_key hysteria2_seed; do
      sudo test -s /run/dotdash/secrets/$s || continue   # relays and subscription_signing_key, while unset
      sudo cat /run/dotdash/secrets/$s | ssh b.example.com sudo morzer secret set $s
    done
    sudo morzer config get relay_flags | ssh b.example.com sudo morzer config set --set-file relay_flags=-
    # on every server: the same servers, and the same name
    sudo morzer config set servers=example.com,b.example.com name=s1
    ```

2. Give every server the same profiles and transport parameters (below).

Add and revoke devices on every server.

## What must match

Each server builds every server's links from its own settings, so a
mismatch gives devices dead links.

| What | Why |
| --- | --- |
| Profiles, `https_port` or `entry_port`, `xhttp_reality_port`, `kcp_port`, `kcp_header`, `kcp_open` and `hysteria2_port` | Links carry them. |
| `kcp_seed`, `hysteria2_key`, and `hysteria2_seed` under `hysteria2_cert=own` | mKCP and Hysteria2 links carry them. |
| `subscription_key` | A relay fetches a device's subscription from any server. |
| `subscription_signing_key` | A client pins one key for every server ([Signed subscriptions](devices.md#signed-subscriptions)). |
| `reality_key_second`, `reality_short_id_second` | Needed while [rotating the REALITY key](../operate/server.md#rotating-the-reality-key). |
| `relay_seed`, `name`, `relays`, `relay_flags` | Relays treat the servers as one group. |

## Relays

Every server of the group prints a relay the same `server/1` line, which
lists every server, such as `server/1 s1 example.com,b.example.com …`. The
relay uses whichever server answers fastest.

After adding a server, print the line again with `relay-config -- <relay>`.
Replace the group's line in each relay's `servers` with it.
