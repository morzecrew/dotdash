# Install

Set up a canary for one server, then give it more targets, relays among them,
and put it where devices are.

1. **On a server**, add a `<uuid> canary` line to `vless_clients`, then print
   the canary's setup:

    ```sh
    sudo EDITOR=nano morzer secret edit vless_clients
    sudo morzer task run canary-config --output -- canary
    ```

    It prints `init`, the `targets` secret with a line for each server of
    the group (keep the ones the canary is to check), and `apply`.

2. **On the canary machine**, run what that printed. The recovery recipient
   can be the server's own.

3. **Alerts:** add a notify target and run `doctor` every 10 minutes:

    ```sh
    sudo morzer notify target add https://hooks.example/morzer
    sudo morzer config set doctor.schedule='*:0/10'
    ```

A canary with no target has nothing to check, and `doctor` says so until
`targets` is set.

## Several targets, and relays

To check more, add lines to `targets`, one per target, at most 50:

```sh
sudo EDITOR=nano morzer secret edit targets
```

- **Another group's servers:** the lines that group's `canary-config` prints,
  with the canary's id in that group (its own `vless_clients` line there).
- **A relay:** the line its `relay-entry` prints, once for each group to check
  it in. Fill in the group, `<group>`, and the canary's id there, `<id>`, as
  that group's `canary-config` prints them. With Hysteria2, `<password>` is
  the part of the canary's `hysteria2://` link through the relay before the
  `@`, which its server prints:
  `client-config --output -- --full --relay <relay> <canary>`. The canary
  then connects through the relay, as a phone on that network would, so it
  checks the relay's entry and that group behind it
  ([Health per group](../relay/gateway.md#health-per-group)).

A relay checked in two groups is two targets: one getting through and the
other not says the relay answers, and its way to the second group's servers
is down.

A `canary/1` line, one per target:

```text
canary/1 <machine>@<group> <server> <address> <port> <public key> <short id> <encryption> <id> [<token>=<value> ...]
```

| Field | |
| --- | --- |
| `server` | the name REALITY presents: a server's domain, a relay's site |
| `address` | where to connect: a server's domain, a relay's entry host |
| `port` | REALITY's port: a server's `https_port`, 443 for a relay |
| `public key`, `short id`, `encryption`, `id` | as a device's link carries them: the `pbk`, the `sid`, the `encryption=`, and the canary's id in that group |
| `xhttp=<path>` | XHTTP, through the server's cover site or the relay's own site |
| `xr=<port>` | [XHTTP with REALITY](../server/xhttp-reality.md) on its own port, on the `xhttp=` path |
| `kcp=<port>,<header>,<open>,<seed>` | [mKCP](../server/mkcp.md): its port, `kcp_header`, `kcp_open` and seed |
| `hy2=<port>,<password>,<pin>` | [Hysteria2](../server/hysteria2.md): its port, the canary's Hysteria2 password there (never the id, but one derived from it), and the certificate's pin under [`hysteria2_cert=own`](../server/hysteria2.md#its-own-certificate), else `none` |
| `cdn=<name>,...`, `door=<name>[/<path>],...`, `cdnpath=<path>` | a relay's [CDNs](checks.md#a-relays-cdns); `cdn=` and `cdnpath=` a [server's](checks.md#a-servers-cdns) |

The line holds what devices' links carry, and the canary's id: it is as
private as a device's link.

## On a small machine

A VM with 512 MB of memory runs a canary with swap: a 1 GiB swap file, or
zram. Without swap, 1 GiB is the realistic minimum: Docker, morzer and the
canary leave 512 MB too little room once `doctor` or an update runs the
health check.

## On a mobile line

Mobile networks can be restricted where wired lines are not, so a canary on
a wired line can't see what phones see. Run one on a small machine with a USB
mobile modem on the network you care about, with mobile data as its only way
out, and give it the relays phones use. One for each network and region that
matters. A canary that fails there while the relay's `servers` task shows
the canary's group `live` means the relay's address no longer gets through
for devices. With the manager, tick the pools of the devices on that network
in the canary's settings, so a relay it loses leaves those devices alone.
