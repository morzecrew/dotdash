# Server secrets

The server's secrets. `init` generates those marked yes. Set a secret with
`sudo morzer secret set <name>`, edit it with
`sudo morzer secret edit <name>`, and replace a generated one with
`sudo morzer secret rotate <name>`. After a rotation that changes links,
resend them or let subscriptions pick them up.

| Secret | Generated | | Rotating it |
| --- | --- | --- | --- |
| `upstreams` | no | Every way out, one per line, in order ([Upstreams](../guides/upstreams.md)), and required. | – |
| `vless_clients` | yes | One `<uuid> [name [desktop|mobile]]` line per [device](../guides/devices.md). | – |
| `vless_seed` | yes | ML-KEM-768 seed of the VLESS Encryption key pair. | Changes every link. |
| `reality_key` | yes | REALITY private key, x25519. | Changes every link ([without cutting devices off](../operate/server.md#rotating-the-reality-key)). |
| `reality_short_id` | yes | REALITY short id. | Changes every link. |
| `xhttp_path` | yes | Secret path to Xray's XHTTP inbound. | Changes every link. |
| `cdn_xhttp_path` | yes | Secret path the [CDNs](../guides/cdn.md) in front fetch XHTTP by, this server's own. | Changes the CDN links. |
| `subscription_key` | yes | Key of the subscription URLs. | Moves every URL. |
| `subscription_signing_key` | no | Key each device's Xray config is signed with, Ed25519 and ML-DSA-65 together, 64 hex characters ([Signed subscriptions](../guides/devices.md#signed-subscriptions)). Unset, configs go out unsigned. | Clients that pin the old key refuse the new configs until they pin both. |
| `kcp_seed` | yes | Key of [mKCP](../guides/transports/mkcp.md)'s packets. | Changes the mKCP links. |
| `hysteria2_key` | yes | Key of each device's [Hysteria2](../guides/transports/hysteria2.md) password. | Changes the Hysteria2 links. |
| `hysteria2_seed` | yes | Seed of Hysteria2's [own certificate](../guides/transports/hysteria2.md#its-own-certificate). | Changes the Hysteria2 links under `hysteria2_cert=own`. |
| `relay_seed` | yes | Seed of relay ids, devices' [ids at relays](../guides/relay-groups.md#ids-at-relays) and device [pseudonyms](../guides/relay-groups.md#pseudonyms). | Revokes every relay of the group, and changes devices' links through relays. |
| `relays` | no | One line per [relay](../get-started/relay.md) from its `relay-entry`, and deleting a line revokes that relay. | – |
| `reality_key_second` | no | Second REALITY private key, under `reality_second_key`. | – |
| `reality_short_id_second` | no | The second key's short id. | – |
| `acme_dns` | no | acme-dns registration JSON, under `cert_issuer=acme-dns` ([Certificates](../guides/certificates.md)). A manager following acme-dns sets it. | – |
| `call_token` | no | Provider API token for `call_provider=tm` ([Calls made for you](../guides/transports/openflux.md#calls-made-for-you)). | – |

## Moving relays into the secret

A server up to 0.43 could keep these lines in the `relays` parameter, which later
releases don't read. If `sudo morzer config get relays` prints a line that starts
with `relay/1`, move the lines **before** you update, or the server lets no relay
in:

```sh
sudo morzer config get relays | sudo morzer secret set relays && sudo morzer config unset relays
```
