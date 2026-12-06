# OpenFlux

The way in for networks that let through only a handful of services, where
neither a relay nor a CDN answers. Through
[OpenFlux](https://github.com/p1neappleXpress/OpenFlux), a device and your
server meet in a room or a call on one of those services. It is slow, needs
a second app on the device and runs on other companies' services, so keep it
under the other [ways in](../ways-in.md), never in place of them.

## Turning it on

1. Add the `openflux` profile beside the profiles you run:

    ```sh
    sudo morzer config set installation.profile=xdns,openflux
    ```

2. List the devices that get a channel ([below](#channels)):

    ```sh
    sudo morzer config edit openflux_channels
    ```

    ```text
    # <device> <kind>[=<link>] ...
    phone co
    laptop tm                                    # a call made for it (below)
    tablet tm=<a call link of yours>
    ```

3. Print a device's link and give it to its OpenFlux app, pasted or as a QR
   code. The link holds the channel's key: hand it over as you would any
   link ([ways in](../ways-in.md#during)).

    ```sh
    sudo morzer task run openflux-link --output -- phone
    ```

## Channels

Each line of `openflux_channels` gives one device a channel:

- **The device** is a `vless_clients` name, or the UUID of an unnamed line.
  A device not in `vless_clients` gets no channel, and the log says so.
- **The kinds** are OpenFlux's transport types. The channel's session runs
  over all of a line's kinds, and carries on over the others when one fails.

| Kind | What it is | Needs |
| --- | --- | --- |
| `tm` | a call, the fastest | a call link of yours, or one made for it ([below](#calls-made-for-you)) |
| `co` | rooms | nothing: it makes its own, once |

Each channel is an exit of its own, since an OpenFlux exit serves one client
at a time. In the lab one took about 20 MiB idle, and 45 MiB and a third of
a core while busy.

## Calls made for you

With `call_provider=tm` and the `call_token` secret, a bare `tm` in a
device's line gets that device a call of its own, made once through the
provider's API and kept with the device's key. The waiting room is open, so
the exit and the app join with the link alone.

```sh
sudo morzer config set call_provider=tm
sudo morzer secret edit call_token    # the token alone
```

- **Calls are never deleted.** That needs the service's business plan. A
  deleted device's call stays behind, unused: the device's new key makes the
  old link useless.
- **Use an account of its own** if you can. Every call belongs to it, so a
  ban takes them all down, and the calls tie that account to the server.

## What devices get

- **The same rules as the other links.** Each exit opens its connections
  through Xray, under the same rules (BitTorrent, mail on port 25 and
  private addresses blocked, `resolve` and `ipv6` as set), and out through
  the upstreams. UDP goes the same way where `upstream_udp` is on, and is
  dropped where it is off. Only the connections to the carrier, the service
  the rooms or calls are on, leave the server directly.
- **A link that stays good** across restarts and releases. Each device's
  key, rooms and link are kept on the `dotdash_openflux` volume.
- **No count by device.** OpenFlux traffic reaches Xray as the exits' one
  hop, so the `device-traffic` profile doesn't see it.

## Speed and limits

| Kind | In the lab |
| --- | --- |
| `tm` | 8 Mbit/s down and 6 up with no stall, more once a long transfer had it add participants. Never quiet: each side moves about 2.3 Mbit/s even idle, about 1 GB an hour |
| `co` | 1-2 Mbit/s. Under sustained load it stalled after about a minute, and came back on its own about 45 s later. Enough for messages and pages, not video. Near silent when idle |

- When rooms or a call can't be made, the log says so. The channel runs on
  its other kinds, and tries again at the next start.
- Carriers break when the services change, until OpenFlux catches up, and
  using them may break those services' terms.
- The exit and the app must speak the same OpenFlux version: a change to how
  keys are derived has broken handshakes between versions before. dotdash
  moves its OpenFlux release by hand, and says so in the changelog.

## Troubleshooting

- **A leaked link shows itself.** A second app on the same link takes the
  channel over, and the two keep pushing each other off, so the owner sees
  outages. Delete the device from `vless_clients` and add it again with a
  new UUID: it gets a new key, rooms and link.
- Leaving a device out of `openflux_channels` stops its channel but keeps
  its link for its return.
