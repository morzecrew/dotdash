# OpenFlux

The way in for networks that let only a handful of services through, where no
relay or CDN answers. A device and your server meet in a room or a call on one
of those services, through
[OpenFlux](https://github.com/p1neappleXpress/OpenFlux). It is slow and needs
a second app, so keep it under the other [ways in](../../get-started/index.md).

## Turning it on

1. Add the `openflux` profile beside the profiles you run:

    ```sh
    sudo morzer config set installation.profile=xdns,openflux
    ```

2. List the devices that get a channel ([below](#channels)):

    ```sh
    sudo morzer config edit openflux_channels
    ```

3. Print a device's link for its OpenFlux app. Hand it over as any link ([ways
   in](../../get-started/index.md#during)).

    ```sh
    sudo morzer task run openflux-link --output -- phone
    ```

## Channels

`openflux_channels` takes one line per device, a `vless_clients` name or UUID,
then its kinds:

```text
# <device> <kind>[=<link>] ...
phone co
laptop tm                                    # a call made for it (below)
tablet tm=<a call link of yours>
```

| Kind | What it is | Needs |
| --- | --- | --- |
| `tm` | a call, the fastest | a call link of yours, or one made for it ([below](#calls-made-for-you)) |
| `co` | rooms | nothing: it makes its own, once |

The channel runs over all of a line's kinds and carries on when one fails.
Each channel is an exit of its own. In the lab, one took about 20 MiB idle,
and 45 MiB and a third of a core while busy.

## Calls made for you

With `call_provider=tm` and the `call_token` secret, a bare `tm` gets the
device a call of its own. It is made once through the provider's API, with an
open waiting room.

```sh
sudo morzer config set call_provider=tm
sudo morzer secret edit call_token    # the token alone
```

- Calls are never deleted. A deleted device's call stays behind, useless
  without its key.
- Use an account of its own if you can. A ban takes down every call.

## What devices get

- The same rules as the other links: through Xray and the upstreams, `resolve`
  and `ipv6` as set, BitTorrent, port 25 and private addresses blocked.
- UDP only where `upstream_udp` is on. Only the connections to the carrier
  leave the server directly.
- A link that survives restarts and releases, kept on the `dotdash_openflux`
  volume.
- No count by device in the `device-traffic` profile.

## Speed and limits

| Kind | In the lab |
| --- | --- |
| `tm` | 8 Mbit/s down and 6 up, more on long transfers. About 2.3 Mbit/s each way even idle, about 1 GB an hour |
| `co` | 1-2 Mbit/s. Stalls after about a minute of sustained load and recovers about 45 s later. Fine for messages and pages, not video. Near silent idle |

- Carriers break when the services change, until OpenFlux catches up. Using
  them may break those services' terms.
- The exit and the app must run the same OpenFlux version. The changelog says
  when dotdash moves its OpenFlux release.

## Troubleshooting

- A device gets no channel, and the log says so: add it to `vless_clients`.
- The log says rooms or a call can't be made: the channel uses its other kinds
  and retries at the next start.
- The owner sees outages: a second app shares the link. Delete the device from
  `vless_clients` and add it again with a new UUID, for a new key and link.
- To stop a device's channel but keep its link, leave it out of
  `openflux_channels`.
