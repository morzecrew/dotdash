# Cryptography

This page covers what protects each leg that dotdash carries traffic or control
data over, and each store it keeps. For each one, it says whether a recording
made today would stay closed to a future quantum computer. It describes how
dotdash is configured, not a security proof. Xray, Caddy, Go, OpenVPN and age
pick the rest themselves.

Each cryptographic cell is graded:

- **post-quantum**: a quantum computer breaks nothing in it. Covers ML-KEM,
  ML-DSA, and symmetric ciphers, whose keys no public-key exchange carries.
  A symmetric cipher keeps out only those who lack its key.
- **hybrid**: a classical and a post-quantum algorithm together. It holds
  while either one does.
- **classical**: X25519, Ed25519 or ECDSA alone. A quantum computer breaks it.
- *inferred*: a default that dotdash doesn't set and no test checks yet.

Some cells carry no grade: those that say none, those that name a shared
secret such as an id or a password, and those where a third party chooses.

## VLESS Encryption

Every VLESS inbound, on servers and relays alike, carries VLESS Encryption
inside its transport. The scheme is `mlkem768x25519plus`: `native.600s` on the
server, `native.0rtt` on devices. Both halves come from
[`vless_seed`](server-secrets.md), the 64-byte seed of an ML-KEM-768 key pair.

- **Key exchange:** ML-KEM-768 to the server's key, plus X25519. Hybrid.
- **Authentication:** only the holder of the ML-KEM-768 key can complete the
  exchange, so the server is authenticated post-quantum. A device proves its
  VLESS id, a shared secret. REALITY's X25519 authentication outside stays
  classical: this one inside already holds.
- **Forward secrecy:** per ticket, not per connection. A device's connections
  over up to 600 s share one 0-RTT ticket.

A relay ends each device's connection, VLESS Encryption included, under its
own `vless_seed`. It then opens a new connection to the server under the
server's seed. A relay reads what devices send through it, as a server does.

## Legs

For VLESS legs, the key exchange, authentication and forward secrecy columns
describe the outer layer. VLESS Encryption's own properties are listed above.

