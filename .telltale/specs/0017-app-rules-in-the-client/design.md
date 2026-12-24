# Spec 0017 — App rules in the client

- **Status:** 🚧 In progress: P1 and P3 released in v0.42.0. Accepted 2026-12-22. The Mac first, Linux as an opt-in, Windows with its TUN phase, and Xray itself holding the Linux rights (row 4) were the owner's choices. P1 (the Mac) built 2026-12-22 in #699. P3 (Windows, under tun) built 2026-12-24 in #712. P2 (Linux) waits for the xray image to move to Xray 26.12.22 or later, the first release with XTLS/Xray-core #7414 and #7492.
- **Scope:** Two rule types, `PROCESS-NAME` and `PROCESS-PATH`, in the client's
  `block_rules`, `proxy_rules` and `direct_rules`, matching the program behind
  a connection. A Mac takes them in both modes, Windows under the `tun`
  profile, and Linux under `tun` with a new opt-in `apps` profile. Touches the
  client bundle's templates, manifest and Compose files, its smokes, and the
  rules guide. No contract change with servers, relays or the manager; no
  change to the kill switch or `bypass`.
- **Related:** spec 0013 (rule order, tags, diagnostics), spec 0016 (the
  Windows client; its P2 brings TUN there), spec 0001 (the fail-closed
  matrix). Xray's `process` condition: `app/router/condition.go`,
  `common/net/find_process_*.go`. Upstream fixes after 26.11.9:
  XTLS/Xray-core #7414 and #7492.

---

## 1. Summary

A rule line can name a program: `PROCESS-NAME,steam` or
`PROCESS-PATH,/Applications/Firefox.app/`. It sits in the three rule parameters
beside the domain and address rules, and it is refused where the client can't
see programs. On Linux that sight costs Xray rights over the whole machine, so
it comes only with a profile the operator turns on.

## 2. Motivation

Rules today name destinations only. Three wants have no answer in them:

- One program direct and the rest through dotdash, such as a game or a backup
  tool whose servers change.
- One program through dotdash whatever the direct rules say about its
  destinations.
- One program with no network at all.

What exists comes close and doesn't cover them. In proxy mode an app can be
given the proxy, or not, in its own settings, but not every app has any. Under
`tun`, `bypass` takes `uid:` on Linux and `group:` on a Mac: a whole user or
group, always around dotdash, and only for connections made by address.

## 3. Current state

- **The grammar.** The `match` and `rule` templates turn one line into one Xray
  rule. They are the same text in `bundles/client/templates/config.json.tmpl`
  and `bundles/client/templates/darwin/config.json.tmpl`. An unknown type is
  refused by name. An `AND` line holds at most one name, one address and one
  port condition.
- **Xray 26.11.9 can match programs** on Linux, macOS and Windows, through a
  rule's `process` list (`infra/conf/router.go`, `ProcessNameMatcher`):
  - a value with no slash is a file name, with a trailing `.exe` dropped;
  - a value with a slash is a full path;
  - a value that ends in a slash is a folder, and matches every program under
    it;
  - `self/` and `xray/` are special values;
  - backslashes count as slashes on Windows; every comparison is
    case-sensitive.
- **The lookup** goes from the connection's source address and port to a
  socket, then to the process that holds it. A source that isn't one of the
  machine's own addresses never matches. A lookup that fails is logged and
  counts as no match. Xray keeps no result: each rule with a `process` list
  looks again for each connection that reaches it. Within a rule, `process` is
  checked last.
- **We already use it once.** The Linux template's `sub-entrypoint` rule names
  `/usr/local/bin/xray-entrypoint`. That works with no extra rights, as both
  run in one container as one user.
- **Who Xray runs as decides what it sees:**

| Client | Runs as | Sees other users' programs |
|---|---|---|
| Mac, both modes | root, under launchd | yes, by Xray's source; not yet tested here |
| Windows, `tun` (spec 0016 P2) | LocalSystem | yes, by Xray's source; not yet tested here |
| Windows, proxy mode (spec 0016 P1) | the service's virtual account | not expected: opening another account's process needs rights it lacks |
| Linux, `tun` | root in a container, on the host's network, in its own PID namespace | no |
| Linux, proxy mode | user 65532 in a container, on a Compose network | no: the app's address and socket aren't in the container |

- **What Linux needs**, tried on 2026-12-22 with Xray 26.11.9's own lookup, in
  a container with the `tun` profile's user and capabilities, against a program
  of another user on the host:

| Container | Result |
|---|---|
| as the `tun` profile has it | no process found |
| with `pid: host` | no process found |
| with `pid: host` and `SYS_PTRACE` | found, in 9.5 ms |

  That machine has no AppArmor. Docker's default AppArmor profile, which
  Debian and Ubuntu load, allows reading a process only inside that same
  profile (its `ptrace` rules name the profile itself as peer), so there the
  lookup should fail even with `SYS_PTRACE`.
