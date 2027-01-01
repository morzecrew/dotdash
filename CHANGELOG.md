# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **All but the manager:** the configs no longer use Xray's deprecated `blackhole`, `finalRules` and `proxyProtocol`, so Xray stops warning about them at start. What is blocked and where traffic goes stay the same.

### Removed

- **Server:** **breaking:** the `relays` parameter, deprecated since 0.21. If `sudo morzer config get relays` prints a `relay/1` line, run `sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays` before updating, or the server lets no relay in.

- **Manager:** **breaking:** it no longer sends servers the `relays` parameter. Update the manager before the servers: an updated server refuses every change an older manager sends.

- **Relay:** **breaking:** the `own-site` profile, which did nothing since 0.29. A relay whose `installation.profile` names it refuses to update until you drop it, and a relay older than 0.29 goes to 0.43.1 first.

- **Server:** `client-config --check` no longer warns when `relay_flags` holds no `via=`.

### Fixed

- **`bootstrap.sh`** on a Mac stops with a pointer to the Mac guide, not `amd64: unbound variable`. It prepares Debian and Ubuntu machines only.

## [0.43.1] - 2026-12-26

### Fixed

- **Client:** on a Mac, waking from a sleep of 30 seconds or more restarts Xray, which went on using dead connections for up to a minute. Apps' open connections through dotdash are cut at the wake, and with `killswitch=off` traffic can leave directly for a moment.

- **Client:** on a Mac, a TCP connection to a server that stops answering is given up after about 15 seconds, as on Linux.

## [0.43.0] - 2026-12-25

### Added

- **Client:** on Linux under `tun`, a rule can name a program, by `PROCESS-NAME` or `PROCESS-PATH`, with the new `apps` profile (`installation.profile=tun,apps`). It lets Xray see every process on the machine, so it is off by default.

### Changed

- **All but the manager:** Xray 26.12.22, whose fixes include a crash of its XHTTP server and one in mKCP.

- **Relay:** deleting a device that is connected cuts that device alone. The relay used to restart Xray for it, which dropped every device's connections.

- **Relay:** Xray keeps the addresses devices connect from in memory only under the `device-addresses` profile, where it kept them on every relay.

### Fixed

- **Client:** under `tun`, the clock no longer drifts where port 123 is blocked past the server. Time requests to well-known time servers go directly, on Linux, a Mac and Windows. Your own rules come first.

## [0.42.0] - 2026-12-24

### Added

- Client: runs on Windows 10 and 11 (amd64) as a Windows service with no Docker, as a SOCKS5 and HTTP proxy port with the same rules as on Linux. Set Windows' proxy, or one app's, to it by hand. See the new Windows guide.

- Client, on Windows: under the `tun` profile, every IPv4 connection and DNS lookup of the PC goes through dotdash, with no proxy settings. While it runs, no other program sends IPv6 beyond the LAN or asks another DNS server.

- Client, on Windows: under `tun`, a kill switch lets nothing leave around dotdash while Xray is down, updating or not yet started after a boot, but to the LAN. `bypass` lets out Tailscale or a program by its path. Run `killswitch-off` before removing the client: the block outlives it.

- Client, on Windows: under `tun`, WSL2 and virtual machines behind Windows' NAT go through dotdash while Xray runs, over IPv4, and nowhere while it is down ([more](https://morzecrew.github.io/dotdash/latest/guides/client/windows/#virtual-machines-wsl-and-a-hotspot)).

- Client, on a Mac, and on Windows under `tun`: rules can name a program. `PROCESS-NAME,curl` or `PROCESS-PATH,/Applications/Firefox.app/`, a folder, goes in `block_rules`, `proxy_rules` or `direct_rules`, or in an `AND` line beside a name or a port. Elsewhere such a line is refused.

### Changed

- The manager's image carries morzer 0.29.0, and `scripts/bootstrap.sh` installs it.

- The manager now treats an update like morzer 0.27 does when the installed release has data but declares no `database_schema_max`. If the update leaves that data at a newer generation, the manager offers it as a ticket for you instead of drafting it to install unattended, which morzer 0.27 would refuse.

- A machine the manager joins now reports on `fleet.interval` (every 3 minutes for servers and relays, 5 for the rest) with a 15-minute `fleet.heartbeat`. A row that would change in nothing but its time is rewritten at most every 15 minutes, to cut bucket writes. A machine on morzer before 0.27 keeps writing every row.

- Client: needs morzer 0.28.0 or later on every platform. Run `sudo morzer self-update` before updating the client.

### Removed

- The manager no longer reads a `manager.key`, or a snapshot, from before 0.25, and says so. Each unlock since 0.25 has written the key in today's layout, so nothing changes for a manager in use. To restore an older snapshot, restore it on 0.41 first, then update.

### Fixed

- The manager's own snapshots reach the bucket and its mirror through a `socks5://` or `socks5h://` proxy (`--proxy`, or the `proxy` secret). Until now they went through an `http://` one alone, and failed with "not reachable" behind SOCKS.

- Subscriptions: UDP over a REALITY link stays on a few connections in apps that run Xray 26.12.22 or later, which ignores the setting sent until now. Without this, those apps open a connection for each UDP flow. Older Xray works as before.

## [0.41.0] - 2026-12-20

### Added

- Servers and relays: the `shaper` profile caps everything the machine sends at `shaper_rate` Mbit/s, shared flow by flow, so one device's long download can't fill a small machine's CPU and slow every other device. Off by default; dropping the profile puts the kernel's own queue back.

- Manager: a device's warning, such as a big day of traffic you know the reason for, can be dismissed from Overview or the device's menu on Devices. It stays dismissed while it says the same, and a new day or a new address shows again.

- Manager: **Not now** on Apply leaves out a release the manager drafted for a line through it and keeps your other edits, so a Publish no longer has to take it. It stays set aside, neither drafted nor sent at the kind's hour, until **Draft it** in Settings, Updates, or a newer release.

### Changed

- Servers and relays: Xray and the site's Caddy pass connections to each other over Unix sockets in memory instead of the Docker network, so the site and CDN links take less CPU per MiB. Nothing to set.

### Fixed

- Manager: on Apply, each machine's rollout step now ends at the card's right edge, in line with its count, with the time after it, rather than stopping short of it while a machine waits.

## [0.40.0] - 2026-12-19

### Added

- Manager: Install asks a server's upstreams as rows, each unfolding into the fields its way out needs, or as lines to paste from another server, and names a line that doesn't read before it makes the ticket.

- Manager: Install offers a server or relay its certificate over acme-dns where the manager follows one, with its parent's registration in the script. It is refused until that parent's CNAME points at its registration.

### Changed

- Manager: a server installed from the manager comes up with the `warm` and `openvpn` profiles its upstreams' `warm=` and `openvpn://` lines need, so those lines carry from the first apply.

### Fixed

- Manager: a server or relay still under Let's Encrypt over HTTP gets its parent's acme-dns registration too, so `morzer config set cert_issuer=acme-dns` on it works. Before, its Caddy found no registration, failed its health check, and morzer rolled the switch back.

- Manager: Overview shows at most two groups to a row, so a third no longer squeezes each group's chain until its names run over its lines.

- Manager: Add machine's **Take over instead** keeps the group and credential typed there, so a server set up by hand lands in its new group instead of being refused for naming none.

- Manager: a device's warning, such as unusual traffic, fits its row on Devices with the full sentence on hover, and Overview lists it among what needs you.

- Manager: a dialog opened over another, such as the sign-in check over Take over, hides the one under it instead of overlapping it.

- Manager: a group with no device or canary yet gets its servers' document all the same, and revoking a group's last device reaches its servers: the manager no longer sends an empty `vless_clients`, which morzer refused.

## [0.39.0] - 2026-12-17

### Added

- **Servers, relays and canaries report their host's CPU and memory in their facts** (`load`): CPU time since boot from `/proc/stat` and total and available memory from `/proc/meminfo`, as counters an authority turns into shares. A host whose files can't be read leaves `load` out and sends the rest as before.

- **The manager charts each server's, relay's and canary's CPU and memory** on its History: CPU and Memory cards, the CPU marked ⚠ at busy 90 % or steal 10 %, and its CPU busy in a strip under its other charts, on their time axis. They fill once its facts carry its load.

- **`hooks/policy --json` prints its violations as a JSON array** on stdout, `[]` when every invariant holds, so tooling reads the report without parsing the message. Its exit codes and other output are unchanged.

## [0.38.0] - 2026-12-15

### Changed

- **The client fetches its subscription early, once, when a link has been down 3 minutes** and went down since the last fetch, so links a server changed, such as each device's id at relays in 0.37, come back within minutes rather than at the next `subscription_interval`. A link that stays down costs that one fetch.

### Fixed

- **manager**: a machine the draft removes, such as a cover app uninstalled before Publish, reads Removed in the draft until Publish, instead of a machine with no row whose buttons fail.

## [0.37.0] - 2026-12-14

### Added

- **The manager offers cyberchef, memos and dufs among the cover apps**: a data toolkit anyone can use, a note-taking app's sign-in page and a file server behind a password. **Add a cover app** and **Swap to** install them, **Uninstall** takes them off; each installs once dotdash-utils releases it.

- **The client's `link` pins one link**: `sudo morzer config set link=<name>` sends everything through dotdash by that link. The pin is strict, with no fallback while the link is down. Unset, each new connection takes the fastest link, as before.

- **The client's `links` task** prints each link's state and last probe's time, fastest first: `sudo morzer task run links --output`.

