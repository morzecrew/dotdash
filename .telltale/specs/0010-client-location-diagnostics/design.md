# Spec 0010 — Client location diagnostics

- **Status:** ✅ Complete. P1 (the location task) built 2026-12-13 in #620 with platform-images #254.
- **Scope:** A read-only task on the native client that reports where its
  traffic exits as seen through dotdash, the host's timezone and locale, and
  how they compare. It changes nothing: not the host's settings, not Xray,
  not the kill switch, not health. Touches platform-images' xray entrypoint
  (a new `location` subcommand), the client manifest, its compose and native
  service files, and the client and leak docs. Contract changes: a new client
  task and three client parameters. Not in scope: changing the host's
  timezone (spec 0011, rejected), the browser checker (dotdash-utils spec
  0001), Windows.
- **Related:** [config.json.tmpl](../../../bundles/client/templates/config.json.tmpl),
  [client manifest](../../../bundles/client/manifest.yaml),
  [compose.yaml](../../../bundles/client/compose/compose.yaml),
  [native/services.yaml](../../../bundles/client/native/services.yaml),
  [leaks.md](../../../pages/docs/operate/leaks.md),
  [links.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/links.go),
  spec 0011, dotdash-utils spec 0001

---

## 1. Summary

`sudo morzer task run location --output` asks a lookup service, through
dotdash, for the exit's address, country and timezone, for IPv4 and IPv6
separately. It reads the host's timezone and locale, and says per family
whether the host's timezone keeps the same clock as the exit's. It suggests
the command that would set the timezone and runs none.

## 2. Motivation

- Sites see the exit's address, and JavaScript reads the device's timezone
  and languages (leaks.md, "The browser's location"). A timezone that keeps
  a different clock from the exit's region is the cheapest signal a site has
  that the address is not where the device is.
- Nothing on the client says what the exit is. The server's exit facts
  (exit-title, exit-check) are the server's own, refreshed every ten
  minutes, IPv4-centric and fetched over plain HTTP; with several servers or
  upstreams the client may exit elsewhere.
- An operator checking by hand opens a lookup site in a browser, which may
  itself go around dotdash under split rules.

## 3. Current state

- **Probe port.** The client's Xray has an unpublished SOCKS inbound tagged
  `probe` on 127.0.0.1:7891, routed to dotdash whatever the rule parameters
  say (`{"type": "field", "inboundTag": ["probe"], …}` in
  config.json.tmpl). The health check and the subscription's refresh use it.
- **Task pattern.** The `links` task runs the xray image's entrypoint as a
  one-shot service: under compose a `links` service in the `tasks` profile
  reaching Xray's metrics port over the compose network; natively a
  `oneshot` program run as root (native/services.yaml).
- **Network namespaces.** Under compose without `tun`, Xray has its own
  network namespace, where 127.0.0.1:7891 listens; under `tun` it runs on
  the host's network. A task container on the compose network cannot reach
  127.0.0.1:7891 in Xray's namespace.
- **Timezone.** The xray image is distroless; its containers carry no host
  timezone or locale.
- **Leak docs.** leaks.md explains the browser's timezone and Geolocation
  API and recommends extensions that match them to the exit.

## 4. Goals / Non-goals

**Goals**

- One on-demand report of the exit per address family and the host's
  timezone and locale, from the machine itself, with no browser.
- A lookup that cannot leave around dotdash.
- A comparison that is correct across daylight saving and aliases.

**Non-goals**

- Changing any host setting (spec 0011 rejected it).
- A privacy verdict: a different timezone is a finding, not a leak; travel,
  remote work and shared gateways all produce one.
- Watching continuously, or feeding health, doctor or the manager.

## 5. Design

### 5.1 The lookup

The entrypoint's new `location` subcommand asks, through the probe port as
`socks5h://127.0.0.1:7891`, `location_url` for the IPv4 exit's address and
`location_url6` for the IPv6 one, then `location_info_url` with each
address for its country, region, city and timezone. Defaults:

- `location_url`: `https://api.ipify.org` (IPv4 only, answers the address)
- `location_url6`: `https://api6.ipify.org` (IPv6 only)
- `location_info_url`: `https://ipinfo.io` (`<url>/<address>/json`:
  `ip`, `country`, `region`, `city`, `timezone`)

HTTPS only, each answer at most 64 KiB, 10 seconds each. `none` skips a
family, or the details. A failure is reported as unknown with its reason,
and nothing is retried directly.

### 5.2 The host

- **Timezone.** The rules from the host's `/etc/localtime`, and a name when
  the platform gives one: natively on macOS the link target of
  `/etc/localtime`; on Linux the file under `/usr/share/zoneinfo` with the
  same bytes, when the task can read that directory.
- **Locale, best effort.** On macOS the console user's `AppleLocale` and
  `AppleLanguages`, read as that user; with no console user, unknown. On
  Linux the system default (`LANG` from `/etc/locale.conf` or
  `/etc/default/locale`), labelled as the system's, not a user's. Reported
  only: a language is not a location, and browsers send their own.

### 5.3 The comparison

Per family with an exit timezone: **same clock** when the host's and the
exit's zones give the same UTC offset at every hour of the next 365 days;
**same now** when they agree today but not all year; **different**
otherwise; **unknown** without either side. Across families: **mixed** when
the IPv4 and IPv6 exits' zones do not keep the same clock. No verdict on the
locale.

### 5.4 Output

```text
IPv4 exit        203.0.113.42, DE (Hesse, Frankfurt), Europe/Berlin (estimated)
IPv6 exit        not observed: api6.ipify.org could not be reached through dotdash
Host timezone    Europe/Riga
                 different from the IPv4 exit's: +02:00 here, +01:00 there
Locale           en_US.UTF-8 (system default)
To match         sudo timedatectl set-timezone Europe/Berlin
Changed          nothing
```

`--json` prints the same as `{"location": 1, …}`. The task exits 0 when it
could report, unknown parts included.

### 5.5 Wiring

- **compose:** a `location` service in the `tasks` profile with
  `network_mode: service:xray`, so 127.0.0.1:7891 is Xray's in both
  profiles, and the host files row 8 settles, read-only.
- **native:** a `oneshot` program run as root, as `links` is.

## 6. Tests

- Entrypoint unit tests with a fake lookup server: both families, one
  failing, an answer over 64 KiB, an `http` URL refused, and the comparison
  across a DST change (Europe/Riga vs Europe/Berlin) and an alias
  (Asia/Kolkata vs Asia/Calcutta).
- Client smoke: the task through the rig prints the rig's exit; with Xray
  stopped it reports unknown, and the rig sees no direct request.
- macOS: the darwin client smoke runs the task.

## 7. Out of scope

- Setting the timezone: spec 0011, rejected.
- A browser's view (Intl timezone, languages, WebRTC): dotdash-utils spec
  0001 and leaks.md.
- Reporting to the manager: device-local settings stay on the device.

## 8. Risks

- **The lookup service sees the exit ask about itself.** Accepted: it is
  the exit, through dotdash, on demand, and the URLs are parameters.
- **GeoIP is wrong or stale.** Every exit line says estimated; nothing acts
  on it.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — The task.** The entrypoint subcommand (platform-images), then the
  task, parameters, wiring and docs (dotdash). Settles every row.
