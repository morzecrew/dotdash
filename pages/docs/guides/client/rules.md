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
| `PROCESS-NAME,<file name>` | on a Mac, connections of [a program](#rules-for-a-program) with that file name |
| `PROCESS-PATH,<path>` | on a Mac, connections of the program at that full path, or of every program in a folder when it ends in `/` |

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

- It holds at most one name, one address, one `DST-PORT` and, on a Mac, one
  program condition.
- For either of two names, write two lines. `OR` and `NOT` aren't taken.

## Rules for a program

On a Mac, as a proxy port and under `tun`, a rule can name the program that
makes the connection. Linux and Windows don't take these rules yet: there the
line is refused, and nothing changes.

```text
# direct_rules: Firefox, SSH, and curl to GitHub alone
PROCESS-PATH,/Applications/Firefox.app/
PROCESS-NAME,ssh
AND,((PROCESS-NAME,curl),(DOMAIN-SUFFIX,github.com))
```

- **A folder**, `PROCESS-PATH` with a `/` at the end, covers every program
  under it. Use it for browsers and other apps that connect from helper
  programs of their own. Without the `/`, a folder matches nothing, and a path
  that ends in `.app` is refused.
- **A full path** is one program, and **`PROCESS-NAME`** any program with that
  file name, wherever it is. Both tell upper case from lower. There is no
  matching by signature, bundle ID or regular expression.
- **A script** runs as its interpreter: name that, not the script. It may
  have another name than you call it by: Homebrew's `python3` runs as
  `Python`, and `/bin/sh` as `/bin/bash`.

To find a program's path, take its PID from its connections, then list the
files it runs from. The first one is the program:

```sh
sudo lsof -nP -iTCP -sTCP:ESTABLISHED
sudo lsof -a -p <pid> -d txt
```

What to know before relying on one:

- **A program the client can't find matches no rule**, such as one that has
  closed its connection already. The next rules decide, and with none the
  connection goes through dotdash. So a direct rule that misses stays inside
  dotdash, and a block rule for a program is a convenience, not a barrier: a
  copy under another name isn't matched.
- **The first minute.** Under `tun`, for up to a minute after the client starts
  or restarts, as it does when you change a setting, it may not find programs
  yet, and these rules match nothing.
- **Only this Mac's own programs.** A device that uses the Mac's proxy port,
  or a container on the Mac, can't be matched by its program.
- **A direct rule still needs the client.** It stops when the client does,
  behind the kill switch. Only [`bypass`](mac.md#a-mesh-vpn), for a whole
  group, goes around it.
- **Name lookups are the system's**, not the program's. The rule takes the
  connection that follows.
- **Each line costs a search** through the Mac's programs for every new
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
`dns-resolver` for DNS, and `default` when no rule of yours matched and
the connection went through dotdash.

The log then records every site this device visits. Turn it off when done:

    sudo morzer config set diagnostics=off

## IP rules match addresses, not names

An IP rule matches only an address an app gives. Names are never looked up
to match one. `no-resolve` changes nothing.

## When dotdash is out of reach

- With no links, everything but the direct rules is refused.
- When every link failed its last check, traffic takes the first link. With a
  [standby relay](../../get-started/relay.md#4-on-each-server-the-relays-line-in-relays),
  it takes the relay's.

## Troubleshooting

- **A change is refused:** a line has an unknown type, an `AND` line has two
  conditions of one kind, or a rule for a program isn't on a Mac or can't
  match. `morzer` names the line.