- **The client's `location` task** shows the IPv4 and IPv6 exits through dotdash and whether the machine's timezone keeps their clock: `sudo morzer task run location --output`. It never looks up around dotdash and changes nothing ([more](https://morzecrew.github.io/dotdash/latest/operate/leaks/#where-the-client-exits)).

- **Signed subscriptions**: with `subscription_signing_key` on every server of a group, each device's Xray config is signed with Ed25519 and ML-DSA-65, that earlier clients can't read, so update clients first. A client with `subscription_pin` set takes only a config signed for it and no older. Unset, nothing changes.

- **The manager's Checks warn when spares share what fails**: all servers leaving through one exit, or through one network as CleanIP or ipapi.is reads the exits, and all servers, or all relays of a group, at one provider, as each machine's Edit labels it.

- **One issued time for a group's signed configs**: the server's `subscription_issued` parameter, the same on every server of a group, lets a client move between them without refusing one as older. Server facts report the signing key's pin (`subscription_pin`), so every server can be checked to hold the same key.

- **The client's `diagnostics` parameter**: `diagnostics=on` logs each connection's destination and the rule that took it, such as `direct-2`, `direct_rules`' second line. It records what the device visits ([more](https://morzecrew.github.io/dotdash/latest/guides/client/rules/#which-way-did-it-go)).

- **The `tun` guide says what the kill switch guarantees**, on Linux, as a gateway and on a Mac, and which of it the client's tests check on every change, IPv6 and from boot included ([more](https://morzecrew.github.io/dotdash/latest/guides/client/tun/#what-the-kill-switch-guarantees)).

### Changed

- **The client needs morzer 0.26.0**: run `sudo morzer self-update` on each client before updating it; an older morzer refuses the release and keeps the one it runs. On Linux it checks Docker and Compose again, on a Mac neither.

- The manager's image and `bootstrap.sh` carry morzer 0.26.0, which reads the fleet rows machines on 0.25 write, and writes documents 0.25 reads, so the manager and machines update in either order.

- **The client logs no destination by default**: Xray's log no longer records each connection and where it went. `diagnostics=on` brings it back while you need it.

- **An authority may set the signing names**: a server's `subscription_issued` and `subscription_signing_key` and a client's `subscription_pin`, so on a machine under sync, setting them by hand needs `--force`. A value set before stays until a document sets it.

- **A canary checks a relay by its id at relays**: the manager sends it once the group's servers report it, and `canary-config` prints it for a canary set up by hand. Update the manager before the servers, and replace `<id>` in each hand-made relay line, or checks of the relay fail.

### Fixed

- **client**: a domain rule now matches what an app hands the proxy port by address, as an app that looks names up itself does with SOCKS5. The proxy port reads the name from the traffic for the rules; IP rules still match the address, which the connection keeps.

- **manager**: a line switched to **Through the manager** names the release its machines run, so after that Publish no machine updates itself. Before, each one's update timer kept installing releases until the manager named one, with auto-apply off at a second Publish.

- **manager**: a cover app release that moves its data to a newer generation now waits for you on each machine whose release reads an older one: through the manager it goes to the draft at the app's hour, not out with auto-apply. Its machine page and update dialogs say why and offer its ticket.

- **The documented way to take a Linux client's kill switch rules out when Xray can't start works**: after `sudo morzer stop`, run `sudo /opt/dotdash-client/current/killswitch/killswitch.sh off`. morzer runs no task while the client is stopped, so `killswitch-off` couldn't.

- **`scripts/bootstrap.sh` installs morzer 0.26.0**, the version this release's bundles are built with, instead of 0.23.0, which every server, relay and canary bundle already refused.

### Security

- **Recovery kits and authorities the manager makes use hybrid age keys** (`age1pq1…`, ML-KEM-768 and X25519), and machines it installs with such a kit keep their secrets on hybrid keys. Open a kit with age 1.3 or later ([more](https://morzecrew.github.io/dotdash/latest/reference/cryptography/#hybrid-age-keys)).

- **The manager signs every document with ML-DSA-65 too**, which machines it joins on morzer 0.25 or later check. Take over again a machine joined before to pin it ([more](https://morzecrew.github.io/dotdash/latest/reference/cryptography/#the-authoritys-ml-dsa-65-key)). Then an earlier manager can't send it documents.

- **The client refuses a subscription with an outbound dotdash never serves**: anything but VLESS, Hysteria2 and its DNS outbound, such as one sending traffic straight out. It keeps the links it has and logs the refusal.

- **`subscription_url` takes `http` only to a loopback or private IP address**; use `https` anywhere else. A client with another `http` URL doesn't start until it's changed.

- **A subscription refused through dotdash isn't fetched again directly**: the client tries its next URL instead. A fetch through dotdash that gets nothing or an error answer still falls back to a direct one.

- **Devices reach relays by an id of their own there, which no server accepts**, so a seized relay's device list gets nobody onto a server. Every link through a relay changes once: devices pick the new ones up at their next subscription refresh, and links handed out by hand need printing again.

- **Under `tun`, only Xray's own connections leave by the network interface**: they carry its mark, so a program that binds its sockets to the interface itself, as any can, no longer gets around dotdash, with Xray up or down. Such programs reach only the LAN, and NetworkManager may show limited connectivity.

- **The manager never looks up a server's own address**: server facts mark an exit a `direct` line may give, and the manager sends it to neither CleanIP nor ipapi.is, nor links its CleanIP report. Until a server is updated, its exit isn't looked up either.

## [0.36.0] - 2026-12-12

### Added

- **`bypass` sends traffic around dotdash under `tun` on Linux**, Xray down too: `tailscale`, a mark, a user or a network ([around dotdash](https://morzecrew.github.io/dotdash/latest/guides/client/tun/#around-dotdash)). Names still resolve through dotdash. The uplink needs `src_valid_mark=1` where `rp_filter` is on.

- **`bypass` on a Mac**: `tailscale` lets the open-source `tailscaled`, run in group `_tailscale`, out around dotdash with the kill switch on, and `group:<name>` another daemon ([a mesh VPN](https://morzecrew.github.io/dotdash/latest/guides/client/mac/#a-mesh-vpn)).

### Changed

- The manager's join has a server or relay report every 3 minutes, and a canary, acme-dns or cover app every 5, not every minute. Machines already joined keep their schedule until you change it with `config set fleet.schedule`.

### Fixed

- **Security:** on Linux under `tun`, a mesh VPN's own traffic, such as Tailscale's to its relays, no longer leaves directly while Xray is down. It goes through dotdash, as it already did while Xray was up, and stops with Xray.

- On Linux under `tun`, DNS to a mesh VPN's resolver, `100.100.100.100`, is no longer sent into TUN, so its names, such as those under `ts.net`, resolve.

- A client fetches its subscription through its own Xray as soon as Xray listens, instead of first through the system resolver, so a Mac under `tun` no longer starts without links for up to a minute.

## [0.35.0] - 2026-12-11

### Added

- **`killswitch=off` turns the kill switch off under `tun`**, on Linux and on a Mac, and `killswitch=on` turns it back on ([kill switch](https://morzecrew.github.io/dotdash/latest/guides/client/tun/#the-kill-switch)). The `killswitch-off` task takes the rules out on Linux too, after `morzer stop`.

- Under `tun`, `doctor` checks that the machine's resolver gives names Xray's fake addresses, so the client is no longer healthy while apps' lookups go to another resolver, such as another VPN's.

### Changed

- In the manager, Machines lists cover apps under Utilities, beside acme-dns, and no longer has a Cover apps tab. The topology's Show menu remembers its layers in the browser.

- **Breaking for Macs:** the TUN and the kill switch are under the `tun` profile, as on Linux: without it, dotdash-client is the proxy port alone. A Mac updated from 0.34.0 keeps its TUN with `sudo morzer config set installation.profile=tun`.

### Fixed

- In the manager, an acme-dns machine's page says which zone it answers ACME challenges under, not its document's serial. An upstream's latency no longer has a tooltip about 0.29's probe.

- On a Mac, a mesh VPN's resolver for every name, such as one at `100.100.100.100`, no longer comes before dotdash's, which stopped Xray from starting or left nothing resolving. Names under `ts.net` go to that resolver, which the kill switch lets DNS through to.

## [0.34.0] - 2026-12-11

### Changed

- **dotdash-client runs natively on a Mac**, under launchd: a TUN sends the whole Mac through dotdash, with a pf kill switch and the proxy port ([On a Mac](https://morzecrew.github.io/dotdash/latest/guides/client/mac/)). It needs morzer 0.25.0. A Mac running it in Docker Desktop can't update: remove it and install again.

- Servers, relays and canaries need morzer 0.24.0: run `sudo morzer self-update` on each before updating. A fleet publish runs the facts task only once the facts are 5 minutes old, 15 on a relay, so a machine reporting each minute runs a few hundred task operations a day, not 1,440.

- Joining or taking over a machine has it keep 500 attestations, here and on each backup target. The manager's check warns about a machine that keeps every one in either place, as morzer 0.24 reports both.

- Under the client's `tun` profile, morzer puts the kill switch's rules in at every boot, before the network, and systemd-networkd no longer deletes them; the client needs morzer 0.23.0. A unit added by hand from **From boot** is no longer needed: disable it and delete its two files.

- The manager runs morzer 0.25.0, which still reads every machine on 0.24. A machine still on 0.24.0 updates to 0.25.0 first, with `sudo morzer self-update --to 0.25.0`, as later morzer releases carry a signature 0.24.0 refuses.

- A server's Overview opens its side column on **Exit**, the address sites see and how clean it reads, above **Address** and **Cover**.

## [0.33.1] - 2026-12-08

### Fixed

- A machine reads **Updating** only until its row runs the new release with every service up, no longer for up to five minutes more. In Apply's rollout, a machine that took its document but still installs the release says **updating to** it, not applied.

- During a rollout in waves, Settings, **Updates**' Next gives each line its own wave, and the wave its machines still wait for: "Wave 2 of 3 · r1 after wave 1", where every line read the rollout's "Wave 1 of 3".

## [0.33.0] - 2026-12-08

### Added

- A newer dotdash-utils release for the cover apps you follow shows on the Overview and under Settings, **Updates**, and **Update now** sends it through their documents. An app whose document can't take it, such as uptime-kuma or one on an older morzer, says so and offers its update ticket.

### Changed

- The manager's device table only reads: its rows carry no boxes until **Select**, beside the filters, shows them with the bar of bulk actions. **Done** or Esc leaves and clears the selection, as does a bulk action that leaves nothing ticked.

- The acme-dns kind reads as **Acme** in the manager. Machines lists its tabs as All, Servers, Relays, Canaries, Cover apps and Utilities, and Settings, **Updates** puts the cover apps' line before Acme's.

- **Add machine** has **Take over instead**, for a machine set up by hand already: it closes and opens **Take over** with the name and kind typed, both still editable.

- The manager's Devices, **Groups** tab lists the groups as rows in one card: each reads its route and device count, and its direct links only where they differ from the network's. A row opens the group in a dialog, with its servers and devices, **Edit…** and **Remove group…**.

- Settings, **Updates** opens on **Next**: what each line installs tonight and at what hour, in time order, then what waits for you with **Make ticket**, and the quiet lines in one foot. **Lines** groups the kinds by the release they follow; each opens to choose who moves it, said for that line.

- The Overview's **Updates** shows the first rows of the same Next, or one row for **Up to date** or **Held**, with **Release hold…**. **Update now…** is the main button only while a line is behind; **Hold every update…** moved to Next's menu. Acme counts as a line everywhere, Update now included.

- **Update now** with the channel's newest on a Nightly line is a one-off: the line keeps reading Nightly, and once each machine runs it the manager hands the line back to its update timer, in the draft when auto-apply is off. An older release still stays; a line through the manager stays so.

- The Overview's three trends take their span, 24 h or 7 d, from one **Range** control above them. Path success's "24 h" was the only switch, and it didn't look like one.

### Fixed

- A server's facts no longer give the old lines' verdicts after its upstreams change: an edit of `upstreams`, `upstream_pin` or `ipv6` restarts the observatory service with the gate. For up to a minute, the publish after the change carried them under tags that by then named other lines.

- In Topology, canaries stand in a first column of their own and every CDN, a relay's or a server's, in the next, so a canary no longer sits on a CDN with its lines running through the CDN's. Turning canaries on no longer reorders the machines.

- Taking over an acme-dns set up by hand keeps its register token, so its first document changes nothing, and brings in the registrations its servers and relays hold, in either order. A machine added and not installed offers **Take over** beside **Install**, and a ticket reads done only once its output is in.

## [0.32.1] - 2026-12-07

### Fixed

- Apply no longer fails with an error 500 once a cover app the manager follows has joined while the cover apps' line leaves its release to its update timer: its document is empty then, and Apply shows it, and the release it drops, like any other.

## [0.32.0] - 2026-12-07

### Added

- The Overview has a third trend, **Traffic**: what devices moved through the servers over 24 hours or 7 days, as bars by the hour, against the span before. Servers count it with their `device-traffic` profile; a relay's devices count once, at the server they go on to.

### Changed

- The manager's image and `bootstrap.sh` carry morzer 0.23.0. Its fleet rows are ones 0.22 reads, so the manager and machines update in either order. On a machine, `sudo morzer self-update` makes the hourly fleet publish lighter: its journal read once, fewer Docker processes for the facts.

- **Add machine** picks the kind first, on a bar at its top, and checks the name as it is typed: a name another machine has, one removed in the draft but still live included, is said at once and Add waits for a free one. The manager refuses a name still live, as rename does.

- Cover apps show on Machines, each a slim row under its host, and in a **Cover apps** tab; a host serving the bundled page says "no cover app" by its name. The **Cover** card only reads, with one button: **Change…** opens one modal to keep, swap or uninstall the app.

- A cover app's page matches a machine's: **Overview** says what visitors see and names its host, beside **Document & sync**. **Edit** gives way to **Change cover** and **Uninstall** under **Actions**; its own release stays under **Edit** on its **Sync** card.

- In Topology, a server's line into its exit carries its delay alone, and none where the server's own figure says it already, so the label fits beside the inspector.

- An exit's flag comes from where CleanIP or ipapi.is place its address, the server's own only without them. Its panels in Topology space their lines apart, and ipapi.is's network type reads as ISP rather than Isp.

### Fixed

- In the deployment log, a Publish that starts a rollout reads as its first wave, "Publish · revision 49 · wave 1 of 3", beside the waves after it. A machine's change line names a field once where it is its section's own: "release: 0.30.0 → 0.31.0", not "release release".

## [0.31.0] - 2026-12-07

### Added

- Each kind's line in Settings, **Updates**, acme-dns and cover apps included, takes **Through the manager**: the manager names each new release itself. With auto-apply on it goes out at the kind's hour, in waves; otherwise it waits in the draft, and a newer one replaces it.

- A site's **Cover** card swaps its cover app for another, installed beside it first, or uninstalls one with its data. **Checks** warns about a site that serves the bundled page, and about one app serving most of three sites or more.

- The manager installs a cover app on a server or relay that serves the bundled page: **Add a cover app** on its **Cover** card picks one, the app fewest sites serve first. Its command installs the app with names and passwords of its own, then points the site at it once it runs.

- The manager follows a dotdash-utils cover app installed by hand: **Take over** on its host's **Cover** card. The app shows there with its health and release, opens a page of its own, and updates after the canaries under **Cover apps** in Settings, **Updates**. It alerts when down, and goes with its host.

- Machines has a **Cover** column for servers and relays, and a machine's page a **Cover** card: a dotdash-utils cover app by name, your own app, or the bundled page, in amber. Servers and relays report their `cover` in their facts for it.

- With a CleanIP API key under Settings, **Advanced**, the manager looks up each server's exit on CleanIP and shows its purity score, what it looks like, its origin, and whether it's a proxy, a VPN or Tor, on the server's page and in Topology. It asks every 6 hours and at most 20 new addresses a day.

- With an ipapi.is API key under Settings, **Advanced**, the manager gets a second opinion on each exit: VPN and which, proxy, Tor, abuser, owner and hostname. A server's **Exit** card shows each source's word side by side, and amber when the owner's network is seen in abuse.

- With **Upstreams** shown, Topology draws each exit as a node, one per address however many servers leave there, with each server's line into it, its tag and delay. Its panel lists what sites see and the lines into it; a server's other lines stay dashed beside it.

- The manager keeps each acme-dns parent's registration, made through acme-dns, pasted or read on Take over, and sends it as `acme_dns` to the servers and relays under it once the parent's CNAME points at it. Servers and relays publish their `cert_issuer` for it.

- The manager follows acme-dns (dotdash-utils 0.4.0 and later) as a machine: take it over or add it on Machines with the kind **Acme DNS**, listed under Utilities. It gets its updates, release and register token from the manager, which asks its API and zone each round, so one that stops answering alerts at once.

### Changed

- Topology draws a canary's line only where it finds a path blocked, or once you select the canary or a machine it watches, so the graph stays readable with canaries shown. A canary reading a CDN has its line to the CDN.

- Topology's inspector lists the canaries watching a server or relay as rows, each with its newest reading of it, by group on a relay. A CDN gives its share through once, in its tile.

- A server's paths on its page name each canary alone, since the server is in one group. A path's tip no longer says whether the hello split went through.

### Fixed

- A machine sent a release reads **Updating**, in blue, from Publish until its row runs it with every service up, rather than **Document waiting** under what needs you. Its Release tile and its row on Machines say which release it goes to. Past **Updating for at most** and one fetch, what holds it shows as before.

- **Update now** offers the newest patch of each recent minor, as the registry lists them, so 0.29.1 rather than 0.29.0.

- **Update now** on a kind whose machines each had a release of their own left nothing to update, and **Continue** stayed off. A kind's update now moves them to the kind's release. Only one that holds stays.

- The Overview's list of what needs you gives each machine's health, such as **Document waiting** and when it was sent, rather than its row's count of services. A Health tile waiting for a document says when it was sent, not its serial.

- A machine's Release card leaves out **By itself** while a release is named for it: its update timer installs nothing then.

## [0.30.0] - 2026-12-06

### Added

- The manager sends a named release for more than one machine in waves: one server of each group at a time, then half the relays, then canaries and clients. A failed update, a refused document or a slow wave pauses it, and the Overview and Apply offer **Go on now** and **Stop**.

- The manager's Settings, Advanced, take **Updating for at most**: how long a machine's update, sync or restart reads Updating, not Down, 30 minutes by default, 10 to 60.

- Relays take `gateway_interval`, the seconds between fetches of every server group's device list, 60 by default. A device added or deleted on a server reaches the relay within it.

### Changed

- A machine page's header gives when its row was written only while its Health tile says healthy: otherwise the tile gives the row's age.

- A number in the manager's settings and dialogs takes its unit inside its field, so the fields line up whatever their unit.

- The manager's tab icon is its sidebar's mark, the violet dot and dash on dark violet.

- **A device's Edit** holds its name, group, pools and desktop, so its row's menu is Show links, Edit, Renew link and Revoke. Machines and CDNs open theirs from **Edit** too, E on a machine's page. A device's Links name each link by its server or relay rather than its host.

### Fixed

- With auto-apply on, the round after a Publish sent every machine its document again without its release, so a release or hold set in the manager went back to the machine's update timer. Auto-apply now sends the documents Publish does.

- A server mid-update keeps its place in its group's order, so auto-apply sends its relays no document as it goes and none as it comes back. Past **Updating for at most**, or after a failed update, it goes last as before.

- A machine whose row was written during an update, a document's change or a restart, or up to 5 minutes after, reads **Updating**, **Applying** or **Restarting** in blue everywhere, as its Release tile shows the update, not **Down**. It needs nothing of you and alerts nothing until its next row.

- A relay's leg to a server that is itself down or updating reads **waits for** that server, muted, on both their pages and the topology. Otherwise it reads **no answer** or **refused**, never the relay down.

- **Down** and **refused** are red wherever a machine's health or a relay's leg shows them. The Health tile showed **Down** in amber, and the topology **refused**.

- A machine's page says a facts problem once, on its Health tile, without the installation's id. A long problem in the page's header is cut to its line, with the whole in its tooltip.

- A row or facts read between the write of a machine's row and its signature's reads again before saying the row doesn't verify. A real change of key is still said.

- Topology's group panel shows a server's latency the way it shows a relay's, and a row's hover sits inside the panel.

- Moving devices to a group that holds a device of the same name failed only on submit: that group is now offered disabled, with the names it already holds.

- **Where the time goes** added a relay's own figure for its leg, a fetch on a new connection worth several round trips, so its parts could add up to far more than the round trip. The leg is now what the way to the entry and the upstream line leave, and parts that still add up to more leave the round trip whole.

## [0.29.1] - 2026-12-06

### Changed

- The manager's sign-in, unlock, recovery and setup screens, and enrolling a passkey or TOTP, take the graphite look of the rest: neutral buttons and the kit's own fields and switches, as the step-up prompt has.

- **Where the time goes** drops the strip of machines over its bars: the title says the path, the bars and cards give its figures, and the upstream line's card names the line. A segment too narrow for its label shows its figure alone, or nothing.

- A CDN's page no longer repeats its share through beside its name, since its first tile has it. Its Overview reads as a machine's: one table of its hosts, each with its share through and every canary's newest reading of it.

- A machine's CDNs card reads the same on a relay, server or canary page: each row opens the CDN's page, its kind under its name, and its state at the end with what that is of beneath it (over 24 h, from 2 of 2).

- Checks' Passing list sets each area's title on a band of its own, apart from the checks under it. A verified snapshot says only that it opens with your passphrase, and what falls short: a network from before the last publish, or no recovery kit.

### Fixed

- Apply's Deployments sent older ones to an Activity list that does not exist: **Show older** lists the rest of the 100 kept.

## [0.29.0] - 2026-12-06

### Added

- Checks warn about a machine that keeps every attestation (`retention.attestations` unset), which piles them up on the bucket for good. Only a machine whose morzer reports it in its row is judged.

- Machines has a Through · 24 h column on every tab: a server's or relay's share of its canaries' path readings that got through, a canary's of its own readings of every target, so a dip on all of them points at its network. Its sparkline takes the row's health colour, and it sorts with a client's — last.

- Add a server like … and Add a relay like … in a server's or relay's Actions open Add machine under the next free name, with its group, or a relay's groups, tunnel groups, server link, spare and standby, and its release. Its provider, address date, domain, upstreams, credential and CDNs you fill in again.

- A server's, relay's or canary's page has **Read facts now**, as Apply does: one round reads every machine's facts at once.

- A canary times its network's distance to each entry machine, a plain TCP connect to its address each round, in its facts as `hop_ms`. A relay's facts name the server, or relay, each group goes through now, as `picked`, and a server's its `upstream_mode`.

- **Where the time goes** splits a canary's round trip on a path into the way to the entry, the relay's leg and the upstream line, and its new connection into setup and the site's round trips, and says what stands out. It opens from any latency in a paths matrix and from **Break down** on a canary's Topology panel.

### Changed

- A canary's `latency_ms` is one round trip through each path: the probe's GET again on the connection it kept open, what a device that keeps its connections waits. It was the fetch on a new connection, about three times that, so charts drop from this release.

- A canary's facts carry `first_ms`, that fetch on a new connection with its handshakes, shown in the tip of each paths-matrix latency.

- The gate times each upstreams line by `upstream_probe_url`, plain HTTP by default, so a line's delay is about one round trip through it, where `probe_url`'s HTTPS added the TLS handshake, a second. `probe_url` is the health check's alone.

- An upstream's delay says in its tip, on the Groups card, a server's page and Topology, what the gate's probe times.

- A relay's Links settings tick the paths devices get, from what it serves, where Paths off was a line to type, which took `hy2` for the `hysteria2` the roster names. **CDN links only**, the old Devices reach it through its CDNs alone, sits above them and greys them out while on.

- Every relay serves a site of its own under its domain, which it now requires, as a server does: Caddy, subscriptions through the relay, XHTTP, CDNs and the door come with any relay. Its facts always carry its CDN path, and `entry_host` left at `none` takes the domain.

- A relay's `hysteria2` and `http-origin` profiles combine with any other, and no longer need `own-site`.

- A relay's `own-site` profile is accepted and ignored, to be removed later. A relay that runs it updates as it is. Keep it in `installation.profile` while you may still roll back to 0.28, which needs it there.

- A relay's install ticket in the manager asks for its domain alone, now required, and installs without `--profile own-site`. A relay of 0.28 on a borrowed site is still followed, and its warnings say it needs a domain and the update.

- A server's or relay's History no longer charts its devices on each list, a count that moves only when the roster does. Its Devices cards are who connected and what they moved, read by the `device-traffic` profile, and say how to turn it on where it's off.

- The CDNs page has the Machines page's toolbar: Needs you keeps the CDNs down, off, under their line, or not checked for a reason you can fix, and a filter finds one by its name or any of its hosts. A CDN's name no longer carries a tooltip.

- A CDN's page is laid out as a machine's: its tiles, then Overview with its hosts and readings, and History with a card per host that opens the chart of every host over 24 h, 7 d or 30 d. Its warnings join the line under its name, and the large chart at its foot is gone.

- A machine's name is the first field of its Settings, and Rename… is gone from Actions. Save renames it at once, outside the draft, then puts the rest in the draft, as the dialog's foot says, and its toast's Undo names it back.

- Adding an update to the draft no longer opens Apply: Update to … on a machine's page, and Update now… under Settings › Updates or Update… on Overview, close where you were with the saved-to-draft toast. Their button is Add to draft.

- Write-only secrets are a row, never an open field: Change… and dropping the kept one from its menu, or Set… beside a muted Not set. On a page Set… opens a dialog that saves at once; in a dialog it unfolds the field in place. This covers credentials, the bot token, the sync hint, upstreams and a door CDN's gateway path.

- Topology's canvas fills the window below its toolbar whatever the graph's size, the graph fitted and centred in it, where a small graph got a short canvas.

- A server's Paths, and a relay's that carries one group, have a row per canary, under Canary: its name, when it read and whom it speaks for, then its paths. A relay carrying several groups keeps a canary's rows by group under its name.

- A canary's CDNs link to each CDN's page, in place of a tooltip with its hosts.

- Cards side by side on a machine's Document & sync, a canary's Overview and a CDN's Overview are one height.

- The manager sends `Referrer-Policy: same-origin`, not `no-referrer`, and takes its name in any case and with `:443`. A request it refuses, for another host, another origin or a body too large, says so in forze's words, and a restore once set up is refused before its body is read.

- A machine's device traffic is drawn as bars, the bytes its devices moved in each step, on its History card and in the chart it opens. That chart, and the ones of its connected devices, upstreams and legs, no longer offer a canary to read them by: they're the machine's own counts, every device's summed.

- Apply says why a relay's `relay_flags` take a CDN host just added off: it stays off devices' links until a canary reads it through, then goes on by itself under auto-apply, or at the next Publish without it.

- With every machine on the newest release, Overview's Updates says Up to date with a quiet check, and drops its Update… button and its one-release bar. Settings › Updates says "Up to date: every machine runs …" and that new releases install nightly, not "tonight". Update now… stays there for pinning a release.

- A relay's legs are named by their server group on its History cards and in their chart, its host on hover only: by the server's name, or else its host, only where a group has several. A machine's Traffic card has no foot line.

- The canary's health check, which `status`, `doctor` and every install, update and sync run, uses far less memory on its machine: one Docker command of about 40 MiB for the whole check, where it started one for each try, four at a time.

- Settings › Deployments lists the newest 10, the older ones in Activity. A door CDN's checklist adds that a CDN taking an address only gets the relay's public IP and the door's port as its origin.

### Removed

- **Breaking:** a relay's borrowed site, the `site` parameter. A relay with no domain refuses to update and stays as it is: point a domain at it, `sudo morzer config set installation.domains=<it>`, then update it, and its servers take its new line, by hand or from the manager.

### Fixed

- A group's card on Overview, and the health line's paths through, count a server's paths only while devices reach it themselves (its group's direct on), where they added every server's to its relays'.

- A machine whose fleet row the manager couldn't read in a round keeps the one read before, where Apply showed its documents dropping their release and a relay's `cdn_hosts`, changes Discard couldn't take back, until the next read.

- A chart's Latency choice (Median, p90, Max) stays in place, disabled, while it shows Through, so the controls beside it no longer jump.

- Topology's group pills and Inspector count a group's devices as the roster has them, where they counted a relay's list for it, its canaries included. A server's pill shows its fastest upstream once every one is up, and how many are up only while one is down.

- A host taken out of a door CDN stayed on its relay, so devices kept an unnamed link through it. On relays of 0.29 and later the manager sets `http_origin_host` from their door CDNs, and `cdn_only` from their settings, so a removed host leaves at once.

- A machine's History has no card for a CDN host it no longer carries, and taking a relay over makes each of its door hosts an unnamed door CDN.

- A machine's History after more than a week off charts its readings since at the step asked, where it fell back to whole hours.

- A machine's facts read while it was writing them no longer say "not signed by the key the roster lists": the manager reads them again a moment later. A morzer refusal reads as its message, not as its JSON.

- Apply's rollout counts its "sent … ago" and each machine's time on by itself while it rolls out, and its spinner turns.

- Apply's unchanged machines unfold below their line, which stays where it was.

- Apply's rollout keeps each machine's time on one line, so its rows line up, a waiting one's included.

- A machine's Release card says once when its timer installs a release: Newest reads `0.28.0 · marked safe to roll back`, and By itself keeps the hour.

- The canary's health check checks every target: with more than four, it checked the first four alone and counted the rest as getting through, so `doctor` passed with every target blocked.

## [0.28.0] - 2026-12-05

### Added

- CDNs are the manager's own, each in front of a relay or a server, with a kind, its hosts and a name shown wherever its host was: pause one, move it, or put it whole in a pool. A host new to its relay stays off devices' links until a canary reads it through. Each CDN has a state, a checklist, and a check in Checks.

- The manager has a CDNs page, under Network: each CDN's share through over the last day, failing first, and the hosts relays report that no CDN holds. Add a CDN ends on its checklist, commands ready to copy. A CDN's page has its hosts, readings and history, and a Setup card that ticks itself.

- Topology draws CDNs when you tick CDNs under Show: a small cloud pill beside its relay or server, with its name and share through, on a solid line for HTTPS or a dashed one for a door. Selecting one shows its readings and hosts, and Find takes a CDN's name or host.

- Devices' links through a named CDN are titled by its name, `r1 · edge a` for `r1 · cdn 2`, on a relay's CDNs and a server's own, from the server's new `cdn_names`, which the manager sets. Every device's app shows it, so pick a name that says nothing of the provider or the account. An unnamed CDN keeps its number.

- A canary checks a server's own CDNs as it does a relay's, through the CDN as devices' links go: the server's facts carry its CDN path, and the manager puts its CDNs on the server's canary line. By hand, add `cdn=<host>,… cdnpath=<the facts' cdn_path>` to that line in the canary's `targets`.

- A relay's facts carry its CDN path whenever it has a site of its own, before any CDN is set, and with the `http-origin` door its port and the addresses it answers, for the manager to show what a CDN's form needs.

- The manager's slow line is set per canary and target, in the canary's Settings, as latency depends on where the two sit; Slow path above, by default, covers the rest. A CDN through below 80 % reads failing, not below 100 %: Settings › General sets it. Both take effect at once and never go out.

### Changed

- The manager's image and `bootstrap.sh` carry morzer 0.22.0. A machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read, and that manager won't publish to it, so update the manager before any machine.

- CDN names now reach devices' links, through servers of 0.28. The manager's upgrade makes a CDN of every host a relay reports and of each server's CDN hosts, keeping any name it gave one, so rename any that says too much before you publish to a 0.28 server.

- A relay of 0.28 takes its SNI names and its door's edge addresses from the manager: `cdn_hosts` from its HTTPS CDNs' hosts, `http_origin_from` from its door CDNs' Edge addresses. On the relay, `config set` of either needs `--force`, and a host added there alone leaves at the next Publish: make it a CDN first.

- Update to … on a machine names the release in its document when it can take one, so Publish installs it within a sync with no command to run. A release that needs you first, or a machine that takes no named release, still gets a ticket, and the dialog says which and why.

- The Overview's latency tile turns amber while any path's last reading is over its own slow line, and says how many, rather than comparing the fleet's median against one line.

- A canary's page has no Paths tab: its Overview's table has every path, with burst, UDP, IPv6 and CDN. Paths tables no longer repeat the host the canaries reached, nor say a canary speaks for every device.

- A relay's leg cards in History name the server each reaches, with its host in the card's tooltip. Snapshot ages under Backups are a size smaller.

- The manager's pages use the whole window width, and a modal blurs the page behind it. A dialog that opens another, such as the confirm-it-is-you prompt over Links, hides until the second closes, so only one shows at a time.

- Canaries and server groups are picked from dropdowns that hold any number: As read by on a machine's history, and the group filter on Topology, Devices and Machines, where every group is chosen until you untick some. Topology's Canaries and Upstreams toggles moved into a Show menu.

- The chosen segment of a segmented control stands out, the collapsed sidebar has an expand button, a busy button's spinner replaces its icon, and a path a canary didn't try reads as a muted dash.

### Fixed

- A relay's Caddy refuses to start on a `cdn_hosts` or `http_origin_from` word it can't use, saying so, and `config apply` undoes the change. Before, a stray word or line reached its configuration.

- A relay renamed in its devices' links no longer loses its devices: since 0.26 it refused that document whole while its servers took the new name. Only a relay of 0.28 or later gets the name. An older one, one cut off included, gets its document again under its old name, and the manager says to update it.

- A machine on a newer morzer than the manager's no longer reads as having no row yet, or as having refused its document. The manager's morzer refuses that machine's fleet row whole, so it can't read the row or publish to it. The machine's page, Machines, Publish and its facts now say so, and to update the manager.

- A request the manager never answers, as over a half-dead SSH tunnel, fails after 30 s for a page and 10 minutes for an action, saying so, and the page can try again. Before, it held its page or its button until a reload.

- The manager's UI keeps working when the browser reports it is offline, as it can after a sleep, a VPN reconnect or a network change, while the manager still answers. Before, every action and page waited for the browser to report it was back online, and only a reload freed them.

- The Overview's group chains draw each relay's leg to its server as one line, with its time, and the upstream lines' delay as a range. A narrow card drops the kind word before a figure instead of cutting it off.

- A machine whose last fetch says current, its newest document already applied, no longer shows that fetch as a warning.

- The Updates bar on the Overview and in Settings › Updates drew every release the same grey. The newest is in the accent now, and each older one a step greyer, in the legend too.

- On a machine's page, the Health tile's detail runs to two lines, with the whole text in its tooltip, where it was cut off after one. A machine not following the manager reads `not following` in the Document tile, with the reason beneath. The header's `and 2 more` sits on the same line as the status before it.

## [0.27.0] - 2026-12-04

### Added

- The client's tun profile can answer connections from off its networks, such as SSH or HTTPS a router forwards: list the local TCP ports in `inbound_ports`. Only replies to those inbound connections leave by the physical uplink; everything this machine opens still goes through dotdash, and the kill switch stays closed.

- The client runs on a Mac with Apple silicon and Docker Desktop, as a proxy port: apps set to use it go through dotdash, with the same rules. Nothing routes the rest of the Mac; the tun profile and its LAN gateway stay Linux-only, and a Mac refuses them.

- The manager has a Slow path above setting, in Settings › General, 300 ms by default: every latency in the UI turns amber past it. It takes effect at once and never goes out to machines.

- Settings › Updates shows each kind's newest release on its channel, with its date and whether it rolls back safely, and Update now installs it on that kind, which then stays on it until set back to Nightly. A machine's Release tile offers the update and follows it to done.

- The Overview draws the fleet's path success and latency over 24 hours or 7 days against the span before, and a timeline of what happened: publishes, auto-applies and why, snapshots, verifies, renames and checks.

- A device being revoked can be kept until Publish, and a device moved to another group reads as moving, from its old group, with its links changing at Publish.

### Changed

- The client needs morzer 0.18.0 or later, up from 0.17.0: the first that reads which platforms a bundle and its profiles run on.

- The manager is redrawn on one design: graphite by default, one type scale and the same components on every page. Explanations sit in tooltips on the cells and terms they explain, not in legends under tables, and charts fade under their lines.

- A device is edited in dialogs, not a side sheet: Links with its QR, Settings, Rename, Move, Pools, Renew and Revoke. Tables and cards only read; Groups' direct links are changed in an Edit dialog.

- Diagnostics shows which pseudonym stands for which machine before you share the report. A machine's history marks when it was renamed, and a chart opens to a detail with every series, its median, p90 and max.

- The backup passphrase moved to Settings › Backups and recovery, where each snapshot says why it was taken. Lock asks first, and the top bar has no search.

### Fixed

- A device renamed in the manager read as two rows, one added and one revoked; it is one Renamed row now, and one change in Apply. A machine's history continues across a rename, and Undo in the rename toast renames it back, its links' name included.

- The manager said "None yet" beside snapshots it had taken before a restart, and counted canaries and clients among the machines to back up.

## [0.26.0] - 2026-12-03

### Added

- The manager opens on an Overview: machines healthy, relays live and burnt, paths getting through, devices and failing checks, what needs you, staged updates and each server group's machines. Until the first Publish it holds the setup checklist, in place of Getting started.

- Checks list only what needs you: failures, warnings and unknowns. A warning or an unknown can be dismissed until it changes, until the next release, or for a week; a failure can't. The sidebar counts what is left.

- After a Publish, Apply follows the rollout: each machine applied, waiting, refused with its reason, or not sent, until every one has answered, across a reload too.

- The manager renames a machine without touching it: it keeps its folder in the bucket, its record and its canaries. A relay's name in its devices' links changes too if you ask, with Publish. A device keeps its links when renamed.

### Changed

- The manager looks calmer: soft surfaces, a state as a dot and a word instead of a badge, and the longer explanations behind an ⓘ.

- A machine's page opens with its figures as tiles, then tabs: Overview, Paths, History, and Document & sync. History has the trends, a card per path, upstream or leg with its change against the span before. Its settings moved into Actions, a dialog with side tabs.

- Topology draws each machine on one line, with its state and one figure. A click highlights its chain and opens an inspector beside the graph; a group filter, canaries and upstreams as layers, and a search keep a larger network readable.

- Devices, Pools and Groups are tabs of their own, and a device is renamed in its row, its new name checked as you type.

- Apply reads as a review: a checklist of what Publish needs, then a card per machine, folded to what it adds, removes and changes.

- Settings come in sections: General, Updates, Login, Backups, Alerts and Advanced, each setting marked as going out with Publish or taking effect at once. Updates gathers the hold, each kind's release and the machines on each version.

- The manager's sign-in asks for the passphrase first, then the TOTP code in six cells, and signs in on its sixth digit, so a code doesn't run out while you type the passphrase. Passphrase fields say when Caps Lock is on.

### Fixed

- A backup, the one before an update included, no longer stops a server's Caddy, a relay's Xray or own-site Caddy, a canary's probe or a client's proxy: no new tunnel connected while it ran. An update's restart of Caddy follows Xray within a second, not five.

- A server's or relay's Caddy, stopped by an update, exits within about 2 s, not the 10 s an open XHTTP stream through it held it: new tunnels connect again that much sooner.

- The manager bundle with `front=external` no longer requires its `https_port` free, which your own front holds: an apply with the manager stopped refused it as taken.

- A machine's history in the manager mixed every canary's readings, so a canary near it and one far averaged into one latency. It shows one canary's at a time now, with a choice where two or more watch it.

## [0.25.0] - 2026-12-03

### Added

- The manager bundle can serve its name behind a TLS front of yours on the same machine, such as a Caddy already holding 443: `front=external` with `domain` runs no front of its own, and yours passes requests on to `127.0.0.1:8470`.

- The client's rules take `AND,((DOMAIN-SUFFIX,github.com),(DST-PORT,443))`, matching only when all its conditions do (one name, one address and one port at most): GitHub's web through dotdash and its SSH around it, say.

- **Diagnostics**, on Checks, makes one support snapshot to attach to an issue: every field allowlisted, machines and groups by pseudonym, no address, domain, key, id, URL or credential, previewed exactly as it saves as Markdown or JSON.

- **Checks**, in the manager's sidebar, lists the fleet's security and recovery rule by rule, each with its evidence, the machines it names and a fix: documents refused or expiring, snapshots and backups, shared credentials, certificates, mixed releases, the manager's exposure.

- **Verify**, on the Snapshots card and daily, reads the newest snapshot back from the bucket and the mirror and opens it as Restore would, so a copy is known to restore, not only to have gone up.

- **Deployments**, under Apply, lists each time documents went out (your Publish, auto-apply or a renewal) and what each machine did with its own: applied, refused with why, superseded by a later one, or still sent, with the changes Apply showed.

- The manager can hold a release or name one: **Hold every machine's updates** or **Every server's release** (relay's, canary's) under Settings, Network, or a machine's own **Release**: hold, or install a staged release and stay on it. It needs morzer 0.21 on the machine and a Take over again.

- The manager answers at a name of yours beside `localhost:8470`, behind a TLS front: `--origin https://<name>` or `DOTDASH_MANAGER_ORIGIN`. Ticket one-liners then run from any machine. A passkey works at the name it was enrolled at; TOTP with the passphrase and the SSH tunnel work at both.

- A canary checks its targets all the time, in a `probe` service: each path every minute, its freeze checks and burst every 10, and each CDN, which bills what crosses it, hourly (`check_interval`, `freeze_interval`, `cdn_interval`). `facts` answers in seconds with each target's latest reading and when it began.

- A sync hint: the manager changes a name in your acme-dns zone after each publish that sent a document, and machines with morzer 0.21 read it each minute, fetching only when it changed, plus hourly. Documents still arrive within about a minute and a half, and the bucket sees a request per machine per hour.

- A canary's facts say why a CDN in front of a relay failed: unreachable, its download stalled, or its upload stalled. The manager shows it beside the CDN in the canary's reading.

- The manager can send every request it makes, to the bucket, Telegram and acme-dns, through a proxy, so the bucket's log names the proxy and not its own address: the bundle's `proxy` secret, or `--proxy` (`http://`, `socks5://`, `socks5h://`). The manager bundle needs morzer 0.20.

- A machine's ticket has it report its row and facts every minute and fetch its document every 2 minutes, a canary every 5, and the manager reads every minute, which Settings, Network changes. A block shows a minute or two after it starts, not up to an hour after.

- A relay's facts carry each leg's latency through its tunnel, to each server of a group or the next relay on the way, as its gateway measures it every minute. The manager shows the fastest beside each group on the relay's page, and every leg's in its tooltip.

- A relay can fetch its documents and send its facts and backups through its own tunnel, so the bucket sees its servers' exits and not its address: **Sync through its tunnel** in its settings, set by Take over again while it reaches one of its groups, and undone by a run that reaches none.

- Machines update themselves: a ticket that installs or takes one over has it follow its bundle's `:stable` channel and install, at an hour by kind, each release that may install unattended, servers at 02:00 UTC, relays at 04:00 and canaries at 06:00. A machine joined before takes it with Take over again.

- The manager sends Telegram alerts once a bot token and a chat are set under Settings, Alerts: one message per round, each change once, for a relay burnt or back, a path off, a machine down or refusing its document, a canary cut off, a certificate running out. Telegram sees machine names and verdicts alone.

- A release a machine leaves staged gets an **Update to …** action on its page in the manager, a ticket that installs it with a backup first and rolls back if it fails.

- The manager keeps a history of what canaries, servers' upstream lines and relays' legs to their servers report, sealed under the passphrase: each round for 7 days, by the hour for 90. A server's or relay's page charts its paths, lines and legs over 24 h or 7 d.

- A ticket's dialog in the manager shows its script running, then its result, or why it stopped and that nothing was kept, and an expired ticket. **Cancel the ticket** spends one whose command stopped before its output came back. A **Through** field sets how your terminal reaches the machine.

- The manager bundle serves the manager at a name of yours over HTTPS, through a Caddy front of its own, once `domain` is set: `cert_issuer=acme-dns` takes a wildcard over the name's parent, which keeps the name out of the certificate logs, and `allow` lists the addresses it answers, closing the connection on any other. With `domain` empty, as by default, nothing runs beyond the service on loopback.

- A relay that syncs through its tunnel reads the sync hint through it as well, from a DNS over HTTPS resolver you give on the Sync hint card, so its local resolver sees no lookup. Take it over again to apply it; it needs morzer 0.21.

### Changed

- The manager's image and `bootstrap.sh` carry morzer 0.21.0. A machine that ran morzer 0.21 publishes fleet rows a manager on morzer 0.20 can't read, so update the manager before any machine.

- A relay and a canary may now install a release unattended, as a server may: going back from this release to an earlier one loses nothing. A relay before 0.19.0, or a canary before 0.24.0, takes 0.24.0 by hand first.

- The manager's `manager.key` is in forze's key-file layout now: the first unlock, or restore, on this release writes it again with a new master key, so going back to 0.24 is a restore of the pre-update backup. Older snapshots still restore. Take a snapshot after that unlock, for Verify.

- The manager counts a canary's reading once, by its `measured_at`, however often it is published, and a target the canary has not read yet neither for nor against it. Machines shows that target's chip plain, not red.

### Fixed

- A canary failed its health check, and so its install and every update, while any one of its targets was blocked, which is what a canary watches for. It passes now while any target gets through, naming the blocked ones, and `doctor` fails, as before, when none does.

- A canary's install ticket was made while its targets didn't know its id yet: they refused it, and the install waited on its health check until it gave up. The manager makes the ticket once each target has applied a document naming the canary, and says which one it waits for.

- A ticket's script on a machine that had morzer but not sops, age or Docker ran `morzer init` anyway, which failed at the recovery recipient. It now runs `bootstrap.sh` first, as it does without morzer.

- After a failed install, the next ticket took the leftover directories for an installation, skipped `morzer init`, and failed at its first secret. It now asks morzer whether the product is installed.

### Security

- A stranger who reaches the manager can no longer lock you out. Failed sign-ins, unlocks, recovery codes and tickets lock only the address they come from (an IPv6 /64). Starting a recovery prints the live code again instead of replacing it, and passkey sign-ins others start push nobody's out.

- A TOTP or recovery code is checked before the passphrase, so a guess without a valid code costs the manager no Argon2id. Bodies sent before a session are capped at 64 KiB (a restore during setup at 32 MiB), at most 256 requests run at once, and `/openapi.json` is no longer served.

## [0.24.0] - 2026-12-01

### Added

- A server group may set `direct` of its own in the manager, in place of the network's, and a relay may be standby in some of its groups alone: one group's devices can reach their servers straight while another's go through relays.

- A canary in the manager watches several servers and relays, ticked in its settings: each server in its group, each relay in every group it serves that has a server, by an id of its own there. Its page shows a reading per target, and a canary from before keeps its id in its old group.

- The manager reports a relay whose canaries get through in one group but fail every path in another while it says it reaches both: its leg to that group's servers is likely down.

- A server's facts carry whether each upstreams line answers and how fast, by its tag alone, from the gate's probes, so a dead backup shows before the first line fails. The manager shows each on the server's page, and Topology how many are up.

- The manager is a morzer bundle too, `ghcr.io/morzecrew/dotdash/manager`, released with dotdash on the image of the same release: `morzer init` installs it on a server or VM, its data volume in morzer's backups. Docker Compose still runs it on a laptop.

- A canary in the manager may speak for device pools: a relay every canary of a pool fails, while others get through it, leaves that pool's devices alone through the servers' `pools`, and a spare may stand in there. Machines and Pools show where a relay is burnt for a pool.

- A relay's `tunnel_group` takes several groups, comma-separated, such as `b,a`: a cover app's `tunnel_host` goes through whichever of their servers answers the relay's probe fastest, so it still works while one group's servers are down. In the manager, tick them in the relay's settings.

- The manager's passphrase can be changed, under Settings, Login. It comes with a new master key, so a snapshot from before opens nothing sealed after it, and the manager restarts locked, ending every session. With each person's own passkey, that is how someone who shared the manager is taken off.

- The manager takes an optional mirror, a second bucket at another provider: its snapshots go there too, and each machine's script adds it as a second backup target under the same prefix. Documents stay on the first bucket, where the manager reads facts; a machine joined before takes it with Take over again.

### Changed

- `bootstrap.sh` installs morzer 0.20.0, and the manager's image carries it. Update the manager before a machine's morzer: a machine on 0.20.0 publishes fleet rows the manager's older morzer can't read. A `network_mtu` change with a cover app on the network is refused before anything stops.

- The only relay, judged burnt, is kept as before, and the manager now says so plainly: it is blocked or the canaries' network is down, and a second relay or a spare would let one stand in.

- A device's subscription comes from every server of its group that applied the keys, then its own-site relays: the manager's Links and `client-config` list each one's URL, a burnt or quiet server's last. A client machine takes them all, one a line, and its fetch tries each in turn.

- The manager sends a canary one `targets` secret, a `canary/1` line per target, in place of its `dotdash_*` values. A canary of an earlier release gets no document from it until it is updated, and Apply says so; its readings still count meanwhile.

- **Breaking for canaries:** a canary checks several servers and relays, each as one group's device, from a `targets` secret of `canary/1` lines, with a reading per target in its facts. Its profiles and `dotdash_*` settings are gone. Update the manager first; on a canary set up by hand, set `targets` before updating it.

- `canary-config` prints a canary's `targets` line for each server of the group, on every transport it serves, and `relay-entry` one for the relay, where the group, the canary's id and its Hysteria2 password are left to fill in.

- A canary's `control_url` takes several sites, comma-separated: `internet` is true when any of them answers, and `direct_ms` is the first one's that did.

### Fixed

- A spare could stand in for a burnt relay of groups it doesn't serve, leaving those groups' devices with nothing. A spare that serves every group the relay did goes first; one that serves only some stands in where none does, and says which groups go without.

- A canary's `targets` were refused whole when a relay's CDN at its door had a path ending in `/`. The manager sends that path without it, as XHTTP adds one anyway.

- One group's dead server could burn a relay for every group, as its canaries' failed readings through that group counted against it. A reading through a group the relay's own facts don't say it reaches no longer counts, and the verdicts say why.

## [0.23.0] - 2026-11-30

### Added

- A server's facts carry its upstream's exit as its subscriptions' title shows it, the country's flag and IPv4, and the manager's Topology shows it on each server. A server with subscriptions off asks for no exit, so it shows none.

- The manager's Machines has a tab per kind with columns of its own (a server's group, domain, exit, transports and certificate; a relay's state in each group, its entry and entries; a canary's target, last reading and paths), a search by name, a group filter and a "Needs attention" filter, and sorts by any column.

- A machine's page shows what its fleet row says: services, drift, last operation, backups, and its document published, applied or refused and when, with its last fetch and how often it fetches.

- A machine's page shows what its facts say: a server's ports, transports, exit and the relays serving its group; a relay's entries, its state per group and its device counts; a canary's paths with their times, UDP, IPv6, freezes and what stops REALITY.

- After a Publish, Apply shows each machine waiting to pick its document up until its row says it applied or refused it, with how often it fetches and `sudo morzer sync now`, and the manager reads the rows every 30 s for up to 10 minutes instead of every 10.

- How often devices fetch their subscription again is a server parameter, `subscription_refresh`, in whole hours from 1 to 24, 6 by default. The manager sets it on every server from Settings, Network; left empty, each server keeps its own.

- A server's facts carry its exit's score from proxycheck.io: its risk from 0 to 100, its network's type and its proxy, VPN and hosting flags, asked through the upstream at a new exit and otherwise daily. The manager's Topology shows the risk beside the exit, the rest in its tooltip; `exit_score_url=none` asks nothing.

### Changed

- The manager's Devices page reads first, its edits in each device's menu: links, desktop, moving, pools, renewing and revoking, the last two asked once more. Devices ticked in a group move, join or leave pools, or are revoked in one edit, and moving says a device keeps its id but gets new links.

- The manager's pools are cards of their devices and hosts, whose members are picked, never typed: devices by group, each relay's own host and CDNs from its facts, and the servers' CDN hosts. A member the manager knows nothing of is flagged, and renaming a pool keeps its members.

- The manager's Document column says what a machine did and when ("applied 4m ago", "pending: published 2m ago", "refused 1h ago: unmanageable"), the serial behind a tooltip.

- A machine's page is read-only until Edit settings, which opens them in a panel. Its tickets are actions of their own, each behind a dialog: only Install asks for a domain and upstreams, and says that on a machine installed already it only joins; Take over again, Release and Apply now each say what they do.

- Apply lists the machines with changes, waiting for facts or removed, and folds the rest into one line ("10 unchanged") that opens on their names.

- Topology keeps a margin around the graph, so nodes no longer touch the frame, and draws a small network at life size; a server shows its domain without the port, as relays show their host.

- Two server groups may each have a device of one name, such as a `phone` in each: the manager names a device `<name>@<group>` in its pools, desktops, warnings and API, as relays do. A network kept by an earlier manager opens with every device's id kept, so no link changes.

### Fixed

- The manager sent every pool's relay and CDN hosts to every group's servers, so a server warned of a host that no relay serving its group has. A group's servers get only the hosts its own relays and servers have.

- The manager's QR codes sat in a corner of their tile. Each now fills a white tile of its own, and the Links dialog shows one subscription URL at a time, picked from the device's list, with its QR code and a copy button that says it copied.

## [0.22.1] - 2026-11-30

### Fixed

- The manager sent a server's relays in the `relays` parameter as well as the secret whatever its release, so a server of 0.21 or later taken over showed the parameter added, and read it in the secret's place. Only a server of 0.20, or one of a release not known yet, gets it now.

- The manager's Topology drew nothing until the first Publish. It draws the draft's machines until then, and says so.

- A manager's ticket for a machine with no credential of its own warned that the manager's would go into its script, but carried none: on an `s3://` bucket the takeover or install stopped with "the backup target … does not answer". It carries the manager's now.

## [0.22.0] - 2026-11-30

### Added

- `bootstrap.sh` keeps the machine's clock in sync: it leaves a running chrony, ntpsec or timesyncd alone, and installs systemd-timesyncd where none runs.

- `bootstrap.sh --volatile-logs` keeps the system journal in memory alone, so a machine powered off keeps none of it, SSH logins' addresses included. The docs also say to come in through a jump host, which keeps your address out of the login records.

- Servers and relays take a `network_mtu` parameter for a host whose uplink carries less than 1500: the Docker networks that cross it take that MTU, so devices' links no longer hang where the cloud drops "fragmentation needed". A change re-creates those networks and their containers.

- Hysteria2 on servers and relays can serve a self-signed certificate of its own, derived from a seed, which devices' links pin (`hysteria2_cert=own`): a key taken from another machine under the same wildcard no longer passes for it. Each server pins its group's too. Hiddify, which takes no pin there, loses that link.

### Changed

- Breaking: the manager is a local service with a web UI on `localhost:8470`, run from `bundles/manager` or the `ghcr.io/morzecrew/dotdash/images/manager` image, that keeps the network sealed under a passphrase and takes machines over by one-time tickets. Its CLI and `network.toml` are gone: set it up anew.

- A relay with Hysteria2 carries the key its devices' passwords derive from in its line, after the port, which servers of 0.21 refuse along with the change: update the servers first. A relay's line from before it still works, its devices logging in by their id.

- Breaking for a canary with the `hysteria2` profile: it logs in with a new secret, `dotdash_hysteria2_auth`, the password `canary-config` prints for it, no longer with `dotdash_id`, which servers and relays of 0.22 refuse there. Without it the canary fails its health check, so take the profile off for the update.

- A relay's Xray logs at the `log_level` parameter's level, `error` unless set, as a server's does; it was fixed at `warning`, which writes more to the relay's disk.

### Security

- Hysteria2 logs each device in with a password derived from its id under a key of its servers', or its relay's, never the VLESS id, so a login read off Hysteria2 opens nothing else. Every Hysteria2 link changes on update: refresh subscriptions. Servers sharing keys by hand copy `hysteria2_key` and `hysteria2_seed` too.

- The Xray image passes a REALITY target's TCP reset on to the client as the target sent it, through the server's gate too, so a connection handed to the site ends as the site ends it. Its Go programs also listen without Multipath TCP by default.

- REALITY on servers and relays takes a hello only within two minutes of the machine's clock (`reality_max_time_diff`, 0 for any): a recorded hello replayed later gets the site, as a stranger does. A device whose clock is off by more can't connect, so keep clocks in sync.

- The site's Caddy on servers and own-site relays listened with Multipath TCP, as Go 1.24+ programs do by default, on its published ports: on a kernel without the October 2026 fix, an IPv4 MPTCP listener can be taken over remotely. It listens with plain TCP now, as Xray already did.

- Relays no longer get devices' names: servers list each device to them by a pseudonym derived from `relay_seed`, so a seized relay holds no name. The servers' new `device-pseudonyms` task and the manager map them back. A relay's Xray restarts once, at its first list after the update, if a device is connected.

- Servers and own-site relays completed TLS under their wildcard for any name under its parent, so one scan with a made-up name found every machine there. Caddy now does so for the domain and `cdn_hosts` alone; Hysteria2 refuses names its certificate doesn't cover, though a wildcard covers the whole parent.

- A seized relay held every other relay's id, with which it could still get in after its line was deleted. A relay's list now holds only the relays that `via=` in `relay_flags` says go through it, which the manager sets from the roster. Add `<relay> via=<other>` for a chain run by hand before its servers update.

## [0.21.0] - 2026-11-29

### Changed

- A server's relays go in a new `relays` secret, as each line names a relay's address and keys. This release alone reads the parameter instead while it holds a line: `sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays` moves it. The manager sends both alike.

### Removed

- Bundles are published only as `ghcr.io/morzecrew/dotdash/<bundle>`, no longer as `dotdash-<bundle>`. A machine on an old name sees no release after 0.20 until `update.channel` moves: `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/server:stable` (`relay`, `client`, `canary` alike).

- dotdash no longer releases the `dotdash-acme-dns` bundle: it is `ghcr.io/morzecrew/dotdash-utils/acme-dns` now, the same bundle signed with that repository's key. Trust that key, set `update.channel` to it and `update --allow-older` once, as its page says.

- A server no longer reads the relay lines of 0.18, nor does `relay-config` serve a relay of 0.18: `client-config` refuses such a line, failing the change that brings it. Update the relay to 0.19 or later and put in the `relay/1` line its `relay-entry` prints; a fleet still at 0.18 does that under 0.20 first.

### Fixed

- `bootstrap.sh` stopped on a machine without morzer, before installing it, so a fresh server needed morzer installed by hand first. It installs morzer itself again.

- The manager built each relay's `relay/1` line from its facts' fields, so it dropped any field it didn't know, such as one a newer relay adds. A relay's facts now carry the line its `relay-entry` prints, word by word, and the manager hands the servers that line, checking its head against the facts' fields.

- Apps other than Happ, such as those on Apple's network stack, showed the subscription's flag as `ð±ð»`: they read a header's plain bytes as Latin-1. They now get the name base64-encoded after `base64:`, as they read it; Happ still gets plain UTF-8.

## [0.20.0] - 2026-11-28

### Added

- A relay's `device-addresses` profile puts in its facts how many addresses each device is connected from right now, an IPv6 /64 counted once, never an address. The manager names a device at three or more at once on one relay, or on two relays at once: a link that may have leaked.

### Changed

- The bundles are published as `ghcr.io/morzecrew/dotdash/<bundle>`: `server`, `relay`, `client`, `canary`. This release is the last under the old `dotdash-<bundle>` names, so move each machine with `sudo morzer config set update.channel=oci://ghcr.io/morzecrew/dotdash/<bundle>:stable`.

- A relay reaches each group's servers over XHTTP with REALITY by default (`server_link=xhttp-reality`) where the group's line has `xr=`: about 100 ms sooner to each new connection's first byte, for about twice the CPU on server and relay. `server_link=reality` keeps the old way.

- With `direct=false`, subscriptions are named after the exit too, as any site that shows a visitor's IP names it to the device anyway. They carried no name, so Happ showed the subscription's host.

### Fixed

- The subscription's name, the server's exit, goes in `Profile-Title` as plain UTF-8, at most 24 bytes. Its `base64:` form ran to 31 to 39 characters, past the 25 Happ takes, so newer Happ showed the subscription's host instead.

- A client's gateway check could pass a host whose FORWARD drops the LAN's traffic, and a health check could call a running `xray`, `vpn` or `warm` missing, now and then. A `grep -q` at a pipe's end, quitting early, killed the command before it and failed the pipe.

- Uploads over a CDN link got through only up to about 5.5 KiB a request, so a larger upload hung and reset the link: its 8 KiB requests carry some 11 KB of headers, past the 8192 bytes Xray takes by default. The server's and relay's CDN inbounds now take up to 32 KiB.

## [0.19.0] - 2026-11-28

### Added

- Every relay is a gateway: one relay carries devices of several server groups, each to its own group's servers and exit alone. A new `servers` secret takes one `server/1` line per group, and the relay fetches each group's devices itself with no restart. A group whose servers are down gets nothing, never another's exit.

- A relay's `relay-entry` prints its `relay/1` line, the one line every server's `relays` takes: `relay/1 <name> <nonce> <host> <site> <public key> <short id> <encryption>`, then its transports' fields. `nonce` is a new generated secret, from which, with the name, each server derives the relay's id.

- A relay's `servers` task prints each server group's state, `live`, `down`, `refused` or `starting`, with its servers, devices and the age of its list. The facts carry the same under `groups`, and the `metrics` profile adds `dotdash_group_live`, `dotdash_group_devices` and `dotdash_group_list_age_seconds`.

- A relay's `entry-check` tries each entry for each live group, as a checker the relay adds to each group with a random id, a line per entry per group (`reality@a`); a group that is not live has its entries left out.

- A relay's `server_link` (in place of `dotdash_link`) reaches each group's servers over XHTTP with REALITY on its line's `xr=`, and `tunnel_group` names the group whose servers a cover app's `tunnel_host` is reached through.

- The server reads a relay's `relay/1` line in `relays` and lets the relay in by an id derived from a new generated secret, `relay_seed`, and the relay's name and nonce. Nobody adds a relay to `vless_clients` again, and deleting its line revokes it. Copy `relay_seed` to every server of the group, as the keys.

- A server `name` parameter, the server group's: relays know the group by it, and the servers' own links are named by it in place of `server` (`s1 · reality`, `s1 2 · xhttp` with several servers). Unset, links read as before.

- `relay-config -- <relay>` prints the one `server/1` line that relay keeps for this server group: the servers, their port and keys, and the relay's id here. It needs `name` and the relay's `relay/1` line; for a relay of 0.18, named as its client in `vless_clients`, it prints what it did.

- A `relay_flags` parameter, one `<name> [standby] [off=<path>[,<path>]] [split]` line per relay: what the server or the manager decides about a relay, kept off its line, so a change restarts no Xray.

- `client-config -- --relay <relay> [<device>]` prints only that relay's subscription URL and, with `--full`, its links. The subscription still carries every relay the device gets.

- The server's facts carry its `name`.

- The manager runs server groups: a `[[group]]` in the roster holds its devices, each server names its `group`, and a relay serves every group unless `groups` narrows it. Each group has its own keys and `relay_seed`; the manager writes `relays` and `servers` from facts. A new device changes no relay's document.

- The manager's `status` gives each group a relay serves a line of its own in the topology, as the relay's facts say: live, down, refused or starting, its servers, its devices and the age of its list. One group down says nothing of the relay or its other groups.

- The server publishes each `relay/1` relay's device list, with subscriptions on or off, at an internal name only that relay's tunnel reaches. Xray hands those names to a new Caddy listener on port 8085, never published, and blocks every other user asking for one. The public site never serves a list.

- `client-config --check` warns of each relay line of 0.18 left in `relays`, which the next release won't read, and of a client in `vless_clients` named as a `relay/1` line's relay: likely that relay's client of 0.18, which nothing needs once the relay runs this release.

### Changed

- **Breaking for relays:** `servers` replaces a relay's `dotdash_*` values and `vless_clients`, `via` takes `relay/1` lines, and `name` is required. Update the servers first; a relay idles until its `servers` line is in. `morzer rollback` is refused: restore the pre-update backup (the relay's docs, Moving from 0.18).

- **Breaking for relay monitoring:** a relay's health check says only that Xray runs and its gateway's agent reached it in the last two minutes, so an idle relay, or one whose groups are all down, is healthy. Watch `dotdash_group_live` for whether a group answers.

- **Breaking for anything that reads a relay's facts:** `clients` and `via` are gone, `name`, `nonce` and `groups` are new, and device traffic is counted per `<device>@<group>`. From an authority, a relay takes only `servers`, `via`, `ipv6`, `server_link`, `via_link`, `via_fingerprint` and `tunnel_group`.

- **Breaking for the manager:** its roster lists devices under a `[[group]]`, and the state's keys become the first group's. It drives servers and relays of this release alone: update the servers with the manager of before, then this manager and the relays together. `rotate` rotates every group at once.

- The manager keeps a burnt relay, or a spare held back, in its groups' `relays` with every path off in `relay_flags`: left out, a relay lost its id there, so its canaries never got through again and relays going `via` it lost their way. Devices still get none of its links.

- A subscription through a relay goes to the device's own group by its token's first 12 hex characters, so URLs keep their form and the relay never holds a whole token. Caddy no longer restarts when servers change. A token no group lists, or a group that is down, gets the relay's site.

- **Breaking for anything that reads link names:** with `name` set, the servers' own links are named by it, not `server`.

- An edit to `relays` restarts the server's Xray, which now lets the `relay/1` lines' relays in. Lines of 0.18 still work, their relays coming in by their clients in `vless_clients`. `standby`, `off=`, `split` and `name=` on a `relay/1` line are warned of and ignored: they go in `relay_flags`.

- Two `relay/1` lines with one name, ignoring case, or one whose client name, `relay-<name>`, a device in `vless_clients` has, fail the change that brings them, as Xray refuses them too. A relay's old line in `vless_clients` named exactly `relay-<name>` has to be renamed or dropped before its `relay/1` line goes in.

### Fixed

- `client-config` prints no subscription URL through a relay whose every path is off in `relay_flags`, a burnt relay or a spare the manager holds back, as it already printed no link through it: the URL gave devices the address of a relay they were not to use.

- `relay-config`, for a relay of 0.18, prints that release's `init` (`dotdash-relay:0.18.0`): `stable` is now a gateway relay, which refuses the `dotdash_*` values it sets.

- A cover app's own headers reach visitors, on the server and on own-site relays: Caddy sets `Referrer-Policy`, HSTS and `X-Content-Type-Options` only where the app sends none, and removes only its own `Server` and `Via`. Every site had answered with the same headers whatever the app, which no stock install does.

- The manager refuses two ids, of devices or canaries, that differ only in bytes 6 and 7, as Xray ignores those bytes and took both for one device, and a relay drops both. `adopt` refuses such a pair, `sync` sends none out, and the ids `sync` and `renew` make never collide that way.

## [0.18.0] - 2026-11-26

### Added

- A canary checks each CDN in front of the relay it watches, through the CDN as a device's CDN link goes, and gives each under `cdn` in its facts. The manager hands it the names and CDN path; by hand, set `dotdash_cdn_hosts`, `dotdash_origin_host` and the `dotdash_cdn_xhttp_path` secret.

- The manager's `status` prints a line per machine: its release, whether it applied, refused (naming what) or still waits for its newest document, its health, its facts' age and its canaries' verdicts, then the topology. `status --wait` waits until every machine applied or refused it.

- The manager's `link <device>` prints a device's subscription URLs as the servers serve them, its server's and through each own-site relay its pools give it, as QR codes too with `--qr`. `renew <device>` gives a device whose link leaked a new id, and prints its new URLs: no ssh to a server for either.

- The relay's `entry-check` task tries each of its entries end to end as a device would, REALITY, XHTTP through its site, mKCP and Hysteria2, and says why one fails. The `http-origin` door keeps each request's address and status in memory, so the check can tell a firewall from docker-proxy hiding the CDN's addresses.

- A machine's roster entry can name its own `credentials`, which `join` hands it in place of the network's, so a relay's credential reaches only its own prefixes on the target. The manager's docs list what each credential needs.

- The server's `relay-config` ends with the count and digest of the devices it hands a relay, and the relay's `relay-entry` and facts give the same of its own copy, so a stale copy that rejects new devices or still lets in deleted ones shows. The manager's `status` says when a relay's list isn't the one it sent.

- The manager's `sync` and `report` warn when a server's or relay's site certificate has under 14 days left, from the `cert_days` in its facts. An expired certificate breaks XHTTP, Hysteria2 and the CDN links while REALITY works, which canaries read as a block.

- The manager's `sync` says when servers differ in `https_port` or in the ports, mKCP header and opener, or presence of XHTTP with REALITY, mKCP and Hysteria2. Each server's subscriptions name the others with its own, so a difference gives devices dead links.

- The release and dev keys' public halves, in the README and the docs' Releases section: `morzer init --signing-key` checks even the first release against them, with no access to the repository's variables.

- An own-site relay's facts carry `cert_days`, the whole days left on the certificate its site serves, so an authority can warn before it runs out: when it does, XHTTP, Hysteria2 and the CDN links through the relay stop while REALITY goes on. It is left out while Caddy has no certificate.

- A server's facts carry `cert_days`, the whole days left on the certificate Caddy serves for its domain, so the authority can warn before a failed renewal breaks XHTTP, Hysteria2 and the CDN paths while REALITY keeps working. Left out while there is no certificate yet.

- A `relays` line's `off=` takes `cdn:<name>` for a CDN in front of that relay which gets nothing through: devices lose that CDN's links and outbounds and keep the relay's others, and a cdn-only relay left with no CDN drops out. Until now a `cdn:` token voided the whole `off=` field.

### Changed

- A CDN in front of a relay that gets nothing through for its canaries goes on the relay's line as `off=cdn:<name>`, so devices lose that CDN's links and keep the relay's others. It was only reported. Update the servers first: a server released before `off=cdn:` ignores that relay's whole `off=`.

- The manager judges a CDN-only relay by its canaries' CDN checks and leaves it out of devices' links once none of its CDNs gets through, where it left it unwatched. Any relay whose CDN gets through is no longer burnt; a CDN failing alone is only reported.

- The canary's `freeze_url`, `freeze_up_url` and `download_url` take `http://` as well as `https://`, and an `https://` one's certificate is now checked. A 64 KB freeze download not done in 40 seconds counts as stopped partway.

- A `relays` line with a field the server doesn't know, such as a mistyped `cdn_path=`, gets a warning naming the field and the line, where the relay used to lose that transport unsaid.

- A relay's cover app sees each visitor's own address in `X-Forwarded-For`, where every visitor showed Xray's, so its per-address limits and lockouts no longer hit everyone at once. REALITY hands Caddy each connection behind a PROXY header that only Xray's network may send; the Hysteria2 masquerade still shows Xray's.

- The cover app behind a server sees each visitor's own address in `X-Forwarded-For`, not Xray's, so its per-address limits and lockouts hold per visitor. The gate and Xray hand the address on in PROXY headers, which Caddy takes from Xray alone. HTTP/3 visitors still show as Xray.

- `cdn-check` also checks a relay's `origin=` names, and for every CDN name whether its links' path reaches Xray behind it, ends at the site's 404 (a stale path, or a door that refused the CDN), or gets a 5xx or nothing (the CDN doesn't reach its origin). It exits 1 on any of those too.

- A `relays` or `cdn_extra` line, or a field of one, that the server would leave out now fails the change that brings it, by its line number and field, and morzer rolls it back: a new `lists` health check, which `doctor` runs too. A field it doesn't know, a taken name or a pool member naming nothing still only warns.

- The server's `cdn_hosts` links go by a path of their own (a new `cdn_xhttp_path` secret), disguised as a relay's CDN links are, so a CDN's logs show neither the direct XHTTP path nor its padding. Devices take them at their next subscription refresh; links imported by hand still work, as the plain path stays.

- The server's OpenVPN upstream runs OpenVPN 2.6.23, as the client's kill switch does.

### Fixed

- The canary's freeze checks and `measure`'s downloads go through the transport they check. They went out over the canary's own network, so where that network froze the test site directly, every path read `blocked_by: freeze` and the manager took healthy relays out of devices' links.

- A canary under the hysteria2 profile restarts Hysteria2 when `dotdash_id` changes, so a rotated id no longer leaves it logging in with the old one.

- The canary refuses at render a `dotdash_server`, `dotdash_address` or `dotdash_public_key` holding a quote, a backslash, a brace or whitespace, so a value set by the manager can't reach into the canary's Xray config.

- When the manager can't read a machine's facts, its last good facts stand in for up to a day, and `sync` prints the read's error. A passing outage of the target, or a wrong `identity` file, no longer takes every relay off every device in one sync.

- A canary reading stamped more than ten minutes ahead of the manager's clock no longer counts. One canary whose clock ran ahead could burn a relay alone, and its reading outweighed every honest one until real time caught up.

- The manager refuses to run with no state file beside a roster that names a joined machine, unless given `--new-state`. A sync on a checkout the state wasn't copied to made new keys for every server, cutting every device off. `adopt` still makes the state, as it takes the server's keys.

- The manager's `status` shows machines joined with `joined` as joined, and writes `roster.yaml` under the state's lock, as `sync` does. It listed them as not joined, and could rewrite `roster.yaml` under a timer's sync.

- A server whose document failed to publish is told again at the next sync to turn `hello_split` off. The manager forgot it had split a server before publishing, so one failed publish left that server's devices splitting their REALITY hello for good.

- The manager unsets a relay's `via` only where an earlier document set it. Every relay whose release takes `via` was sent the unset, which a relay whose manifest doesn't let a document manage `via` refuses along with the whole document, so it took no change after `join`.

- Each call the manager makes to morzer fails after two minutes without an answer, saying so, and the run goes on as for any failed read or publish. A target that hung held the state's lock, and every timer's sync behind it, for good.

- The manager's `adopt` names the devices a server lists as `desktop` that the roster's `desktops` lacks. It dropped the kind silently, so after the first sync former desktops got CDN links, some paid by the gigabyte.

- The manager refuses two machines on one installation id, in the roster or from `joined` run on the wrong machine. Each then got the other's document on every sync.

- A relay with REALITY as its only path, whose name is blocked by SNI, is no longer burnt while its canaries get through with the hello split: it gets `off=reality` and `split`, so devices' Xray configs keep reaching it, split.

- A relay that turns CDN-only no longer shows as `gone` in the manager's `report` for as long as the log keeps it, nor as burnt for good if it was burnt then. `report` calls a machine gone only once it leaves the roster.

- Under `direct = false`, a client machine fetches its subscription through the first own-site relay its device's `pools` give it, as the servers choose. The manager took the first own-site relay of all, which could be one the device's pools keep from it.

- A `servers` that names no server, such as ` , `, stopped `client-config` and the subscriptions with no message. It now means this server alone, as an empty `servers` does, with a warning.

- Subscriptions fit about 1000 devices, up from about 10 to 30, on a new 512 MiB in-memory volume that takes only what the files fill. The 4 MiB `dotdash_subscription` before it is left behind, empty, for `sudo docker volume rm dotdash_subscription` after the update.

- A device's subscription URL no longer answers 404 while the service writes the files again after a change: the files of deleted devices or a rotated key go first, and each live one is replaced in place. A full volume now leaves the last files served, where every URL used to go.

- The docs' recipe for several servers copies `kcp_seed` and `subscription_key` too, and says they need the same profiles and transport parameters. Servers set up by the old one gave dead mKCP links to each other, and a 404 to a subscription a relay fetched from the other.

- A relay run by the manager takes `via`, `via_link` and `via_fingerprint` from it. The relay never declared them managed, so morzer refused the whole document that set or unset them, and such a relay took no change from the manager after `join`.

- A relay's `http-origin` profile without `own-site` is refused with a message that says to add `own-site`, in place of a Compose error about a service with no image.

- A relay's Hysteria2 hands a visitor without a login to its site with the Host the visitor sent, as over TCP. It sent `caddy:443`, so a cover app's redirects and cookies over HTTP/3 named another host than over TCP.

- A subscription token the servers don't have gets the relay's own site, as any other path does, where it got the server's 404 page through the tunnel. One request could tell an own-site relay apart, and might name its server.

- A relay's site names no server anywhere: port 80's redirect and the `http-origin` door dropped `Server: Caddy`, as port 443 already did, and every port drops the `Via: 1.1 Caddy` Caddy adds to what it passes back from a cover app, a server or Xray.

- A server takes `hello_split` from the manager's desired state. The server didn't list it as managed, so once the manager's canaries found a server's name blocked by SNI, morzer refused that server's whole document, keys and devices included, until the split was off again.

- `hysteria2_port=53` beside the DNS tunnel is refused when the change is made, as `kcp_port=53` is, rather than failing when the gate publishes both on UDP 53.

- Under the `hysteria2` profile, a visitor over HTTP/3 reaches the cover site with the domain as its Host, as over TCP. Hysteria2's masquerade sent `caddy:443` in its place, so an app's redirects and cookies over HTTP/3 named `caddy`.

- The server's redirect to HTTPS on port 80 no longer sends `Server: Caddy`, which the site's own answers on 443 already left out. It is otherwise the redirect Caddy makes itself.

- With `cover` naming an app, the site's answers no longer carry `Via: 1.1 Caddy`, which Caddy adds to whatever it proxies and which named it as `Server` would.

- A client under `tun` with no link that answers, as on a fresh install or with kept links whose server is gone, now gets its subscription: while no link answers, the fetch goes directly from Xray, outside TUN. Before, it entered TUN, found no link and was refused for good. No other process can take that way out.

- A client that starts on its kept links, because the subscription can't be fetched, fetches again every 30 seconds until it gets through, not a whole `subscription_interval` later. Kept links whose server is gone give way to the new ones within a minute.

- The client's kill switch keeps its rules while dotdash-client is updated, restarted or stopped, so the machine never gets out around dotdash then; leaving `tun` still takes them out, even after a stop. `doctor` now checks IPv6's rules too. The client's tun page shows a unit that closes the gap at boot.

- Under `tun`, DNS to any resolver not on the machine, such as the router DHCP named, gets fake addresses like the rest, whoever asks: any user, systemd-resolved, a container. It goes nowhere while Xray is down. The kill switch redirects it with nftables.

- A client's `DOMAIN-REGEX` rule keeps its commas, as in `^a{2,3}`. It was cut at the first one, which Xray refused, so the change rolled back.

- Each machine `join` sets up backs up under `backups/<name>/` on the target. At the shared root, one machine's retention deleted the others' backups, and two backing up in the same second overwrote each other's. Run `join` again for a machine joined before: it moves to its prefix, and its backups at the root stay.

- `dotdash-manager status --wait` no longer holds the manager's lock while it waits. A timer's sync goes ahead meanwhile and status reads what it left; before, the sync waited behind it for up to 20 minutes.

- The manager's `adopt` names each of the server's `subscription`, `cdn_hosts`, `pools` and `direct` that the first sync would change, and says to join the relays before the server. Left out of the roster, `subscription` stopped every device's subscription URL unannounced.

### Security

- The manager refuses facts no bundle prints: whitespace, quotes, backslashes, braces or control characters in a value, or a field missing or of the wrong type. A tampered relay can no longer add lines to the servers' `relays`, crash every sync or write to the terminal, nor take another relay's address out of the pools.

- A device taken out of the manager's roster loses its id at the next sync, so added back it gets new links and a new subscription URL, and its leaked ones let no one in. Before, it got the same id and token back. Relays' and canaries' own ids and client machines' passwords are dropped the same way.

- After `rotate finish`, the manager's next sync removes the retired REALITY key and its short id from every server's secret store, so later backups no longer hold them. Before, the old key was only turned off.

- `bootstrap.sh` runs morzer's installer from a pinned commit, checked by sha256, where it piped whatever a movable tag served into `sh`. It also trusts Docker's apt key only when the file holds that one key, by its fingerprint.

- A server takes a `relays` line only when its host, site, public key, short id, VLESS encryption and XHTTP path each have their shape, and gives no mKCP link through a `kcp=` field that isn't whole. A bad line is left out and named by its line number, so a tampered one can't rewrite or break every device's config.

- `servers` and `cdn_hosts` entries that aren't host names are left out with a warning, and an `xdns_domain` that isn't one stops `client-config`, instead of reaching every device's links and Xray config.

- With `direct=false`, subscriptions carry no title (`Profile-Title`), which names the exit in Happ and Hiddify: with a `direct` line in `upstreams` it was the server's own address, shown to every device that `direct=false` keeps it from.

- A relay refuses a quote, backslash, brace or whitespace in `site`, `dotdash_servers`, `dotdash_address`, `dotdash_public_key` and each `via` line, set by hand or by an authority. Such a value could add keys to its Xray config or lines to its Caddyfile; the apply now fails and the relay stays as it was.

- **acme-dns takes no new registrations by default**, as anyone reaching its port 443 could register. To register a parent, `sudo morzer config set registration=true`, run `register`, then set it back to `false`; `register` says so. Existing registrations keep working.

- Under the server's `openflux` profile, the exits' connections go through Xray, so the rules devices get apply to them: BitTorrent and trackers, mail on port 25, private addresses and the server's networks are blocked, and `resolve` and `ipv6` hold. They went to the gate, past all of it.

- `resolve=upstream` beside a `direct` upstreams line is refused: the apply rolls back and `doctor` names it. The gate resolved devices' names on the server, so a device reached its containers by name, `xray` and `gate` among them, past Xray's rules. Use `resolve=gateway`.

## [0.17.0] - 2026-11-25

### Added

- `cdn_extra` on the server: the XHTTP settings a CDN or its gateway asks for, by name, pasted as the CDN gives them. Links and outbounds through that name carry them in place of dotdash's own, so a CDN that wants its own settings needs no change to dotdash. Settings Xray refuses are left out with a warning. The manager's roster takes `cdn_extra` too.

- A device's kind, `desktop` or `mobile`, after its name in `vless_clients`. A desktop gets no CDN link: none through the server's `cdn_hosts`, none through a relay's `cdn=` or `origin=`, and nothing through a relay that offers CDN links alone. CDNs serve restricted mobile networks, some paid by the gigabyte, where a desktop moves the most. A changed kind reaches the device at its next subscription fetch. The manager's roster takes `desktops`, a list of its devices. Servers and relays take such lines from this release on: update the relays before giving a device a kind, and take the kinds off before rolling back to an earlier release, whose image refuses them.

- An `openflux` profile on the client: when every dotdash link fails its probe, Xray's balancer hands the traffic to an OpenFlux client, which reaches this device's OpenFlux exit on a dotdash server (the server's `openflux` profile) over a room or call on a service the network still lets through. The link goes in a new `openflux_link` secret, as the server's `openflux-link` task prints it. The traffic goes back to the links once one answers its probe again. It serves the proxy port, not `tun`.

- An `openflux` profile on the server, the way in left when nothing else gets through: an [OpenFlux](https://github.com/p1neappleXpress/OpenFlux) exit for each device listed in `openflux_channels`, which that device's OpenFlux app meets on a room or call of a service a restricted network still lets through. Each exit opens the device's connections through the gate, so they leave through the upstreams; UDP goes the same way, or nowhere with `upstream_udp` off. Only the carrier's own connections leave directly. A line names its carriers by short kinds: `co` makes its own rooms, and `tm` its own call with the new `call_provider` and `call_token`, or takes a call link of yours. Each device's key, rooms, call and link are kept on a volume, and a device deleted from `vless_clients` loses them. The `openflux-link` task prints the link for the app. OpenFlux 0.17.1, from platform-images' `openflux` image. In the lab `tm` carried 8 Mbit/s with no stall but 2.3 Mbit/s even idle, `co` 1-2 Mbit/s; the exit's OpenFlux version must match the apps'.

- A `device-traffic` profile on servers and relays: Xray counts the bytes each device moves, and the facts carry the counts by device name to the authority. The manager adds them up by day and names a device whose day reached five times its median and at least 2 GB, as a link passed around shows: `sync` for yesterday and today, `report` for the last 30 days. Only counts, never an address, and not in the metrics files. Xray counts a device by its name, so a `vless_clients` line with no name isn't counted; the manager names every device. A relay counts its own devices, which the server sees as the relay alone. The facts task, with the other tasks of its service, runs in Xray's namespace under the profile.

- `happ_routing` on the server: a routing profile in Happ's own JSON, which every subscription then carries in Happ's `routing` header (relays' too). Happ adds it and turns it on, so the sites it lists as direct go around the tunnel on every Happ device. Other apps ignore it.

- The canary ends its `facts` with a burst through REALITY: six connections at once, then one more (`burst_check`, on by default). A network that freezes a device opening several connections to one address within a fraction of a second freezes REALITY with Vision on every page while a check of one connection passes; the canary now reports REALITY down there, with `burst: true` and `blocked_by: burst`, and the manager takes REALITY off that relay's links as for any blocked path.

### Changed

- A relay's `http_origin_host` takes several names, comma-separated, for a rented CDN that gives more than one, such as a spare for when one is blocked. Devices get a 4 KiB `relay · cdn` link and outbound through each, numbered with the relay's other CDN links: `relay · cdn 1`, `relay · cdn 2`. A name may carry a path of the CDN's own, `<name>/<path>`, which its links take in place of the CDN path. The server and the manager read the list from the relay's line as they read one name.

- Servers' and relays' facts run again before every fleet publish, hourly (morzer's `published.refresh`), so the `device-traffic` counts reach the manager within the hour. Without the profile their output stays the same and so do the facts; each run is one task operation in the journal and the attestations (`retention.attestations`).

### Fixed

- A relay's `relay-entry` prints the `http-origin` door's port and the `xhttpSettings` for the CDN's form again. 0.16.0 never handed the task the port, so it printed neither, and the line carried no `cdnpath=` until `http_origin_host` was set.

## [0.16.0] - 2026-11-24

### Added

- A relay's `http-origin` profile: a door in plain HTTP on `http_origin_port` for a CDN that ends TLS at its own edge and fetches the origin unencrypted, as some rented for restricted networks do. It answers only the gateway addresses in `http_origin_from`, and only on the CDNs' path, which it passes to Xray's XHTTP inbound. `http_origin_host` reaches the server's line as `origin=`, and devices get a `relay · cdn` link through it uploading 4 KiB at a time. `relay-entry` prints the port and the `xhttpSettings` to give the CDN. The manager carries `origin=` too.

- `client-config --local-auth` prints the Xray config with a password on its local SOCKS, the same on every run, and no local HTTP proxy, for v2rayNG's "Local proxy username and password". Other apps on the phone then find no open proxy to try. devices.md says how to do the same in v2rayNG with links or a subscription.

- `tunnel_host` on a relay: one host a cover app may call at `http://caddy:8090`. Caddy sends the calls on as HTTPS inside the link to the servers, or to the relays in `via`, so the relay shows one TLS client, Xray's, where an app calling the host itself showed its own beside it.

- A subscription asks the apps that read `Profile-Update-Interval` (Happ, Hiddify) to fetch it again every 6 hours, so new relays, rotated keys and revoked devices reach them without a manual refresh. A relay's subscription carries it too.

### Changed

- **A relay's cover app goes on `dotdash-relay_edge`**, a network of its own with Caddy, as `dotdash_edge` is on a server. On `dotdash-relay_default` it shared Xray's network, where it could reach the subscriptions proxy into the tunnel and the XHTTP inbounds. An app already on `dotdash-relay_default` keeps working, and `doctor` names it until it moves.

- The server drops announces to public BitTorrent trackers, by the trackers' names, and mail on port 25, beside the BitTorrent handshakes it already dropped. Upstream providers forbid both, and an announce puts the line's address in public swarms. Encrypted peer connections still look like any other traffic.

### Fixed

- The manager's `join` gives a machine installed before it joined the recovery recipient too, as `init` gives a fresh one, so its backups can be decrypted once the machine is gone. It already got the backup target.

## [0.15.0] - 2026-11-23

### Changed

- client-config's Xray config answers devices' DNS with fake DNS, as dotdash-client's TUN does: a name gets a stand-in address at once and the server looks it up, so a first visit to a name no longer waits for a lookup through the tunnel (53 ms less in the lab). `dns_resolver` is now the server's alone.

## [0.14.0] - 2026-11-23

### Added

- A relay can go through other relays instead of the servers: `via` takes their lines as `relay-entry` prints them, reached by REALITY or, with `via_link=xhttp`, XHTTP through their own sites. The servers never see its address, for a relay on an address worth keeping. The manager's roster takes both.

- `standby` at the end of a relay's line in `relays` keeps that relay idle while others get through: devices get its links last, and their Xray configs, dotdash-client's included, don't check them and use them only once every other link fails. The manager's roster takes `standby` on a relay.

- A `direct` line in `upstreams` makes the server's own address a way out, for a server already on a residential line: alone, or beside proxies as their backup or fallback. `doctor` asks it from the server itself.

- `dotdash-manager adopt` takes a running server's keys and its devices' ids, so a network set up by hand moves under the manager without devices getting new links or subscription URLs.

- `dotdash-manager join` prints a script to pipe over ssh, and `joined` keeps the id and key it prints back. Nothing goes into the roster by hand, and a machine installed already is only pointed at the manager.

- dotdash-client's `proxy_rules` send destinations through dotdash even when a direct rule matches them too, such as one site out of a geosite list that otherwise goes around it. Block rules still come first.

- dotdash-client's `geoip` and `geosite` take other geodata, as `<url> <sha256>`, for rules naming lists Xray's own lacks. The client fetches the file through dotdash once it runs, keeps it, and restarts on it.

- A relay's `xhttp` `via` leg takes `via_fingerprint`, the TLS client hello it shows the relay it goes through. `none` drops the browser mimicry for Xray's own TLS stack, which looks like a server fetching from another rather than a phone; the default, `chrome`, is unchanged. The manager's roster takes it.

## [0.13.0] - 2026-11-21

### Added

- dotdash-client's `cdn=skip` leaves links through a CDN out: the client never picks one, nor probes it. Telling a relay's CDN links apart needs a dotdash server of 0.13.0 or later.

### Changed

- In devices' Xray configs, a relay's CDN outbounds are named `dotdash-cdn-relay-<n>-<m>` (was `dotdash-relay-<n>-cdn-<m>`) and come after every other outbound, so traffic the balancer can't place goes to a CDN only when there is no other link.

## [0.12.0] - 2026-11-21

### Added

- A relay's CDN links take a path of their own (the relay's new `cdn_xhttp_path`, `cdnpath=` on its line in `relays`), so a CDN in front never learns the path devices reach the relay by directly, and look less like a tunnel to it: session, sequence and padding in cookies, no event-stream type.

## [0.11.3] - 2026-11-21

### Fixed

- CDN links upload at most 8 KiB per request instead of 32 KiB. Base64-encoded into headers, 32 KiB came to about 44 KB, past the 20 KB or so of headers CDN edges take, so any larger upload got a 431 and broke its connection.

## [0.11.2] - 2026-11-21

### Fixed

- `cdn-check` no longer reports a CDN as serving subscriptions when an app behind the site (`cover`) answers every path: it now knows its decoy by the decoy's contents, and calls a 2xx without them refused.

- A relay's XHTTP path drops the client address a CDN in front passes on in `X-Real-IP` or `CF-Connecting-IP`, as the server's does, so it no longer reaches the relay's Xray.

## [0.11.1] - 2026-11-21

### Changed

- A relay with a site of its own serves devices' subscriptions under its own domain alone. A CDN in front that strips the headers saying it passed a request on is refused too, once it sends another name as `Host`, such as its own; `cdn-check` tells.

## [0.11.0] - 2026-11-21

### Added

- A relay's `name` parameter: a label that devices' links through it carry in place of `relay <n>`, such as `edge-1 · reality`. `relay-entry` ends the relay's line with `name=`, and a name an earlier relay took goes by the number.

### Changed

- Links are named `<route> · <transport>`, such as `server · reality`, `relay 2 · hy2` or `relay · cdn`, without the device's name, which an app showed on every link. Apps pick up the names at the next subscription refresh; hand-imported links keep the old ones, and outbound tags are unchanged.

### Fixed

- The server's `relay-config` prints the relay's `dotdash_xhttp_path` before the `dotdash_link=xhttp-reality` that needs it. In the old order the relay switched to XHTTP with no path, failed its health check and stayed cut off until morzer gave up.

## [0.10.0] - 2026-11-20

### Added

- A relay with a site of its own serves Hysteria2 too, under that site's certificate (`installation.profile=own-site,hysteria2`, UDP `hysteria2_port`, 443). Its `relay-entry` line ends with `hy2=<port>`, and devices get a `<device> | hy2 | relay` link and outbound through it.

- A device's subscription names itself after the server's exit, its country's flag and IPv4 address (`Profile-Title`), so the apps that show a name (Happ, Hiddify) show where traffic leaves instead of the server's domain. The server asks every ten minutes, through the upstreams (`exit_ipv4_url`, `exit_info_url`).

- `dotdash-manager` gives a canary watching a relay with Hysteria2 the relay's port (`dotdash_hysteria2_port`), so the canary's `hysteria2` profile checks it, and a relay whose Hysteria2 its canaries can't get through loses that link (`off=hysteria2`).

### Changed

- Links are named `<device> | <transport>`, with ` | relay`, ` | cdn` or ` | relay, cdn` through a relay or a CDN, numbered where there are several (`relay 1, cdn 2`), and ` | server <n>` with several servers, in place of the host names they used to carry: an app shows no relay, CDN or server name.

- The server's gate probes each upstreams line every 10 s instead of 30. When a line goes silent, new connections move to another after about 8 s on average and 12 at most, instead of 18 and 31.

- `dotdash-manager sync` and `rotate swap` read the machines' facts eight at a time instead of one after another, so a fleet of many machines syncs in a fraction of the time.

### Fixed

- Under the `metrics` profile, a change of a secret after `morzer restart xray` restarts Xray again instead of failing: the exporters reach Xray's and the gate's metrics on an internal network of their own rather than sharing their network namespaces, which a recreate left them stranded in. The same holds on the relay.

- A device's subscription through an own-site relay serves its links again. The relay's Caddy passed the request on with a `Via` header, which the server takes for a CDN's, so the server answered with its site, and apps reported a config they could not parse.

- The relay's `cover-site` health check checks its own site under the `own-site` profile: that Caddy is healthy and the app `cover` names answers. It used to report the profile off and pass, so `config set cover=` was never undone when the site could not reach the app.

- `dotdash-manager` runs one at a time on its state, and a second run waits. Two overlapping runs, such as a timer's `sync` during a `rotate`, could lose each other's changes. The state is synced to disk before it replaces the old one, and `sync --dry-run` no longer writes it.

- `dotdash-manager sync` judges a relay only by canary readings within 90 minutes of the newest. A canary that went quiet used to hold a relay up with an old success while another canary found it blocked.

- `bootstrap.sh` installs morzer 0.18.0, which dotdash 0.9.0 needs, instead of 0.17.0. On Ubuntu 22.04 and Debian 11, which ship no minisign, it installs minisign's own release, checked against a pinned sum, where it used to stop at "Unable to locate package minisign".

## [0.9.1] - 2026-11-20

### Fixed

- `dotdash-client` carries traffic again as soon as the server is back from an outage. When every link failed its last check, traffic now takes the subscription's first link instead of being refused for up to two minutes until the next check. With no links yet, it is still refused.

## [0.9.0] - 2026-11-19

### Added

- An `upstreams` proxy line tagged `warm=<n>` keeps `n` connections to its proxy open and logged in (the `warm` profile), so a new connection skips the proxy's handshake. From a server 34 ms from its proxy, a fetch's first byte came after 51 ms instead of 203 ms.

- An app on Apple's network stack, by its User-Agent, gets the subscription's links with Safari's TLS hello (`fp=safari`), as its platform sends; every other app keeps Chrome's.

- When REALITY fails, a canary's `facts` say what stops it from its own network (`blocked_by`: `ip`, `sni`, `tls` or `freeze`), and `dotdash-manager` names it in its verdicts. With `ipv6_url` set, `facts` also say per transport whether the server carries IPv6 (`ipv6`).

- A canary's `facts` say per transport whether the server carries devices' UDP (`udp`), by asking a DNS server (`udp_target`) over UDP through each. The leaks page says what WebRTC shows in each mode, and how to stop a browser on a proxy port leaking the device's address.

- A canary also tries REALITY with its ClientHello split into TLS records (`reality_split` in its `facts`). When only that gets through, `dotdash-manager` sets the server's `hello_split`, or puts `split` on a relay's line, so devices' Xray configs split their REALITY hello past a block on the name by SNI.

- `dotdash-manager rotate start`, `swap` and `finish` rotate the servers' REALITY key with no device cut off. The canaries watching servers prove the next key before devices and relays move to it. A canary's `facts` now name the key it checks under.

- The server can accept a second REALITY key beside `reality_key` (`reality_second_key`, with the `reality_key_second` and `reality_short_id_second` secrets), so the key can be rotated with no device cut off. The docs walk through the three steps.

- The server's and the relay's `metrics` profile writes Xray's traffic per inbound and outbound, its upstreams' or servers' verdicts and its heap into the node exporter's textfile directory beside morzer's own metrics, never per device.

- `dotdash-manager report` shows how long each path of each server and relay lasted before it was first blocked, and the median per path. A server or relay in the roster can carry your own `provider` and `address_since`, and the report adds up lifetimes per provider, kept for machines taken out of the roster.

- A relay can reach the servers over XHTTP with REALITY (`dotdash_link=xhttp-reality`), connections reused across devices: about 100 ms sooner to a page's first byte, for about twice the CPU. `relay-config` prints the settings and the `dotdash_xhttp_path` secret when the server runs `xhttp-reality`.

- The canary's `hysteria2` profile checks a server's Hysteria2 beside REALITY, on `dotdash_hysteria2_port` (443), logging in as the canary's own id, in `measure` and `facts` too. A server under `hysteria2` tells `canary-config` and `dotdash-manager` its port, and the manager sets it on the canaries watching that server.

- The server's `hysteria2` profile: Hysteria2 on UDP 443 (`hysteria2_port`), under the site's own certificate, each device's UUID its login. Devices get a `[hy2]` link and an outbound. It runs BBR, or Brutal at `hysteria2_up` Mbit/s for devices that ask.

- A canary's `facts` time each path that gets through (`latency_ms`) and its own network without dotdash (`direct_ms`). `dotdash-manager report` ends with each server's and relay's median per path beside its canaries' network, and what each relay adds over the servers.

- `dotdash-client`'s `dns_server` (`1.1.1.1`): under `tun`, the DNS server asked directly for dotdash's server names, the direct rules and `.lan`, `.local` and `.home.arpa` names. Your router's address answers the LAN's own names.

- An `upstreams` line can put its tags first, `name=isp-a group=ipv6 | socks5://…`, so each name stays at the start of its line however long the URL runs. Lines with the tags after the URL still work, and a line without tags is still just its URL.

- Each device's subscription URL also serves its Xray config, the one `client-config --full` prints, to a request with `Accept: application/json` alone, and at the URL with `.json`: for a client that runs Xray itself. Own-site relays pass it on; a request a CDN passed on gets the site's 404.

- `dotdash-manager report`: how long each server and relay lasted before it first burnt, how often and how long it was burnt, which paths went off and how often a spare stood in, with the relays' median lifetime; relays taken out of the roster stay in it.

- Spare relays: a relay with `spare = true` in `dotdash-manager`'s roster runs and is watched but devices don't get it, until a relay burns; then it stands in for that relay, in its pools, at the next sync, and waits again once the relay is back.

- A canary's `facts` also catch a freeze counted on what the device sends: each transport uploads 64 KB to `freeze_up_url`, and one whose upload gets no answer for 8 seconds twice counts as not getting through, named under `stalled_up`. `freeze_up_url=none` turns it off.

- `dotdash-manager` tells a burnt relay that's blocked from one that's down, by the relay's own hourly fleet row: running means blocked on the way, so replace its address; a row gone quiet or services down means fix the machine first.

- A canary's `facts` catch a connection frozen after its first 16-20 KB: each transport also downloads `freeze_url` (64 KB), and one whose download stops partway twice counts as not getting through, with the bytes it got under `stalled`. `freeze_url=none` turns it off.

- `dotdash-manager` drops just a relay's blocked path when its canaries find one transport cut while another gets through: the relay's line gets `off=reality`, `off=xhttp` or `off=mkcp`, and devices get its other links. A path blocked on every relay is kept and reported.

- A server or relay can share a machine with your own web server on 80 and 443, which passes dotdash's names through untouched. `listen`, `https_port` and `http_port` choose where dotdash publishes, such as spare ports on `127.0.0.1`; the server's `entry_port` keeps links on 443.

### Changed

- The server's gate, the relay and the `warm` container probe each connection's path MTU and hold at most 128 KiB unsent per connection. A path that silently drops large packets no longer stalls every TCP link (Vision's first byte 332 ms instead of never), and a click waits less behind a download on XHTTP.

- Every TCP link in a device's Xray config, and the relay's link to its server, gives up a connection after 15 s of unacknowledged data and redials. When a censor freezes a connection, XHTTP answers again after 17 s instead of a minute.

- A Hysteria2 connection a network froze is given up after 15 s of silence instead of 30, and the device reconnects: it answers again after 16 s instead of 31. The Xray config devices get sends keepalives, so a healthy connection idle that long stays open.

- The gate times out an upstreams line's probe after 1.5 s (Xray's burst observatory) rather than 5. A line throttled hard but still answering, which added a second to every connection, now counts as down and the next one carries the traffic.

- When no upstreams line answers its probe, the gate sends connections through the first line instead of failing them, so a wrong verdict, or a single line that is only slow, no longer stops the traffic. Nothing leaves directly.

- Every apply, update and `doctor` refuses `upstream_udp=true` while an upstreams line is an HTTP or HTTPS proxy, which drops UDP. The policy check also reads a line's `group=` and kind when `name=` and `group=` come before its URL.

- The Xray config devices get (`client-config --full`, the subscription's JSON, `dotdash-client`) shares UDP flows over a few connections on REALITY links (XUDP Mux): one connection for 20 flows instead of 20, each later flow answering in one round trip instead of three.

- The DNS tunnel sends every 50 ms (`xdns_tti`), not every 200: about three times the speed. Devices' configs spread its queries over three resolvers (`xdns_resolvers`), so each sees little more than before.

- Hysteria2 no longer answers a stray packet with a stateless reset, which the site's own HTTP/3 never sends and a prober could tell apart.

- Devices' and relays' configs probe each link at a moment of its own (`burstObservatory`), not all together, which tied a device's links to each other for an observer. Picking the fastest works as before.

- Every Xray container sets Go's soft memory limit (`GOMEMLIMIT`) at about 90% of its memory cap, so Go collects garbage harder near the cap instead of the kernel killing Xray.

- The server's gate and a relay send to devices on BBR, in their own containers only (`tcp_congestion`). On a lossy last mile it kept 6-50 times cubic's speed in the lab. Set `tcp_congestion=cubic` on a kernel without `tcp_bbr`, where the apply would otherwise fail and roll back.

- A server that resolves names itself (`resolve=gateway`), and the Xray config `client-config` prints, answer a name looked up before from the cache at once, even after it expired, and ask again in the background, for a day at most. A site revisited no longer waits for a lookup through the upstream.

- `dotdash-client` runs Xray instead of mihomo. It asks the subscription URL for the device's Xray config and uses whichever outbound answers fastest. Update the server first: an older one serves no config, and the client then refuses traffic rather than send it around dotdash.

- `dotdash-client`'s rule parameters keep their form. A line whose type isn't DOMAIN, DOMAIN-SUFFIX, DOMAIN-KEYWORD, DOMAIN-REGEX, GEOSITE, IP-CIDR, IP-CIDR6, GEOIP or DST-PORT stops the change, naming the line. IP rules never look a name up, so `no-resolve` changes nothing.

- The server and the relay need morzer 0.18.0. Before an apply starts them, it checks each port they publish on that port's own address and protocol, the UDP ports of the DNS tunnel, mKCP and Hysteria2 included, and refuses to start with one taken, naming it, rather than failing after the old containers stopped.

- `dotdash-acme-dns` needs morzer 0.17.1, which backs up a machine set up without a recovery key, so updates there no longer depend on the placeholder secret the bundle carried; the secret is gone.

### Fixed

- `dotdash-client` under `tun` no longer sends traffic around dotdash while Xray is down, after a crash or on the restart for a new subscription. A kill switch keeps routing rules that let only Xray's own connections and the LAN out then, and `doctor` checks them.

## [0.8.0] - 2026-11-15

### Added

- The `dotdash-acme-dns` bundle runs your own acme-dns server for `cert_issuer=acme-dns`, installed with morzer like the other bundles. Its `register` task prints each parent domain's CNAME and the `acme_dns` secret for the machines under it.

### Changed

- `morzer rollback` from this release to 0.7.0 works again on the server and the canary, and updates to it may run unattended: only 0.7.0 itself needs its pre-update backup to go back. A canary on 0.6.x is refused the update and set up again from `canary-config`, as for 0.7.0.

## [0.7.0] - 2026-11-14

### Added

- `cert_issuer=acme-dns` on the server and the own-site relay takes a wildcard certificate over the domain's parent through a DNS-01 check handed to acme-dns by one CNAME (the `acme_dns` secret), keeping the machine's own name out of the certificate logs. Keep servers and relays under separate parents.

- `direct=false` keeps every server's address out of devices' links, configs and subscriptions: devices reach the servers only through relays and CDN hosts, and fetch subscriptions only through own-site relays. `dotdash-manager` sets it on every server from the roster's `direct`.

- A `cdn-check` task on the server tells whether each CDN in front of it and of its relays is refused a subscription, by fetching a decoy one, with no links in it, through each.

- `cover` on the server and the own-site relay puts your own app behind the cover site, by its URL: Caddy passes it every request but a subscription's, XHTTP's and those for your own files, and `doctor` checks that it answers. An app published on a host port is reached as `host.docker.internal`.

- An `ipv6` parameter on the server, the relay and the client: `block` keeps IPv6 out. The client refuses it before any rule, the relay drops it, and the server resolves names to IPv4 only and blocks IPv6 addresses, so dual-stack sites still work over IPv4.

- `upstream_mode` decides how the upstreams share the traffic: `failover`, the first line that answers, then the fastest of the rest; `fastest`; or `balance`, connections spread over every line that answers. `upstream_pin` puts a named line first.

- The `wireguard-line` task turns a WireGuard exit's wg-quick file into its upstreams line, and `openvpn-line` an OpenVPN exit's client config into its own.

- Every bundle names what an authority it follows may set: on a server the devices, the shared keys and the server, relay, CDN and pool lists; on a relay the devices and its way to the servers; on a canary its target; on a client its subscription and proxy password. The rest stays the machine's own.

- A `facts` task on the server and the relay prints, as JSON, what each tells the authority it follows after every change: a server's domain, ports, public key and encryption string, and a relay's `relay-entry` line.

- The canary's `facts` task tells the authority it follows, before every fleet publish, whether each transport gets through to its target, and, with the new `control_url`, whether the canary's own network answers without dotdash.

- `dotdash-manager sync` leaves a relay out of the servers' relays and pools once every canary watching it got through none of its paths three readings in a row, and brings it back when one gets through. It keeps every relay if all would go at once, and only reports a burnt server.

- `dotdash-manager`, installed with uv from the repository's `manager/`, runs a network from one roster: it makes the servers' shared keys, gives every server and relay the same devices, and keeps relays, canaries and client machines pointed at the servers, each machine following it through morzer's desired state.

- `cdn_only` on the relay gives devices its CDN links alone, none to its own address, so a relay can stay the origin of the CDNs in front of it while the relays devices reach directly are blocked. `relay-entry` marks the line `cdn-only`.

- The relay's `entry_host` parameter, the address devices reach it at, which `relay-entry` uses when given none; under `own-site` it is the relay's domain.

- When nothing gets out, `doctor` names each upstreams line it asked by its `name=`: no answer, refused credentials, a WireGuard peer that did not carry it, or an OpenVPN tunnel that is down.

### Changed

- The server and own-site relays answer a subscription request a CDN passed on with the site's 404, so a device's links never pass through a CDN, which could read them. They recognise one by the headers a CDN adds, such as `X-Forwarded-For` and `Via`.

- **Breaking:** `site_dir` is gone from the server and the relay. Your own files are always read from `/srv/dotdash` (the relay's `/srv/dotdash-relay`), which a symlink can point elsewhere, so that one parameter, `cover`, names pages or an app. Move files kept elsewhere before updating.

- **Breaking:** every bundle needs morzer 0.17.0, which health-checks a parameter change, undoes it when the check fails, and waits only on the services the change re-creates. Update morzer first: an older one refuses the release and changes nothing.

- **Breaking:** the server's `healthcheck_url`, `healthcheck6_url` and `healthcheck_expect` are `probe_url`, `probe6_url` and `probe_expect`, as the other bundles name them. An update drops the old values, so set changed ones again after it.

- **Breaking:** every way out is a line of the new `upstreams` secret, in order: `socks5://`, `socks5+tls://`, `http://` or `https://` proxies, `wireguard://` exits and up to 8 `openvpn://` exits. Set it before updating, which is refused until it is: `sudo morzer secret set upstreams`.

- **Breaking:** `ipv6=separate` sends IPv6 destinations through the lines marked `group=ipv6` alone, in place of the IPv6 proxy, and a line may serve both groups. `upstream_udp` now needs every line to carry UDP, tunnels included.

- **Breaking:** the canary names its target as the relay does, `dotdash_server`, `dotdash_address`, `dotdash_port`, `dotdash_public_key`, `dotdash_id`, `dotdash_encryption`, `dotdash_short_id`, and `dotdash_` before the XHTTP and mKCP ones. A canary is not updated to it but set up again from `canary-config`.

- `canary-config` also prints the server's mKCP opener, as `dotdash_kcp_open`.

- **Breaking:** the client's `dns_listen` is off at `none`, as every other parameter says it, rather than `off`.

- `morzer rollback` from this release of the server or the canary is refused, since the earlier release lacks the new names; the pre-update backup is the way back.

- The relay's `cert_issuer` takes effect with `config set`, without a full apply.

- The server, the relay and the canary run Xray 26.11.9, and the client mihomo 1.19.34.

### Removed

- **Breaking:** the `upstream`, `upstream6`, `upstream_backup`, `upstream_wireguard` and `upstream_openvpn` secrets and the `upstream_protocol`, `upstream6_protocol` and `upstream_backup_protocol` parameters with their `*_tls` ones. Their ways out become lines of `upstreams`.

- **Breaking:** the relay's deprecated `dotdash_server`. `dotdash_servers` is now required: on a relay that still has only `dotdash_server`, set `dotdash_servers` before updating.

## [0.6.0] - 2026-11-11

### Added

- CDNs in front of a relay: with the `own-site` profile, the relay's new `cdn_hosts` parameter adds `cdn=<names>` to its line, and devices get an XHTTP link through each CDN, shaped as for the server's `cdn_hosts`. The CDN's account then names a relay rather than the server, and pools take these names too.

- A QUIC-shaped opener in front of mKCP: the new `kcp_open` parameter (`quic`) sends a QUIC-Initial-shaped packet before the flow, on the server, relays and canary; links carry it in `fm=` for v2rayN and v2rayNG. It is a fixed shape, off unless set, and no help where QUIC itself is blocked; measure it on a canary first.

- The canary's `measure` adds throughput: three downloads of the new `download_url` parameter (1 MB from speed.cloudflare.com unless set, `https://` only, `none` to skip) through each transport, with how many completed and the median Mbit/s.

- VLESS over mKCP, an opt-in UDP transport for networks that block the TCP ones: the new `mkcp` profile serves it on `kcp_port` (8447/udp), encrypted under the new `kcp_seed` secret, its packets starting with a fake `kcp_header` (`dtls` unless set). Devices get a `[kcp]` link and outbound per server (v2rayN, v2rayNG).

- mKCP on relays: the relay's `mkcp` profile serves it under its own `kcp_seed`, `relay-entry` adds `kcp=<port>,<header>,<seed>` to its line, and devices get a `[relay <host> kcp]` link and outbound through it. A server from before reads no such field.

- The canary checks mKCP with `--profile mkcp`, with the server's `kcp_port`, `kcp_header` and `kcp_seed`, which `canary-config` prints for a server under the `mkcp` profile; `measure` reports it beside REALITY.

- Pools, so a leaked device no longer gives away every relay and CDN host: the new `pools` parameter lists, per pool, its devices, relay hosts and CDN hosts. A device in a pool gets its pools' entry points and those in no pool; a device in none gets them all, and a member that names nothing is reported.

- XHTTP through a relay with a site of its own: the site routes a secret path, the new `xhttp_path` secret, to the relay's Xray, `relay-entry` adds the path to the relay's line, and `client-config` and the subscriptions add an `[relay … xhttp]` link and outbound. The relay needs morzer 0.15.1.

- A backup proxy for when the upstream fails: `upstream_backup_protocol` with the new `upstream_backup` secret. Connections leave through the upstream while the gate's probes get through it, every 30 s, through the backup while they don't, and return by themselves.

- A relay with a site of its own serves devices their subscriptions inside the restricted network, fetched from the server through its tunnel. `client-config` prints `through the relay <domain>: https://<domain>/<token>` under the server's URL, and `relay-entry` ends such a relay's line with `own-site`.

- Local CDNs, for restricted networks: with their names in the new `cdn_hosts` parameter, `client-config`, the Xray config and the subscriptions add an XHTTP link through each, uploading in `GET` requests with the data in headers, as such CDNs need. The CDN page covers the setup and the risks.

- A relay can serve a site of its own: with a domain pointing at it and the new `own-site` profile, devices send the relay's own name, and a prober meets a real site with a certificate for that name, so the name and the address agree as for any site. `relay-config` offers it first; a borrowed site (`site`) still works.

- The upstream can be a WireGuard exit: `upstream_protocol=wireguard` takes the wg-quick client config in the new `upstream_wireguard` secret, such as a home router's or a VPN provider's, and the gate runs Xray's own WireGuard with no extra privilege. It carries UDP, and IPv6 when the exit has it.

- The upstream can be an OpenVPN exit: `upstream_protocol=openvpn` with the new `openvpn` profile takes the client config in the new `upstream_openvpn` secret, and a new config takes effect when set. Its container drops its default route before OpenVPN starts, so nothing leaves around the tunnel.

- A tunnel's config has a secret of its own, so it is set while the proxy is still the upstream, and the switch never leaves the gate without a working upstream: one `config set` for WireGuard, the profile and then the protocol for OpenVPN.

### Changed

- The server's and relays' sites answer under any name, so a CDN in front works on its defaults: no `Host` header to set at the provider. A CDN that sends its own name as SNI gets the site's certificate rather than a failed handshake.

- Links list XHTTP before REALITY, for each server and each relay, in `client-config` and the subscriptions: an app tends to try the first link, and REALITY over raw TCP is blocked most often.

- Subscriptions are served with `Cache-Control: no-store`, so nothing between the server and a device keeps a copy.

- The server bundle is published as `ghcr.io/morzecrew/dotdash-server`, and `ghcr.io/morzecrew/dotdash` gets no new versions. Switch with `sudo morzer update oci://ghcr.io/morzecrew/dotdash-server:stable`, and point `update.channel` there if set. The product, its paths and data stay `dotdash`.

- The server needs morzer 0.15.1: update morzer before updating dotdash.

- The `upstream` secret is no longer required: an installation whose upstream is a tunnel needs none. With a proxy, the egress health check still fails, naming it, while it is unset.

### Removed

- The `xdns-xhttp-reality` profile, deprecated since 0.5.0: a server still set to it must switch before updating. `xdns,xhttp-reality` deploys the same: `sudo morzer config set installation.profile=xdns,xhttp-reality`.

## [0.5.1] - 2026-11-10

### Deprecated

- The `xdns-xhttp-reality` profile goes in 0.6.0, not in this patch release as 0.5.0 announced: removing it would break a server still set to it. `xdns,xhttp-reality` deploys the same; switch before 0.6.0 with `sudo morzer config set installation.profile=xdns,xhttp-reality`.

### Fixed

- The command `relay-config` prints for the relay machine's last step, `relay-entry`, now includes `--output`; without it morzer ran the task and showed nothing, not the line the `relays` parameter needs.

## [0.5.0] - 2026-11-10

### Added

- Every bundle ships the key it is signed with, so `morzer init` needs no `--signing-key`: it prints the key, trusts it, and requires every later release to be signed by it. `--signing-key` still checks even the first release against the repository's.

- A relay for networks that let only some addresses through: `dotdash-relay`, a new bundle released with dotdash, carries devices from a machine inside that network on to this server over port 443. The `relay-config` task prints its setup; its line in the new `relays` parameter adds a link through it for every device.

- A client for a Linux machine or a network: `dotdash-client`, a new bundle released with dotdash, runs mihomo from one device's subscription URL, refreshed through dotdash, with a SOCKS5 and HTTP proxy port, block and direct rules, and a password once the port is published beyond the machine.

- `dotdash-client`'s `tun` profile sends every connection on the machine through dotdash with no proxy settings, its containers' and IPv6 included, with DNS answered by fake addresses whose names dotdash resolves; nothing gets out around dotdash when it is out of reach.

- Under `tun`, `dotdash-client` can be its LAN's gateway: devices that use it as theirs go through dotdash too. `gateway=true` has `doctor` check that the host forwards the LAN into TUN, naming the two `DOCKER-USER` rules a `FORWARD` policy of `DROP` needs, and `dns_listen` answers the LAN's DNS.

- mihomo connects over REALITY and XHTTP with REALITY: those links now carry `support-x25519mlkem768=true`, without which mihomo leaves out the key share Xray's REALITY requires and fails with "REALITY authentication failed". Other clients pass over the parameter.

### Changed

- Every bundle of this release needs morzer 0.15.0: run `sudo morzer self-update` before updating. An older manager refuses the release and changes nothing.

- The DNS tunnel and XHTTP with REALITY run together as `installation.profile=xdns,xhttp-reality`, two profiles combined.

- `upstream6` is no longer generated as a placeholder: a fresh install has none until the IPv6 proxy is turned on. An existing value is kept.

- Unattended updates apply releases again, and `morzer rollback` works again, both of which 0.4.0 turned off for its own change of the upstream settings. An update from 0.3.x is still refused until the `upstream` secret is set.

- `bootstrap.sh` is served from the documentation site: `curl -fsSLO https://morzecrew.github.io/dotdash/bootstrap.sh`. The documentation itself moved from the README to <https://morzecrew.github.io/dotdash/>, one version per release.

### Deprecated

- The `xdns-xhttp-reality` profile: `xdns,xhttp-reality` deploys the same. It goes in the next release.

### Fixed

- `bootstrap.sh` installs morzer 0.15.0, which the bundles require. It installed 0.13.0, so `init` on a freshly prepared host refused the release until `morzer self-update`.

## [0.4.0] - 2026-11-08

### Changed

- The upstream proxy is one secret, `upstream`, holding `user:pass@host:port`, so changing proxy is one restart; `upstream_host`, `upstream_port`, `upstream_username` and `upstream_password` no longer work. Run `sudo morzer secret set upstream` before updating: an update without it is refused.

- This release is never applied unattended, and `morzer rollback` from it is refused, since 0.3.x could not start without the old settings; the pre-update backup is the way back.

- The IPv6 proxy is the `upstream6` secret in the same form, turned on by `upstream6_protocol` (`socks` or `http`, now `none` by default) instead of `upstream6_host`. With it on, set `upstream6` and `upstream6_protocol` before updating, or IPv6 goes back to the first proxy.

- Links are named after the device and transport, such as `phone [reality]`, `phone [xhttp]` and `phone [xhttp+reality]`, in place of `dotdash-phone`, `dotdash-xhttp-phone` and `dotdash-xhttp-reality-phone`. Apps show the new names once the links are added again, or at the next subscription refresh.

- With subscriptions on, `client-config` prints each device's subscription URL alone, so the output stays short; `--full` before the device's name (`-- --full phone`) adds its links and Xray config, as before. With subscriptions off it prints what it always did.

- The subscription service reports healthy only once every device's subscription is written: an apply or an update waits for it, and `doctor` names the service when that never happens.

## [0.3.0] - 2026-11-08

### Added

- Optional subscriptions (`subscription`): each device gets a URL on the cover site that serves its links, which `client-config` prints and the app refreshes by itself, so a revocation or a key rotation reaches devices without resending links. Rotating `subscription_key` moves every URL.

- An optional second proxy for IPv6 (`upstream6_host`, with its own credentials), for an upstream that leaves over IPv4 only: destinations with an IPv6 address, sites with both included, leave through it, and the rest through the first. Neither falls back to the other, and `doctor` names the one that fails.

### Changed

- The Xray config `client-config` prints checks all its entries at once every 30 seconds, where it checked one a minute in turn, so it leaves an entry that stops answering within about half a minute instead of up to several minutes. That is two small requests a minute per entry.

## [0.2.0] - 2026-11-08

### Added

- The `exit-check` task prints the IPv4 and IPv6 addresses the upstream leaves from, each with its network and country, and says whether IPv6 is unavailable or leaves from another network than IPv4. It changes nothing.

- Every apply and update, and every `doctor`, checks the release's invariants against what runs: traffic leaves through the upstream only, every inbound demands a client, and only the bundle's own ports are published, by unprivileged containers. An update that breaks one is rolled back; drift fails `doctor`.

- An optional third transport: XHTTP under REALITY instead of TLS, on a port of its own (`xhttp_reality_port`, 8443). The `xhttp-reality` profile turns it on, `xdns-xhttp-reality` with the DNS tunnel; `client-config` then prints a third link and outbound, and the first two as before.

- The canary's `measure` task fetches a URL through each transport N times and prints, as JSON, how many succeeded, timed out or failed, and the latency of those that succeeded.

- The canary's `xhttp-reality` profile checks XHTTP with REALITY beside REALITY, on the server's `xhttp_reality_port`.

- Both bundles carry signed build provenance, naming the commit and workflow run that built them. Check it with `gh attestation verify oci://ghcr.io/morzecrew/dotdash:<version> --owner morzecrew`, beside the signature morzer verifies.

- With several servers (`servers`), `canary-config` also prints how to point a canary at each of the others: they share the secrets, so only `server` and `address` change.

- The Xray config `client-config` prints answers the device's DNS, in an app's VPN or TUN mode, over DNS-over-HTTPS (`dns_resolver`) through the tunnel, with IPv4 addresses only: lookups no longer reach the local network's resolver or need the upstream to relay UDP. The README covers each app.

### Changed

- Both bundles need morzer 0.14.0 or later. `sudo morzer secret edit vless_clients` then opens the list as plain text, one client per line, and `init` needs no `--product`.

- When the way out fails, `doctor` says which layer did: the upstream proxy's address, its credentials, the destination behind it, or an exit that no longer matches `healthcheck_expect`. The health checks are now `cover-site` and `egress`.

- Xray's `log_level` defaults to `error`. At `warning` and below it names the destinations of failed connections, which a log should not keep; set it back for debugging.

- `client-config` prints one complete Xray config per device, for one server too: it uses whichever of REALITY and XHTTP answers fastest on any listed server, and the DNS tunnel only when none answers, instead of printing the tunnel's outbound alone.

### Fixed

- The cover site's error answers, such as 404 and 405, no longer name the server, and carry the site's headers like its pages do. A prober could tell them apart.

- The canary's `xhttp` profile applies. Its Compose file found the base file by a path relative to a directory morzer does not run Compose from, so the profile failed validation.

- A failed first apply, of dotdash or the canary, no longer leaves a directory where Xray's rendered configuration goes, which made every later apply fail to render it. A missing configuration file or Caddyfile now stops the container from starting instead.

### Security

- The upstream no longer learns which hostnames clients visit: this server resolves them over DNS-over-HTTPS sent through the upstream (`resolve=gateway`, the default) and hands it addresses only. A name resolving to a private address is blocked; `resolve=upstream` restores the old behaviour.

- Xray has no route out of the machine. It runs on internal networks only, and a small gate container forwards the public port to it and carries its traffic to the upstream, whose credentials only the gate holds. Whatever Xray's own config says, it cannot send traffic past the upstream.

- Caddy no longer writes the XHTTP path, a secret, to its log: it logs errors only, and never the request they concern, so no URI, header or client address either. An XHTTP session cut off mid-response used to log all three.

## [0.1.0] - 2026-11-07

### Added

- A morzer bundle for one Docker host, published as `ghcr.io/morzecrew/dotdash`: releases as `:X.Y.Z` and `:stable`, signed with the release key, and every change to main as `:main`, signed with the dev key. Requires morzer 0.13.0, Docker 28 and Compose 2.35, or later.

- REALITY on port 443: a client holding the key reaches Xray over VLESS with Vision, and anything else reaches a Caddy cover site with a Let's Encrypt certificate. `https_port` moves both to another host port.

- XHTTP over TLS behind one secret path of the cover site, which also works through a CDN that proxies HTTP/2 to the server.

- An optional DNS tunnel on UDP/53, VLESS over mKCP with XDNS, for networks where only DNS gets through. The `xdns` profile turns it on, at install or later; its zone is `t.<domain>` unless `xdns_domain` names another.

- Every inbound uses VLESS Encryption (ML-KEM-768). morzer generates every key, short id and path at install, so no secret is chosen by hand.

- All client traffic leaves through an upstream SOCKS5 or HTTP proxy you provide, optionally over TLS, with no direct fallback. UDP is relayed only through a SOCKS5 upstream that supports it (`upstream_udp`).

- Xray is healthy only while it fetches a URL through the upstream, and `doctor` fails while it cannot. With `healthcheck_expect`, a response that does not match, such as a changed exit IP, fails it too.

- An apply or update succeeds only once port 443 serves the cover site with a certificate a browser trusts.

- The `client-config` task prints each device's REALITY and XHTTP links, and the DNS tunnel's outbound when it is on. With `servers` naming servers that share the keys, it prints links for each and an Xray config that uses whichever answers fastest.

- One VLESS id per device in `vless_clients`: deleting a device's line revokes that device alone.

- The cover site serves your own static files from `site_dir` wherever they have the requested path, and otherwise a bundled page titled with the server's domain.

- `cert_issuer=internal` takes the certificate from Caddy's own CA instead of Let's Encrypt, for a machine the internet cannot reach.

- Unattended updates: the bundle declares that it keeps no database and is safe to roll back, which morzer requires before it installs a release on its own. Nightly backups include Caddy's certificates.

- The `canary-config` task prints the init command and secrets for a dotdash-canary machine acting as one of the clients.

- dotdash-canary, a second bundle released with dotdash as `ghcr.io/morzecrew/dotdash-canary`, for a machine inside a network you care about, such as a box at home. It connects to a dotdash server as an ordinary client and needs no open port.

- The canary's health check fetches `probe_url` through dotdash over REALITY, and with the `xhttp` profile also over XHTTP, in up to three tries. `doctor` fails when all three fail, so a notify target at its default level hears that the network lost its way out.

- Services run as a non-root user in read-only containers with every capability dropped. Xray's access log is always off.

- `scripts/bootstrap.sh` prepares a fresh Debian or Ubuntu server: Docker, sops, age and morzer, unattended security updates, and SSH with keys only once an authorized key exists.

[Unreleased]: https://github.com/morzecrew/dotdash/compare/v0.43.1...HEAD
[0.43.1]: https://github.com/morzecrew/dotdash/compare/v0.43.0...v0.43.1
[0.43.0]: https://github.com/morzecrew/dotdash/compare/v0.42.0...v0.43.0
[0.42.0]: https://github.com/morzecrew/dotdash/compare/v0.41.0...v0.42.0
[0.41.0]: https://github.com/morzecrew/dotdash/compare/v0.40.0...v0.41.0
[0.40.0]: https://github.com/morzecrew/dotdash/compare/v0.39.0...v0.40.0
[0.39.0]: https://github.com/morzecrew/dotdash/compare/v0.38.0...v0.39.0
[0.38.0]: https://github.com/morzecrew/dotdash/compare/v0.37.0...v0.38.0
[0.37.0]: https://github.com/morzecrew/dotdash/compare/v0.36.0...v0.37.0
[0.36.0]: https://github.com/morzecrew/dotdash/compare/v0.35.0...v0.36.0
[0.35.0]: https://github.com/morzecrew/dotdash/compare/v0.34.0...v0.35.0
[0.34.0]: https://github.com/morzecrew/dotdash/compare/v0.33.1...v0.34.0
[0.33.1]: https://github.com/morzecrew/dotdash/compare/v0.33.0...v0.33.1
[0.33.0]: https://github.com/morzecrew/dotdash/compare/v0.32.1...v0.33.0
[0.32.1]: https://github.com/morzecrew/dotdash/compare/v0.32.0...v0.32.1
[0.32.0]: https://github.com/morzecrew/dotdash/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/morzecrew/dotdash/compare/v0.30.0...v0.31.0
[0.30.0]: https://github.com/morzecrew/dotdash/compare/v0.29.1...v0.30.0
[0.29.1]: https://github.com/morzecrew/dotdash/compare/v0.29.0...v0.29.1
[0.29.0]: https://github.com/morzecrew/dotdash/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/morzecrew/dotdash/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/morzecrew/dotdash/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/morzecrew/dotdash/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/morzecrew/dotdash/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/morzecrew/dotdash/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/morzecrew/dotdash/compare/v0.22.1...v0.23.0
[0.22.1]: https://github.com/morzecrew/dotdash/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/morzecrew/dotdash/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/morzecrew/dotdash/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/morzecrew/dotdash/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/morzecrew/dotdash/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/morzecrew/dotdash/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/morzecrew/dotdash/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/morzecrew/dotdash/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/morzecrew/dotdash/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/morzecrew/dotdash/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/morzecrew/dotdash/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/morzecrew/dotdash/compare/v0.11.3...v0.12.0
[0.11.3]: https://github.com/morzecrew/dotdash/compare/v0.11.2...v0.11.3
[0.11.2]: https://github.com/morzecrew/dotdash/compare/v0.11.1...v0.11.2
[0.11.1]: https://github.com/morzecrew/dotdash/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/morzecrew/dotdash/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/morzecrew/dotdash/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/morzecrew/dotdash/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/morzecrew/dotdash/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/morzecrew/dotdash/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/morzecrew/dotdash/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/morzecrew/dotdash/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/morzecrew/dotdash/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/morzecrew/dotdash/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/morzecrew/dotdash/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/morzecrew/dotdash/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/morzecrew/dotdash/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/morzecrew/dotdash/compare/v0.0.0...v0.1.0
