# Install

A relay carries devices of one or more server groups. A server group is one
server, or [several sharing keys](../server/several-servers.md), with a
`name`. The relay's line goes into each server's `relays`. Each server's line
for the relay goes into the relay's `servers`.

![Setup: install the relay with a name, relay-entry prints its line, the line into each server's relays, relay-config on each server prints a line for the relay, those lines into the relay's servers, devices get the relay's links](../assets/diagrams/relay-setup.light.svg#only-light)
![Setup: install the relay with a name, relay-entry prints its line, the line into each server's relays, relay-config on each server prints a line for the relay, those lines into the relay's servers, devices get the relay's links](../assets/diagrams/relay-setup.dark.svg#only-dark)

First give every server of a group the same `name`: 1 to 16 lowercase letters
and digits, starting with a letter. Apps may show it, so pick one that says
nothing about the server:

```sh
sudo morzer config set name=a   # on each server of the group
```

## 1. Point a domain at it

- Point `relay.example.net` at the relay with an `A` record.
- Keep relays under their own parent, such as `*.r.example.net`, apart from
  the servers.
- A [wildcard certificate](../server/certificates.md) keeps the name out of
  certificate logs.
- Open ports 80 and 443, or pick another
  [`cert_issuer`](reference.md#parameters).

The site serves your pages from `/srv/dotdash-relay`. Better, put an
[app](../server/cover-site.md#an-app-instead-of-pages) behind it with
`cover`, on the network `dotdash-relay_edge`.

## 2. On the relay: install

Install Docker, sops, age and morzer
([`bootstrap.sh`](../index.md#what-every-machine-needs)), and make a recovery
key:

```sh
morzer secret recipients generate-recovery-key ~/relay-recovery.key   # keep it off the machine
```

Install the relay with its domain and a [`name`](reference.md#parameters).
Pick a name that says nothing about where the relay is hosted:

```sh
sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/relay:stable \
  --recovery-recipient age1… \
  --domain relay.example.net --set name=r1
sudo morzer apply
```

The relay is now healthy and idle. It serves its site and lets nobody in.

## 3. On the relay: its line

```sh
sudo morzer task run relay-entry --output   # or: --output -- 198.51.100.7
```

It prints the relay's line, then a line for a [canary](../canary/index.md):

```text
relay/1 r1 <nonce> relay.example.net relay.example.net <public key> <short id> <encryption> xhttp=<path>
```

Links name the domain, so [moving the relay](operations.md#move-a-relay)
takes a DNS change. For links to its IP, give it after `--`, or set
`entry_host`. Keep the line as private as a device's link.

## 4. On each server: the relay's line in `relays`

On every server of each group the relay serves, paste the line, one per
relay:

```sh
sudo EDITOR=nano morzer secret edit relays
```

The server's Xray restarts and lets the relay in.

For a last-resort relay, add `standby` to the server's
[`relay_flags`](../server/parameters.md). Devices keep its links last and
unchecked, and use them only once every other link has failed:

```text
r1 standby
r2 off=reality split
```

## 5. On each server: its line for the relay

```sh
sudo morzer task run relay-config --output -- r1
```

It prints one line, the same on every server of the group:

```text
server/1 a a.example.com 443 <public key> <short id> <encryption> <r1's id on a>
```

- The line is a credential. It holds the relay's id on the group.
- With [several servers](../server/several-servers.md), it names each:
  `server/1 a a1.example.com,a2.example.com …`.
- To hide the servers' names from the relay's resolver, add their IPs in
  order: `address=203.0.113.4,203.0.113.5`.

## 6. On the relay: `servers`

Add one line per group, as its `relay-config` printed it:

```sh
sudo EDITOR=nano morzer secret edit servers
```

Xray restarts. Within a minute it has each group's devices.

## 7. Check

```sh
sudo morzer task run servers --output
```

```text
a                live     a.example.com ok 41 ms; picked a.example.com; 14 devices, digest 3f9a1c2b, list 42 s old
b                live     b.example.com ok 63 ms; picked b.example.com; 3 devices, digest 0d1e2f3a, list 42 s old
gateway: last round 18 s ago
```

Each group should be `live`. `picked` is the server in use, the fastest that
answers ([Health per group](gateway.md#health-per-group)). Then
[check each entry](operations.md#check-each-entry).

## 8. Devices

`client-config` now gives each device a `r1 · reality` link and a
`r1 · xhttp` link. Devices fall back to them when the server is out of reach.
Subscriptions pick them up. Otherwise resend the links.

!!! warning
    Send devices their relay links now, while they can still reach the
    server.

With subscriptions on, `client-config -- phone` also prints a subscription
URL through the relay:

```text
https://a.example.com/<token>
through the relay relay.example.net: https://relay.example.net/<token>
```

Give devices inside the restricted network the second URL.
`client-config -- --relay r1 phone` prints it alone.

To check, connect a phone on the target network with only its relay link.

Later, manage devices on their server alone. To add a group, name its
servers and repeat steps 4 to 6.

## Troubleshooting

- **A server refuses a second line with the same name:** each relay name
  appears once in `relays`.
- **`relay-config` refuses the relay:** its line is not in `relays`, or the
  server's `name` is unset.
- **`doctor` fails after editing `servers`:** Xray can't read a line.
  `sudo docker compose -p dotdash-relay logs xray` names it. Fix it and save
  again.
- **A group shows `refused`:** the relay's line is not in that group's
  `relays`, or its `servers` line is out of date.
- **A group shows `down`:** none of its servers answers.

Next: [keeping it running](operations.md).
