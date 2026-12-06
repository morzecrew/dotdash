# Secrets

The server's secrets. `init` generates every one marked so; `upstreams` is
yours to set. Set a secret with `sudo morzer secret set <name>`, edit it
with `sudo morzer secret edit <name>`, and replace a generated one with
`sudo morzer secret rotate <name>`. After a rotation that changes links,
resend them, or let subscriptions pick it up.

| Secret | Generated | |
| --- | --- | --- |
| `upstreams` | no | every way out, one per line, in order ([Upstreams](upstreams.md)); required |
| `vless_clients` | yes | one `<uuid> [name [desktop|mobile]]` line per device ([desktops](devices.md#desktops)) |
| `vless_seed` | yes | ML-KEM-768 seed the VLESS Encryption key pair derives from; rotating it changes every link |
| `reality_key` | yes | REALITY private key (x25519); rotating it changes every link ([Rotating the REALITY key](operations.md#rotating-the-reality-key)) |
| `reality_short_id` | yes | REALITY short id clients present alongside the key; rotating it changes every link |
| `xhttp_path` | yes | secret path Caddy routes to Xray's XHTTP inbound; rotating it changes every link |
| `cdn_xhttp_path` | yes | secret path the [CDNs](cdn.md) in front take to Xray's CDN inbound; this server's own, not shared; rotating it changes the CDN links |
| `subscription_key` | yes | key the subscription URLs derive from; rotating it moves every URL |
| `kcp_seed` | yes | key [mKCP](mkcp.md)'s packets are encrypted under; rotating it changes the mKCP links |
| `hysteria2_key` | yes | what each device's [Hysteria2](hysteria2.md) password derives from, with its id; shared within a group, as the keys; rotating it changes the Hysteria2 links |
| `hysteria2_seed` | yes | what Hysteria2's [own certificate](hysteria2.md#its-own-certificate) derives from, with each server's domain; shared within a group, as the keys; under `hysteria2_cert=own`, rotating it changes the Hysteria2 links |
| `relay_seed` | yes | what each [relay](../relay/install.md)'s id on these servers derives from, with its name and nonce, and the [pseudonyms](../relay/gateway.md#pseudonyms) relays know devices by; shared within a group, as the keys; rotating it revokes every relay of the group, each of which then needs its [`relay-config`](parameters.md#tasks) line again |
| `relays` | no | one line per [relay](../relay/install.md), as its `relay-entry` prints it: `relay/1 <name> <nonce> <host> <site> <public key> <short id> <encryption>`, then `xhttp=<path>`, `kcp=<port>,<header>,<seed>`, `hy2=<port>[,<key>[,<pin>]]`, `cdn=<name>[,<name>]`, `cdnpath=<path>`, `origin=…` and `cdn-only` where the relay has them; deleting a line revokes that relay |
| `reality_key_second` | no | with `reality_second_key`, a second REALITY private key ([Rotating the REALITY key](operations.md#rotating-the-reality-key)) |
| `reality_short_id_second` | no | with `reality_second_key`, the short id that goes with it |
| `acme_dns` | no | with `cert_issuer=acme-dns`, the acme-dns registration as JSON ([Certificates](certificates.md)) |
| `call_token` | no | with the `openflux` profile and `call_provider=tm`, the provider's API token ([Calls made for you](openflux.md#calls-made-for-you)) |

## Moving relays into the secret

This release still reads the `relays` parameter in place of the secret
while the parameter holds a line, one neither blank nor a `#` comment, and
`client-config` warns of it. The next release ignores it. Move its lines on
every server:

```sh
sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays
```

Xray restarts on each step. Relays and devices keep their ids and links,
since the lines are the same. The secret takes `relay/1` lines alone. Under
the [manager](../manager/index.md), its documents move them.