- **A gap in 26.11.9 on Linux.** An IPv4 TCP connection made from an IPv6
  socket, as Java programs often make, is not found: only `/proc/net/tcp` is
  read, and the connection is listed in `/proc/net/tcp6`. Reproduced on
  2026-12-22. Upstream fixed it in #7414 (2026-11-18). #7492 (2026-12-07) asks
  the kernel for the socket and its user instead, and walks only that user's
  processes. No Xray release has either yet.
- **Cost.** One lookup took 3 to 14.5 ms with 26.11.9 on a Linux desktop with
  512 processes; 14.5 ms was a full walk with no match.

## 4. Goals / Non-goals

**Goals**

- One rule form for programs on every platform, in the parameters that already
  hold the rules.
- A line that can't work is refused when it is set, never silently ignored.
- No new rights for a client that doesn't ask for them.

**Non-goals**

- **Programs on other devices.** A device that uses this machine as its
  gateway or its proxy, and a container on this machine, has a source address
  that isn't the machine's. Nothing here can name its program.
- **A program's name lookups.** The system's resolver makes them, not the
  program. Under `tun` they get fake addresses as before, and the rule applies
  to the connection that follows.
- **Going around Xray.** A direct app rule leaves through Xray's own direct
  outbound, so it stops with Xray, behind the kill switch. `bypass` stays the
  way around.
- **Listing programs, or matching by signature, bundle id or regular
  expression.** Xray has none of these; the guide shows how to find a path.

## 5. Design

### 5.1 The two types

```text
PROCESS-NAME,steam
PROCESS-PATH,/usr/bin/curl
PROCESS-PATH,/Applications/Firefox.app/
PROCESS-PATH,C:/Program Files/Mozilla Firefox/
AND,((PROCESS-NAME,curl),(DOMAIN-SUFFIX,github.com))
```

Each becomes `"process": ["<value>"]` in the line's Xray rule. The value is the
whole rest of the line, trimmed, commas included, as `DOMAIN-REGEX` takes it.
The rule order and the tags stay spec 0013's: an app rule on the second line of
`direct_rules` is `direct-2`.

Values are checked where they are rendered, and each message ends with the line
as written:

| Line | Refused when | Message |
|---|---|---|
| `PROCESS-NAME` | the value holds `/` or `\` | `PROCESS-NAME takes a program's file name, such as firefox; PROCESS-PATH takes its path: ` |
| `PROCESS-PATH`, Linux and Mac | the value doesn't start with `/` | `PROCESS-PATH takes a full path, such as /usr/bin/curl, or a folder ending in /: ` |
| `PROCESS-PATH`, Windows | the value doesn't start with a drive, such as `C:/` or `C:\` | `PROCESS-PATH takes a full path, such as C:/Tools/curl.exe, or a folder ending in /: ` |

The checks keep Xray's special values `self/` and `xray/` out, and a relative
path, which would never match.

An `AND` line takes at most one app condition, beside at most one name, one
address and one port. Xray looks for the program only when the others matched,
so `AND` with a name or a port is also the cheap form.

### 5.2 Where they are taken

| Client | App rules |
|---|---|
| Mac, both modes | taken |
| Windows under `tun` | taken, from P3 |
| Windows in proxy mode | refused: `app rules need the tun profile on Windows: ` |
| Linux under `tun` and `apps` | taken, from P2 |
| Linux otherwise | refused: `app rules need the tun and apps profiles on Linux: ` |

A refused line fails the render, so `config set` changes nothing. Until P2 the
Linux message is `app rules work on a Mac alone for now: `. The Windows template
of spec 0016 P1 needs no change for P1 here: it refuses both as unknown types.

### 5.3 When the program isn't found

The rule doesn't match, and the next rules decide; with none, the connection
goes through dotdash. So a missed direct rule stays inside dotdash, which is
the safe side. A missed block rule lets the connection through dotdash: the
guide says a block rule for a program is a convenience, not a barrier.

Known misses: a program that has closed its socket already; on Linux, a program
replaced by an update while it runs, whose path then reads
`/usr/bin/app (deleted)` and which only a folder rule still matches.

### 5.4 Linux: the `apps` profile

`bundles/client/compose/apps.yaml`, a profile of the Compose runtime used with
`tun`: `installation.profile=tun,apps`.

```yaml
services:
  xray:
    pid: host
    cap_add: [SYS_PTRACE]
    security_opt: ["apparmor=unconfined"]
```

- `pid: host` shows Xray the machine's processes, `SYS_PTRACE` lets it read
  which sockets they hold, and `apparmor=unconfined` lifts Docker's own profile,
  which forbids that read. Where AppArmor isn't loaded, the last does nothing.