| Leg | Outer protection | Inner protection | Key exchange | Authentication | Forward secrecy |
| --- | --- | --- | --- | --- | --- |
| REALITY with Vision, TCP 443, to a server or a relay | REALITY, TLS 1.3 | VLESS Encryption: hybrid | the target's choice, Caddy's `X25519MLKEM768`: hybrid | `reality_key` and the short id, X25519: classical | per connection |
| XHTTP with REALITY (`xhttp-reality` profile) | REALITY, TLS 1.3 | VLESS Encryption: hybrid | as above: hybrid | as above: classical | per connection |
| XHTTP over TLS, through a server's or a relay's site | TLS by Caddy, the site's certificate | VLESS Encryption: hybrid | Caddy's default, `X25519MLKEM768` where the app offers it: hybrid | the site's certificate: classical | per connection |
| XHTTP through a CDN | TLS to the CDN, which reads every request; on to the site over HTTPS, or to a relay's `http-origin` door in plain HTTP | VLESS Encryption: hybrid | the CDN's to its edge; Caddy's from it: hybrid, *inferred*; none at the door | the CDN's certificate, then the site's: classical | per connection; none at the door |
| mKCP, UDP | AES-128-GCM under `kcp_seed`, a key every device's link holds: post-quantum, symmetric | VLESS Encryption: hybrid | none | none | none |
| DNS tunnel (XDNS), UDP 53 | none: DNS queries and answers, which every resolver on the way sees | VLESS Encryption: hybrid | none | none | none |
| Hysteria2, UDP | QUIC, TLS 1.3: the site's certificate, or with `hysteria2_cert=own` its own | none | Go's default, `X25519MLKEM768` where the app offers it: hybrid | server: the certificate, classical (its own is ECDSA P-256 from HKDF-SHA256 over `hysteria2_seed`, pinned by the SHA-256 of its DER); device: a password derived from `hysteria2_key` and its id, through a relay from the relay's key and its [id at relays](../guides/relay-groups.md#ids-at-relays) | per connection |
| OpenFlux, through a carrier | the carrier's: DTLS 1.2 for WebRTC (X25519, P-256 or P-384): classical; or HTTPS, as the service chooses | the channel's key, 24 random bytes, through scrypt, AES-256-GCM: post-quantum, symmetric | none: a pre-shared key | the key, which the device's link holds | none: the key opens every session it carried |
| Relay to server | REALITY with Vision, or XHTTP with REALITY (`server_link=xhttp-reality` on a line with `xr=`) | the server's VLESS Encryption: hybrid | the server's Caddy's: hybrid, *inferred* | the server's REALITY key: classical; the relay's id from `relay_seed` | per connection |
| Relay to relay (`via`) | REALITY with Vision, or XHTTP over TLS through the next relay's site (`via_link=xhttp`) | the next relay's VLESS Encryption: hybrid | its Caddy's: hybrid, *inferred* | its REALITY key or site certificate: classical | per connection |
| Server to upstream, `socks5://` or `http://` | none | none | none | the proxy's user and password, in the clear | none |
| Server to upstream, `socks5+tls://` or `https://` | TLS, Xray's defaults | none | Go's default: hybrid, *inferred* | the proxy's certificate: classical; then its user and password | per connection |
| Server to upstream, `wireguard://` | WireGuard, Noise IK | none | X25519: classical; a `presharedkey` is mixed in where the line sets one | static keys, X25519: classical | per handshake |
| Server to upstream, `openvpn://` | the provider's configuration | none | the provider's | the provider's | the provider's |
| Server to upstream, `direct` | none: traffic leaves from the server's own address | none | none | none | none |
| Server's lookups (`resolve=gateway`) | DNS over HTTPS to `dns_resolver`, through the upstream | none | Go's default: hybrid, *inferred* | the resolver's certificate: classical | per connection |
| LAN to a client machine (`listen` beyond `127.0.0.1`) | none: SOCKS5 or HTTP | none | none | `proxy_user` and `proxy_password`, in the clear | none |
| Manager and machines to services: the bucket, acme-dns's API, the alert channel | HTTPS; acme-dns's API in plain HTTP under its `api_tls=none` | none | each client's TLS default, not checked | the service's certificate: classical; then a credential or token | per connection |
| Operator to the manager | HTTPS through its front: Caddy under `front=caddy`, yours under `front=external`; or an SSH tunnel to `localhost:8470` | none | Caddy's default: hybrid, *inferred*; through a tunnel, OpenSSH's | the front's certificate: classical; then the operator's sign-in | per connection |

- REALITY links carry `support-x25519mlkem768=true`. Without it, mihomo leaves
  out the hybrid key share, and Xray's REALITY refuses the client.
- On the upstream legs, a device's traffic travels as its app sent it, mostly
  in the app's own TLS. With `resolve=gateway`, the upstream sees addresses,
  never names.
- The server's smoke test checks three key exchanges. A client offering
  `X25519MLKEM768` first gets it from the site on 443, from REALITY's target
  through the REALITY inbound on 443, and from Hysteria2's QUIC. XHTTP with
  REALITY, on a port of its own, runs the same REALITY against the same
  target, and a relay's legs of the same shape run the same software. The
  cells still marked *inferred* rest on a client hello or a default that no
  test reaches yet.

## Stores

