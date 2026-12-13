# Add a canary

The `dotdash-canary` bundle (`ghcr.io/morzecrew/dotdash/canary`) connects to
dotdash servers and [relays](relay.md) from inside the network you
worry about, as a device would. It reports which of them get through, so you
hear about a block before your users do.

## How it works

- One canary checks several **targets**.
- A target is one server or relay, checked as a device of one server group.
- A target is named `<machine>@<group>`. A server in its own group is
  `a-1@a`. A relay serving two groups is `r1@a` and `r1@b`.
- The `targets` secret holds one
  [`canary/1` line](#several-targets-and-relays) per target.
- `doctor` fails only when no target gets through. It names each blocked
  target.
- The machine needs Docker, sops, age and morzer
  ([`bootstrap.sh`](index.md#what-every-machine-needs)). It opens no port.

## With the manager

The [manager](manager.md) sends a canary its `targets`. It adds a
line for each server the canary watches, and for each relay in every group it
serves that has a server.

1. Add the canary in the manager and **Publish**.
2. Let every target sync, or run `sudo morzer sync now` on each.
3. Take the canary's install ticket. Until every target has applied a
   document naming the canary, the ticket says which one it waits for.

The manager reads the canary's `facts` before every fleet publish. It drops a
relay the canaries can't get through from devices' links
([When a way in is blocked](../guides/blocked.md)). Each reading counts once, by its
`measured_at`.

With canaries on several networks, tick in each canary's settings the pools
whose devices are on its network
([Burnt for a pool](../guides/blocked.md#burnt-for-a-pool)).

## By hand

Set up a canary for one server, then add more targets, relays among them.

### One server

1. **On a server**, add a `<uuid> canary` line to `vless_clients`, then print
   the canary's setup:

    ```sh
    sudo EDITOR=nano morzer secret edit vless_clients
    sudo morzer task run canary-config --output -- canary
    ```

    It prints `init`, the `targets` secret and `apply`. Keep only the
    `targets` lines the canary should check.

2. **On the canary machine**, run what it printed. The recovery recipient can
   be the server's own.

3. **Alerts:** add a notify target and run `doctor` every 10 minutes:

    ```sh
    sudo morzer notify target add https://hooks.example/morzer
    sudo morzer config set doctor.schedule='*:0/10'
    ```

### Several targets, and relays

Add one line per target to `targets`, at most 50:

```sh
sudo EDITOR=nano morzer secret edit targets
```

- **Another group's servers:** that group's `canary-config` lines. The
  canary needs a `vless_clients` line there.
- **A relay:** its `relay-entry` line, once per group. Fill in `<group>` and
  `<id>`, the canary's id at relays, from that group's `canary-config`.
- **With Hysteria2:** fill in `<password>`, the part before the `@` of
  `client-config --output -- --full --relay <relay> <canary>` on its server.

The line's form:

```text
canary/1 <machine>@<group> <server> <address> <port> <public key> <short id> <encryption> <id> [<token>=<value> ...]
```

| Field | |
| --- | --- |
| `server` | the name REALITY presents: a server's domain, a relay's site |
| `address` | a server's domain, a relay's entry host |
| `port` | a server's `https_port`, 443 for a relay |
| `public key`, `short id`, `encryption`, `id` | the link's `pbk`, `sid`, `encryption=`, and the canary's id, at a relay its [id at relays](../guides/relay-groups.md#ids-at-relays) |
| `xhttp=<path>` | XHTTP through the cover site or the relay's site |
| `xr=<port>` | [XHTTP with REALITY](../guides/transports/xhttp-reality.md) on its own port |
| `kcp=<port>,<header>,<open>,<seed>` | [mKCP](../guides/transports/mkcp.md) |
| `hy2=<port>,<password>,<pin>` | [Hysteria2](../guides/transports/hysteria2.md); the pin under [`hysteria2_cert=own`](../guides/transports/hysteria2.md#its-own-certificate), else `none` |
| `cdn=<name>,...`, `door=<name>[/<path>],...`, `cdnpath=<path>` | a relay's [CDNs](../operate/canary-checks.md#a-relays-cdns); `cdn=` and `cdnpath=` a [server's](../operate/canary-checks.md#a-servers-cdns) |

Keep the line as private as a device's link.

## On a small machine

A VM with 512 MB of memory needs swap: a 1 GiB swap file, or zram. Without
swap, use 1 GiB.

## On a mobile line

Mobile networks can be stricter than wired lines. For each mobile network
and region that matters:

1. Run a canary on a small machine with a USB mobile modem on that network.
   Make mobile data its only way out.
2. Give it the relays phones use.
3. With the manager, tick the pools of that network's devices in the canary's
   settings.

## Troubleshooting

- **`doctor` says there is nothing to check:** add a line to `targets`.
- **A relay fails in one group only:** its way to that group's servers is
  down.
- **A relay fails while its `servers` task shows the group `live`:** devices
  on that network can't reach the relay's address.
