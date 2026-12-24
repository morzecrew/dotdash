# Rules

Everything goes through dotdash unless a rule says otherwise. Three
parameters hold the rules, checked in this order:

- `block_rules`: destinations refused;
- `proxy_rules`: destinations sent through dotdash even when a direct rule
  matches them too;
- `direct_rules`: destinations reached around dotdash.

One rule per line, in the apps' classical form without the target. `#`
starts a comment:

```text
# around dotdash
DOMAIN-SUFFIX,example.net
IP-CIDR,192.168.0.0/16
```

| Rule | Matches |
| --- | --- |
| `DOMAIN,<name>` | that name alone |
| `DOMAIN-SUFFIX,<name>` | the name and every name under it |
| `DOMAIN-KEYWORD,<word>` | names that contain the word |
| `DOMAIN-REGEX,<expression>` | names the regular expression matches: the rest of the line, commas included |
| `GEOSITE,<list>` | names on a list of Xray's geosite data, such as `category-ads-all` |
| `IP-CIDR,<range>`, `IP-CIDR6,<range>` | addresses in the range |
| `GEOIP,<list>` | addresses on a list of Xray's geoip data, such as `private` |
| `DST-PORT,<port>` | that port, or a range such as `8000-9000` |
| `PROCESS-NAME,<file name>` | connections of [a program](#rules-for-a-program) with that file name, on a Mac, on Windows under `tun`, and on Linux under `tun` with `apps` |
| `PROCESS-PATH,<path>` | connections of the program at that full path, or of every program in a folder when it ends in `/`, in the same places |

Edit the rules in an editor, or set them from a file:

```sh
sudo morzer config edit direct_rules
sudo morzer config set --set-file direct_rules=rules.txt
```

## Several conditions at once

The first matching rule decides. A rule for a name covers all its ports. An
`AND` line matches only when all its conditions do:

```text
# proxy_rules: GitHub's web through dotdash
AND,((DOMAIN-SUFFIX,github.com),(DST-PORT,443))
```

```text
# direct_rules: SSH around it, GitHub's included
DST-PORT,22
```

- It holds at most one name, one address, one `DST-PORT` and, where rules can
  name a program, one program condition.
- For either of two names, write two lines. `OR` and `NOT` aren't taken.

## Rules for a program

A rule can name the program that makes the connection: on a Mac, as a proxy
port and under `tun`, on Windows under `tun`, and on Linux under `tun` with
[the `apps` profile](#on-linux-the-apps-profile). Anywhere else the line is
refused, and nothing changes.

```text
# direct_rules: Firefox, SSH, and curl to GitHub alone
PROCESS-PATH,/Applications/Firefox.app/
PROCESS-NAME,ssh
AND,((PROCESS-NAME,curl),(DOMAIN-SUFFIX,github.com))
```

```text
# the same on Windows
PROCESS-PATH,C:/Program Files/Mozilla Firefox/
PROCESS-NAME,ssh.exe
AND,((PROCESS-NAME,curl.exe),(DOMAIN-SUFFIX,github.com))
```

- **A folder**, `PROCESS-PATH` with a `/` at the end, covers every program
  under it. Use it for browsers and other apps that connect from helper
  programs of their own. Without the `/`, a folder matches nothing: on a Mac a
  path that ends in `.app` is refused, and on Windows one that ends in anything
  but `.exe`.
- **A full path** is one program, and **`PROCESS-NAME`** any program with that
  file name, wherever it is. Both tell upper case from lower. There is no
  matching by signature, bundle ID or regular expression.
- **A script** runs as its interpreter: name that, not the script. It may
  have another name than you call it by. On a Mac, Homebrew's `python3` runs as
  `Python`, and `/bin/sh` as `/bin/bash`. On Linux, `python3` runs as
  `python3.13` or the like, and on Debian and Ubuntu `/bin/sh` as `/usr/bin/dash`.

### On Linux: the `apps` profile

On Linux, Xray runs in a container and sees no program outside it. The `apps`
profile, beside `tun`, lets it see them all:

```sh
sudo morzer config set installation.profile=tun,apps
```

!!! warning "What it gives Xray"
    With `apps`, Xray can read and control every process on the machine.
    Someone who takes over Xray is then root on it, as on a Mac, where Xray
    always is. Without the profile, they are root in a container with the
    machine's network. Turn it on only for rules you need. In Docker's terms, it
    is `pid: host`, `SYS_PTRACE` and `apparmor=unconfined`.

`apps` alone is refused, as it would take the machine out of `tun`, and with
[`openflux`](openflux.md) it brings no app rules. To turn it off, take the rules
that name a program out first, then set `installation.profile=tun`.

### Find a program's path

Take the program's PID from its connections, then ask for its file.

On a Mac, the first file listed is the program:

```sh
sudo lsof -nP -iTCP -sTCP:ESTABLISHED
sudo lsof -a -p <pid> -d txt
```

On Linux:

```sh
sudo ss -tnp
sudo readlink /proc/<pid>/exe
```

A path that ends in `(deleted)` is a program that was updated while it runs:
restart it, or name its folder.

On Windows, in PowerShell as administrator:

```powershell
Get-NetTCPConnection -State Established |
  Format-Table RemoteAddress, RemotePort, OwningProcess, @{n='Name'; e={(Get-Process -Id $_.OwningProcess).Name}}
fsutil hardlink list (Get-Process -Id <pid>).Path
```

- `fsutil` prints the path as the disk spells it, without the drive: put `C:`
  before it. `Get-Process` alone gives the spelling the program was started
  by, which may differ in upper and lower case and then matches nothing.
- For a program of Windows itself, pass over the line under `\Windows\WinSxS`.
- `/` and `\` both work. Write a program with its `.exe`.
- An app from the Microsoft Store is in a folder named after its version, so
  use `PROCESS-NAME`.
- Windows' own services share `svchost.exe`: a rule can't tell one from another.

### What to know before relying on one

- **A program the client can't find matches no rule**, such as one that has
  closed its connection already. The next rules decide, and with none the
  connection goes through dotdash. So a direct rule that misses stays inside
  dotdash, and a block rule for a program is a convenience, not a barrier: a
  copy under another name isn't matched.
- **The first minute.** Under `tun`, for up to a minute after the client starts
  or restarts, as it does when you change a setting, it may not find programs
  yet, and these rules match nothing.
- **Only this computer's own programs.** A device that uses its proxy port, a
  virtual machine on it, or a container with a network of its own can't be
  matched by its program.
- **A direct rule still needs the client.** It stops when the client does, and
  a kill switch then blocks the program too. Only `bypass` goes around that:
  [on Linux](tun.md#around-dotdash) for a whole user,
  [on a Mac](mac.md#a-mesh-vpn) for a whole group, and
  [on Windows](windows.md#a-mesh-vpn) for one program, by `app:` and its path.
- **On Windows and Linux, the profile stays while one is set.** Take the rule
  out before you leave `tun` or `apps`, or the change is refused.
- **Name lookups are the system's**, not the program's. The rule takes the
  connection that follows.
- **Each line costs a search** through the computer's programs for every new
  connection that reaches it. Keep them few, use a folder rather than a line
  a program, and `AND` with a name or a port, which is checked first.

[Diagnostics](#which-way-did-it-go) shows a rule at work, by its line.

## Other geodata

For lists beyond Xray's own `geosite.dat` and `geoip.dat`, give the client
other files:

1. Set `geosite` (or `geoip`) to a pinned file's URL and sha256. The URL
   shows in the log, so keep logins and queries out of it:

    ```sh
    curl -sL <url> | sha256sum
    sudo morzer config set geosite="<url> <sha256>"
    ```

2. Wait for `geosite.dat: fetched` in the client's log, within a minute.
3. Add the rules that name its lists.

The file replaces Xray's own, so it must hold every list a rule names. Unset
the parameter to go back.

!!! warning
    After a reinstall, the client fetches the file once at start, directly.
    Under `tun` the kill switch blocks that fetch. Unset the rules that need
    the file until it is back.

## Names in the traffic

An app that looks a name up itself hands the proxy port an address, as SOCKS5
without remote DNS does. The proxy port then reads the name from the traffic
(an HTTPS or QUIC connection's server name, a plain HTTP request's host) for
the rules alone: domain rules match the name, and IP rules the address. The
connection still goes to the address the app found. Traffic that carries no
name is matched by IP rules alone.

The app's own lookup still goes to its own resolver, and a wrong answer
there stays wrong. Set its proxy to SOCKS5 with remote DNS (`socks5h://`, or
"Proxy DNS when using SOCKS v5"), or HTTP, so the name goes through dotdash
with the request and the server looks it up.

## Which way did it go

By default the client logs no destination. To see where each connection
went, and which rule sent it there, turn diagnostics on:

    sudo morzer config set diagnostics=on
    sudo morzer logs xray --follow

Each connection gives two lines, such as:

    accepted tcp:example.org:443 [proxy -> direct]
    Hit route rule: [direct-2] so taking detour [direct] for [tcp:example.org:443]

The first names where the connection came in (`proxy` for the proxy port,
`tun` for the TUN) and the outbound it left by: `direct`, `block`, or a
dotdash link such as `dotdash-1-reality`. The second names the rule that
matched. One of your rules is its parameter and its line, counted from 1
with blank and comment lines: `direct-2` is the second line of
`direct_rules`, `block-1` the first of `block_rules`. The others are
`ipv6-block` for `ipv6=block`, `probe` for the health check, `sub` and
`sub-entrypoint` for the subscription's fetch, `dns`, `dns-internal` and
`dns-resolver` for DNS, `time-` and a server's name for
[the clock](tun.md#the-clock), and `default` when no rule of yours matched and
the connection went through dotdash.

The log then records every site this device visits. Turn it off when done:

    sudo morzer config set diagnostics=off

## IP rules match addresses, not names

An IP rule matches only an address an app gives. Names are never looked up
to match one. `no-resolve` changes nothing.

## A direct rule and WebRTC

Under `tun`, all of a program's packets from one UDP socket go the way of the
first one. So a site can have your browser send one packet to a name a direct
rule covers, then others to an address of its own, which go directly too and
show it yours. Browsers do this through WebRTC. To rule it out, turn WebRTC's UDP
off as in [Leaks](../../operate/leaks.md#webrtc). TCP is not affected: each
connection is decided on its own.

## When dotdash is out of reach

- With no links, everything but the direct rules is refused.
- When every link failed its last check, traffic takes the first link. With a
  [standby relay](../../get-started/relay.md#4-on-each-server-the-relays-line-in-relays),
  it takes the relay's.

## Troubleshooting

- **A change is refused:** a line has an unknown type, an `AND` line has two
  conditions of one kind, or a rule for a program isn't taken there or can't
  match. `morzer` names the line.
