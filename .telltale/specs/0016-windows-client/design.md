# Spec 0016 — Windows client

- **Status:** ✅ Complete, released in v0.42.0. P1 (proxy mode) in #697 with platform-images #267, on morzer 0.28.0, which fixes morzer#895 and morzer#898; the owner ran it on Windows 11 on 2026-12-23. P2 (TUN) in #707 with platform-images #271. P3 (kill switch) in #709 with platform-images #272. The run of row 24 was done on 2026-12-24, with #714 fixing what it found.
- **Scope:** The dotdash client on Windows 10 1809+ and 11, amd64 only,
  installed by hand and run by morzer 0.27's `scm` runtime with no Docker.
  It ships in three phases: proxy mode (P1), TUN through Wintun (P2), and a
  kill switch made of Windows Filtering Platform (WFP) filters (P3).
  - **Touches:** the client bundle (a `windows/` services file and tun
    overlay, a Windows Xray template, checks narrowed by platform, the
    manifest's platforms and minimum morzer); the xray image in
    platform-images (a `windows/amd64` native payload and the entrypoint's
    Windows branches); a new guide, `pages/docs/guides/client/windows.md`.
  - **Contract change:** the client release's `min_manager_version` rises
    to 0.27.0 or later on every platform.
  - **Out of scope:** a manager ticket for Windows, arm64, IPv6 through the
    TUN, setting the Windows system proxy, the LAN gateway, and checks that
    need a Windows hook form.
- **Related:**
  - [`bundles/client/manifest.yaml`](../../../bundles/client/manifest.yaml) and
    [`bundles/client/native/`](../../../bundles/client/native/) (the Mac's
    launchd services, the shape this follows)
  - [`bundles/client/templates/darwin/config.json.tmpl`](../../../bundles/client/templates/darwin/config.json.tmpl)
  - [`pages/docs/guides/client/mac.md`](../../../pages/docs/guides/client/mac.md)
  - issues dotdash#457 (client under SCM), platform-images#223 (a
    `windows/amd64` native payload), morzer#895 (configuration targets on
    Windows)
  - morzer's docs: `reference/manifest.md` (`### scm`), `operating/running-on-windows.md`,
    RFC 0074 §5.9 and RFC 0079 §5.7
  - spec 0001 (the client's leak and kill-switch tests on Linux and a Mac)

---

## 1. Summary

A Windows user installs morzer with `install.ps1`, turns BitLocker on, and
installs the dotdash client from an administrator PowerShell by following
the Windows guide.

- **P1:** morzer runs Xray under the Service Control Manager. Its programs
  come from a `windows/amd64` payload of the xray image, and it offers the
  same local SOCKS5 and HTTP proxy as Linux and a Mac.
- **P2:** the `tun` profile routes everything through a Wintun adapter.
- **P3:** a `killswitch` service holds persistent and boot-time WFP filters.
  They let out only Xray, the TUN, loopback and the LAN, from the moment the
  network driver starts until the user turns the kill switch off.

## 2. Motivation

Windows users have no dotdash client today: they use a third-party client
with a subscription link, which gives them none of dotdash's rules, geodata,
link pinning, diagnostics or kill switch. morzer 0.27.0 made Windows a host.
It runs a release's services as native programs under the Service Control
Manager and its jobs as scheduled tasks. Issues dotdash#457 and
platform-images#223 were on hold for exactly that.

## 3. Current state

- **Platforms.** The client bundle runs on `linux` under Compose and on
  `darwin` under launchd (`bundles/client/manifest.yaml`,
  `requirements.platforms: [linux, darwin]`, `min_manager_version: "0.26.0"`).
- **The Mac's services** (`bundles/client/native/services.yaml`):
  - `killswitch`: a `release:` shell script, run as root;
  - `xray`: the entrypoint from the xray image's `darwin/arm64` native payload,
    with a tcp health check on the probe port;
  - one-shots for the `links`, `location` and `proxy-config` tasks.

  The `tun` overlay turns the kill switch on and adds Xray's TUN
  (`native/tun.yaml`).
- **Checks and boot steps.** Three manifest checks are `command` checks
  (`healthy`, `gateway`, `killswitch`). The `killswitch` boot step names
  `platforms: [linux]`.
- **The xray image.** Its index carries `linux/amd64`, `linux/arm64` and a
  `darwin/arm64` native payload (`usr/local/bin/xray`, `xray-entrypoint`,
  `usr/local/share/xray/*.dat`). The entrypoint (Go,
  `images/xray/entrypoint`) cross-compiles for `windows/amd64` except for
  one line, `location.go`'s `syscall.Stat_t`. At run time it:
  - defaults to `/usr/local/bin/xray`, and only finds Xray beside itself on
    darwin;
  - execs through `syscall.Exec`, which Windows lacks;
  - stops Xray with SIGTERM, which Windows can't send to a child;
  - checks that Xray runs by scanning `/proc`;
  - links geodata with `os.Symlink`.
- **morzer 0.27's `scm` runtime**:
  - **Services file.** It takes the launchd services file with two limits:
    `user` is left out (the service gets a virtual account) or
    `LocalSystem`, and `group` is refused.
  - **Programs.** A `release:` program must be an `.exe`, and is copied
    alone. Payload programs run from
    `%ProgramData%\morzer\opt\<installation>\images\<image>\sha256-<digest>\`,
    a path that changes with each image digest.
  - **Running.** Each program runs in a Job Object. It is stopped with
    Ctrl+Break, then terminated after `stop_timeout`.
  - **Not supported.** `exec` and `stats` are refused. Service health takes
    `http` and `tcp` checks only.
  - **Hooks.** A `command` check or a hook is refused at load unless
    narrowed with `platforms` away from `windows`. Boot steps can only name
    `linux`.
  - **Secrets and disk.** Decrypted secrets need BitLocker on their volume:
    `init`, every render and `doctor` refuse while it is off.
- **A morzer gap (morzer#895).** A configuration target is used as written,
  so `/etc/dotdash-client/xray/10-client.json` lands in `C:\etc\...`. That is
  outside the protected `%ProgramData%\morzer` tree, where ordinary users may
  create folders.
- **Install.** The manager's client ticket is a POSIX `sh` script run over
  `ssh` and requires Docker (`core/join.py`, `api/machines.py`). It has no
  Mac or Windows form.

## 4. Goals / Non-goals

**Goals**

- A Windows client with the Linux and Mac client's routing: rules, geodata,
  link pinning, sniffing, diagnostics, the subscription fetch, and the
  `links`, `location` and `proxy-config` tasks.
- TUN mode that routes every app, and a kill switch that fails closed across
  Xray restarts, updates and reboots.
- Each phase ships on its own, so proxy mode reaches users before TUN does.

**Non-goals**

- A manager ticket for Windows. Install is by hand from the guide, as on a
  Mac.
- windows/arm64: morzer ships no arm64 Windows build.
- IPv6 through the TUN: the Mac's TUN is IPv4-only, and Windows follows it.
- The LAN gateway (`gateway`), which needs forwarding and NAT that Windows
  does with Internet Connection Sharing, not something a service sets.

## 5. Design

### 5.1 The payload (platform-images)

- The xray image gains a `windows/amd64` manifest marked native, built
  `FROM scratch` beside the `darwin` stage.
- It holds:
  - `xray.exe` and `xray-entrypoint.exe`, built from the pinned Xray-core;
  - `wintun.dll`, unmodified from Wintun's release, beside `xray.exe` as
    Xray's tun requires;
  - the geodata `.dat` files;
  - from P3, `killswitch.exe`.
- Wintun's licence allows shipping the DLL unmodified alongside software that
  uses it through its API. The image's notices file carries Wintun's licence.

### 5.2 The entrypoint on Windows

- Build tags keep the macOS console-user code (`syscall.Stat_t`) off Windows.
- Paths:
  - It finds `xray.exe` beside itself, as darwin finds `xray`.
  - The services file sets the source and runtime directories, as the Mac's
    does, so no `/etc/xray` default is read.
- Xray runs as a child it supervises, never through `syscall.Exec`.
  - **Stop:** on Ctrl+Break (Go's `os.Interrupt`) it stops Xray: Ctrl+Break
    to Xray's process group, then a kill after 10 s.
  - **Restart:** a restart on a new subscription does the same.
- Its health check asks the OS whether its Xray child still runs, not
  `/proc`.
- Geodata is copied into place, not symlinked: a symlink needs a privilege
  the P1 service's virtual account lacks.
- The `location` task reads Windows' time zone and region from the OS, not
  `/etc/localtime`, `timedatectl` or `launchctl`.

### 5.3 The bundle

- **Manifest.** `requirements.platforms` gains `windows`, and
  `runtimes.scm.files: [windows/services.yaml]` with a `tun` profile file.
  - `min_manager_version` becomes the morzer release that fixes morzer#895,
    0.27.0 at the earliest, for every platform: one release serves all
    three.
  - Architectures stay `[amd64, arm64]`. On Windows only amd64 exists, and
    morzer refuses arm64 there itself.
- **Services** (`windows/services.yaml`):
  - `xray` runs `{image: xray, path: xray-entrypoint.exe}`. In P1 it runs
    under its own virtual account (no `user`). The environment is the Mac's,
    and health is a tcp check on the probe port.
  - one-shots `links`, `location` and `proxy-config` run from the
    entrypoint.
  - P3 adds `killswitch`, which `xray` depends on.
- **Templates.** A Windows Xray template, `templates/windows/config.json.tmpl`,
  starts from the darwin one. Its TUN block differs (§5.5), and it names no
  darwin `process` rules.
- **Checks.** The three `command` checks name `platforms: [linux, darwin]`.
  On Windows the `xray` service's tcp health stands in until morzer has a
  Windows hook form (RFC 0079 §5.7).

### 5.4 P1: proxy mode

Proxy mode listens on `listen`:`port` as on Linux and a Mac. dotdash does not
set the Windows system proxy. The guide says where to set it (Settings,
Network & internet, Proxy) and how to point a single app at it.
`proxy-config print` gives the same output as elsewhere.

### 5.5 P2: TUN

- The `tun` profile overlays `user: LocalSystem` on `xray`. Creating a
  Wintun adapter, its routes and WFP filters needs an administrator token.
- Xray's tun inbound gets:
  - name `dotdash` and an IPv4 gateway address;
  - `autoSystemRoutingTable: ["0.0.0.0/0"]` and `autoOutboundsInterface: auto`;
  - `dns`: the address of Xray's resolver inbound;
  - `autoSystemWfpBlockLeak: ["dns", "misconfigtun"]`.
- `autoSystemWfpBlockLeak`'s filters last only while Xray runs, so they are
  a leak block, not the kill switch.

### 5.6 P3: the kill switch

- **The filters.** `killswitch.exe` adds WFP filters in a provider and
  sublayer of dotdash's own, each added both persistent and boot-time.
  - It blocks at the ALE connect and receive/accept layers, IPv4 and IPv6.
  - It permits:
    - the `xray.exe` beside it, by App ID;
    - loopback;
    - the Wintun adapter, by LUID;
    - LAN addresses (RFC 1918, link-local, multicast);
    - DHCP, DHCPv6 and NDP;
    - the apps `bypass` names.
- **When it holds.** Persistent filters hold while nothing runs. Boot-time
  filters hold from the network driver's start until the filter engine takes
  over.
- **The service.** It runs as `LocalSystem` with no dependencies and
  `restart: always`. It permits the `xray.exe` beside it, so a new xray image
  restarts it with the new path. The block stays in place across that swap.
- **Off and removal.** `killswitch-off` removes the provider, sublayer and
  filters. The guide's removal runs it before `installation remove`: unlike
  pf on a Mac, the filters outlive a reboot.

## 6. Tests

- **platform-images:** the payload's manifest and files are checked. The
  entrypoint's Windows branches get Go tests that run on a `windows-latest`
  runner.
- **dotdash CI:** a `windows-latest` job (row 14).
- **By hand:** before each phase ships, one run on a real Windows 11 machine
  with BitLocker on, recorded in the phase log:
  - P1: proxy;
  - P2: TUN;
  - P3: the kill switch across a reboot, an Xray kill and an update.
- **Not tested:** traffic through a real server on the Windows runner. The
  server rig needs Linux containers, which the Windows runner can't host.

## 7. Out of scope

- **A manager ticket for Windows.** It needs a PowerShell ticket and a way to
  reach a Windows machine. It returns if many clients run Windows.
- **The `healthy` and `gateway` checks on Windows.** They return when morzer
  gains a Windows hook form.
- **Changing the user's system proxy.** It is per-user state that a
  `LocalSystem` service shouldn't touch.

## 8. Risks

- **morzer#895 unfixed.** Then no Windows release ships (row 3).
- **The block outlives the client.** Persistent filters left by a removed
  install cut a machine off across reboots. Accepted: `killswitch-off` and
  the guide's removal order cover it, as on a Mac.
- **Antivirus may flag `wintun.dll` or `xray.exe`.** Accepted. The guide
  names the files and their signatures.
- **BitLocker refuses some machines.** Windows Home and Pro with automatic
  device encryption read as unprotected until `Enable-BitLocker
  -TpmProtector` and `Resume-BitLocker` run. The guide gives both.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Proxy mode.** The payload (§5.1), the entrypoint (§5.2), the bundle
  (§5.3), proxy mode (§5.4), the guide and CI. Settles rows 1–8, 13–15.
  Waits on morzer#895.
- **P2 — TUN.** §5.5. Settles row 12.
- **P3 — Kill switch.** §5.6. Settles rows 9–11.