- `apps` without `tun` is refused by the template: `the apps profile needs tun`.
- **What it costs.** An Xray someone takes over could then read and control any
  process on the machine, which is root on it. Without the profile it is root in
  a container, with `NET_ADMIN` on the host's network. On a Mac Xray is already
  root with no container, so the profile brings Linux level with the Mac, not
  below it. The guide says this where it names the profile.

The profile waits for an xray image on the first Xray release with #7414 and
#7492. Carrying them as patches was rejected: both are merged upstream, and
nobody waits on Linux app rules today.

**Rejected: a lookup helper.** A second container, with those three rights and
no network traffic of its own, would answer Xray over a Unix socket: which
program holds this socket. Xray would keep the rights it has. It costs a patch
to Xray's lookup carried from release to release, a protocol, and a program of
about 150 lines in the xray image. Revisit if app rules should ever be on by
default on Linux.

### 5.5 Docs

`pages/docs/guides/client/rules.md` gains the two types in its table and a
section, "Rules for a program", with:

- the forms, and the folder form first for browsers and other apps that
  connect from helper programs;
- where they work (§5.2), and what the `apps` profile gives Xray;
- how to find a path: `sudo ss -tnp` and `sudo readlink /proc/<pid>/exe` on
  Linux, `sudo lsof -nP -iTCP -sTCP:ESTABLISHED` and `ps -o comm= -p <pid>` on a
  Mac, `(Get-Process -Id <pid>).Path` on Windows;
- that a script runs as its interpreter, so its rule names `python3.14`, not
  the script;
- the limits in §4 and §5.3, and the cost: each line looks again for every new
  connection that reaches it, so few lines, folders rather than one line a
  program, and `AND` where a name or a port narrows it.

`diagnostics=on` already logs the rule that took a connection, such as
`direct-2`, which is how to see an app rule work. The manifest's descriptions of
the three rule parameters name the new types.

## 6. Tests

- **Mac**, in `.github/client-mac-smoke.d/`, under `tun` and in proxy mode, with
  `diagnostics=on`:
  - `block_rules` with `PROCESS-PATH,/usr/bin/curl`: curl gets nothing and the
    log names `block-1`; the same request from the runner's `python3` gets
    through;
  - `direct_rules` with `PROCESS-NAME,curl` and the stand-in server stopped:
    curl gets out, `python3` doesn't;
  - a folder rule, `PROCESS-PATH,/usr/bin/`, and an `AND` with a name.
- **Refusals**, in `10-rules.sh`: each message of §5.1 and §5.2, with the
  parameter unchanged after it.
- **Linux**, in `40-tun.sh` with `tun,apps`: the Mac's cases for a program of
  another user; a Java-style connection (an IPv6 socket to an IPv4 address);
  that a killed Xray leaves no process behind, now that the container has no PID
  namespace of its own to take it down.
- **AppArmor**, on the runner's own Docker, as the rig's has no AppArmor: the
  xray image with a SOCKS port on loopback and one `process` rule finds the
  runner's curl with §5.4's three rights, and doesn't without
  `apparmor=unconfined`.
- **Break run**, not committed: the app rules taken out, each check above fails.
- **Windows**, with spec 0016 P2's job under `tun`: a block rule for `curl.exe`
  by path and by name, and PowerShell as the control.

Not tested: apps that ship a helper per version, such as browsers and Electron
apps; they rest on the folder form.

## 7. Out of scope

- **Rules by Linux user or cgroup.** `bypass` has `uid:`. A cgroup rule would
  need the kernel's marks and only go around dotdash; revisit if someone asks
  to single out a systemd service.
- **Keeping lookups.** Xray would have to do it. Revisit if a client needs
  dozens of app lines.
- **The manager.** It sets no client rules.

## 8. Risks

- **The first minute.** Xray keeps the machine's addresses for a minute. A
  lookup made before the TUN has its address could leave app rules without a
  match until the minute is over; traffic then goes through dotdash. Accepted,
  and the smokes wait for a first match.
- **A copy with the same name.** `PROCESS-NAME` matches any file so named, and
  a program can be copied. Rules choose a route; they don't hold a program that
  wants out. Said in the guide.
- **macOS changes its process structures.** Xray reads them by fixed offsets.
  The Mac smoke would fail on a runner with such a release; a miss sends
  traffic through dotdash.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — The rule types, on a Mac.** §5.1, §5.2, §5.3 and §5.5, with the
  Linux template refusing them, and the Mac smoke. Settles rows 1, 2, 5, 6, 7,
  9, 10 and 11. Waits on nothing.
- **P2 — Linux, opt-in.** §5.4 and its tests. Settles rows 3, 4, 8 and 12.
  Waits on an xray image with the Xray release that has #7414 and #7492.
- **P3 — Windows under `tun`.** The Windows template takes the types and its
  smoke proves them. Settles row 13. Waits on spec 0016 P2.