| Store | Encryption | Signature |
| --- | --- | --- |
| Desired state: the manager's documents for each machine, through morzer's target | age to the machine's key: hybrid (ML-KEM-768 and X25519) where the manager installed it with a hybrid recovery kit, as a kit it generates is. X25519, classical, on a machine installed before, as morzer keeps one kind of key to a set ([hybrid keys](#hybrid-age-keys)) | the manager's authority keys, minisign (Ed25519) and ML-DSA-65, each checked where `sync.authority` pins it: hybrid. A machine the manager joins on morzer 0.25 or later pins both; one joined earlier pins minisign alone, classical, until it [pins both](#the-authoritys-ml-dsa-65-key) |
| Facts: each machine's report to the manager | age to the manager's identity: hybrid for an authority the manager makes, X25519, classical, for one made before | the machine's minisign key (Ed25519): classical |
| A machine's secrets and backups, kept by morzer | age to the installation's keys: hybrid, or X25519, classical, as for desired state above | none |
| The manager's store (`manager.key`, `network.sealed`, `history.db`) and its [snapshots](../operate/access.md#snapshots) | `manager.key`: the master key under AES-256-GCM, keyed by Argon2id (256 MiB, 3 passes, 4 lanes) over the passphrase. `network.sealed` and `history.db`'s rows: AES-256-GCM under the master key. Post-quantum, symmetric, given a strong passphrase | none |
| [Recovery kit](../operate/access.md#the-recovery-kit), alone and in each snapshot | age to the recovery recipient: hybrid for a kit the manager generates. X25519, classical, for one made before or an X25519 recipient you give it | none |
| Releases | none: they're public | minisign (Ed25519): classical. No release carries an ML-DSA signature, though morzer verifies ML-DSA-65 and ML-DSA-87 where an installation trusts such a key |
| Subscriptions | none at rest; HTTPS on the way, as on the XHTTP over TLS leg | each device's Xray config, under `subscription_signing_key`: Ed25519 and ML-DSA-65, both checked by a client machine that pins the key: hybrid ([Signed subscriptions](../guides/devices.md#signed-subscriptions)). Unsigned without that key. Apps' link lists are never signed |

### The authority's ML-DSA-65 key

The manager signs every document with its minisign key and with an ML-DSA-65
key made from it. Each join pins both on morzer 0.25 or later, and the minisign
key alone on an earlier morzer. A machine joined before checks the minisign
signature alone. **Take over again** on each pins both, or copy them from a
machine joined since:

```sh
sudo morzer --product dotdash config get sync.authority   # on a machine joined since
sudo morzer --product <product> config set sync.authority=<what it printed>
```

Each product on a machine pins its own: `dotdash`, `dotdash-relay`,
`dotdash-canary`, `dotdash-client`, `dotdash-acme-dns` or a cover app's. Once a
machine pins both, a manager that signs with minisign alone, such as one
restored from before, can't send it documents.

### Hybrid age keys

A recovery kit the manager generates, and the identity of an authority it
makes, are hybrid age keys (`age1pq1…`): they open with age 1.3 or later. A
machine the manager installs with a hybrid kit keeps its secrets on hybrid keys
too. One installed before keeps its X25519 keys and its recovery key: **Take
over again** prints the command that plans its move,
`sudo morzer --product <product> secret recipients migrate --to hybrid --recovery age1pq1… --dry-run`.

## What a recording reaches

"Harvest now, decrypt later" means recording traffic today and opening it once
a quantum computer exists. Here is what a recording of each leg would give up
then:

- **VLESS legs** (every device leg but Hysteria2 and OpenFlux, and a relay's
  legs onward): nothing while `vless_seed` stays secret. The outer layer may
  open, but VLESS Encryption's ML-KEM-768 holds.
- **Hysteria2:** it has no inner layer, so the QUIC handshake decides.
  `X25519MLKEM768`, Go's default, holds, but the device's app has to offer it
  too. A classical handshake opens, and the traffic with it.
- **OpenFlux:** the carrier's DTLS 1.2 opens. Under it, the channel's key still
  holds. There's no forward secrecy, though: whoever later gets a device's
  link, which holds the key, opens every session recorded.
- **WireGuard upstreams:** X25519 opens, and the traffic with it, unless the
  line sets a `presharedkey`, which an attacker would also need.
- **OpenVPN upstreams:** whatever the provider's configuration negotiates.
- **Plaintext upstreams** (`socks5://`, `http://`) and **a client machine's
  LAN proxy:** these need no recording. Anyone on the path can read them today,
  passwords included. Plaintext upstreams are there for providers that offer
  nothing else. Use `socks5+tls://` or `https://` where yours does
  ([Upstreams](../guides/upstreams.md)).

Past the exit, traffic is only as protected as each app makes it.

The keys can be recorded too. `vless_seed` travels in each server's desired
state. It also sits in the server's secrets and backups, and in the recovery
kit, which every snapshot in the bucket carries. Each is encrypted with age:
to [hybrid keys](#hybrid-age-keys) where the kit and the machine's keys are
hybrid, else to X25519 keys. If a quantum computer opens a kept X25519 copy of
any of them, the attacker gets the seed, and with it every recording of VLESS
traffic.
