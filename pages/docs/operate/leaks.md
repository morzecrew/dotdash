# What a device can leak

What can still give a device or the server away: the way out, WebRTC, and
the browser's location.

## The way out

- Traffic leaves only through the upstreams. With them down, devices get
  nothing.
- A [`direct` line](../guides/upstreams.md#no-upstream-this-servers-own-address) in
  `upstreams` makes the server's address an exit on purpose.
- Every apply, update and `doctor` checks that nothing else leaves.
- The upstream sees destination addresses, ports and volume. The server
  resolves hostnames over DoH (`dns_resolver`) unless `resolve=upstream`.
- SNI stays visible unless the client uses [ECH](../guides/cdn.md#ech).
- Only the app keeps traffic in when the tunnel drops. Use a TUN with a kill
  switch, or Android's "block connections without VPN".
- To keep IPv6 out entirely, set `ipv6=block` on the server, the
  [client](../reference/client.md) and the [relay](../reference/relay.md).

## WebRTC

A page can read the address a browser's WebRTC learns from a STUN server,
which depends on how the device connects.

| The device | `upstream_udp` | WebRTC's address |
| --- | --- | --- |
| A browser on a proxy port | either | The device's own. |
| The same, with the policy below | either | None. |
| Behind a TUN, such as an app in VPN mode | `true` | The exit's. |
| Behind a TUN | `false`, the default | None, only a local candidate. |

- On a proxy port, use a TUN, or set Chromium's `WebRtcIPHandling` policy in
  a managed policy file. A page can tell that WebRTC has no address.

    ```json
    {"WebRtcIPHandling": "disable_non_proxied_udp"}
    ```

- On Linux, the policy file goes in `/etc/chromium/policies/managed/` or
  `/etc/opt/chrome/policies/managed/`.
- A [canary](../get-started/canary.md) reports per transport whether the server
  carries UDP (`udp` in its `facts`).
- DNS stays inside in every mode.

## The browser's location

Sites see the exit IP. JavaScript's timezone and the Geolocation API still
read the device's settings. A browser extension can match both to the exit.

- **Cloaq** for desktop Chromium, which a page can't detect, from the
  [Chrome Web Store](https://chromewebstore.google.com/detail/cloaq-location-guard-loca/fcalilbnpkfikdppppppchmkdipibalb).
- **GeoSpoof** matches the exit's region in one click:
    - [Chrome Web Store](https://chromewebstore.google.com/detail/geospoof-spoof-geolocatio/dgdbdodafgaeifgajaajohkjjgobcgje)
      for desktop Chromium
    - [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/geo-spoof/)
      for desktop Firefox and Firefox for Android 140 and later
    - [App Store](https://apps.apple.com/app/geospoof-location-changer/id6765719745)
      for Safari on iOS, iPadOS and macOS

Chrome on Android takes no extensions, so use Firefox there. GeoSpoof's
[Google Play app](https://play.google.com/store/apps/details?id=com.bugsmirror.android.gpsspoofer)
is a different thing that fakes the GPS for every app.

To check the result, open dotdash-utils'
[privacy-check](https://morzecrew.github.io/dotdash-utils/latest/utils/privacy-check/)
in that browser: a page on a machine of your own that shows the exit's
address per family and its estimated timezone beside the browser's own, and
keeps nothing.

## Where the client exits

A [client](../get-started/client.md)'s `location` task shows where its
traffic exits and whether the machine's timezone keeps the exit's clock,
with no browser:

```sh
sudo morzer task run location --output
```

```text
IPv4 exit        203.0.113.42, XX (Region, City), Europe/Berlin (estimated)
IPv6 exit        not observed: api6.ipify.org through socks5h://127.0.0.1:7891: no answer within 10s
Host timezone    Europe/Riga
                 different from the IPv4 exit's: +02:00 here, +01:00 there
Locale           C.UTF-8 (system default)
To match         sudo timedatectl set-timezone Europe/Berlin
Changed          nothing
```

- Each lookup goes through dotdash, whatever the rules say. A lookup that
  fails is reported, never tried directly. The place is the lookup
  service's estimate.
- `same clock`: both timezones give the same UTC offset all year, aliases
  included. `same now`: only today. A different timezone is a finding, not
  a leak: travel and shared gateways give one too.
- It changes nothing. `To match` is the command that would set the
  machine's timezone to the exit's: `systemsetup` on a Mac, `Set-TimeZone` on
  Windows. The locale is shown, not judged: the system's default on Linux and
  Windows, the logged-in user's on a Mac.
- `-- --json` prints the same as JSON. `location_url`, `location_url6` and
  `location_info_url` pick the lookups; `none` skips one.

## Troubleshooting

- **An IP checker shows IPv6 that `exit-check` calls unavailable.** It is
  the device's own. Route IPv6 into the tunnel, or turn it off.
- **Chromium's `--force-webrtc-ip-handling-policy` switch does nothing.** It
  is gone. Use the policy file.
