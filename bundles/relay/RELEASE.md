# dotdash-relay 0.29.0

**Breaking: every relay serves a site of its own, under a domain of its own.** The borrowed site and its `site` parameter are gone. A relay with no domain refuses to update and stays on 0.28 as it is. Before updating one:

1. Point a domain at it (an A record to its address).
2. `sudo morzer config set installation.domains=<the domain>`.
3. Open port 80 to it for Let's Encrypt, or set `cert_issuer=acme-dns` (or `internal` for a machine the internet can't reach).

Then update it. Update the manager to 0.29 first: its install ticket asks for a relay's domain, and it sets the relay's door names and `cdn_only`. It needs morzer 0.18.0 or later, as 0.28 did.

**Going back to 0.28** with `morzer rollback` works for a relay that already had a site of its own, while `own-site` stays in its `installation.profile`: leave it there for now, as 0.29 accepts and ignores it. A relay that came off a borrowed site with this update has no `own-site` in its profile, and its rollback fails and leaves it on 0.29: `sudo morzer config set installation.profile=<its profiles>,own-site` first.

- **Caddy runs on every relay**, with subscriptions through the relay, XHTTP, CDNs and the door, as on a relay with `own-site` before. Its facts always carry its CDN path, and `entry_host` left at `none` takes the domain.
- **`hysteria2` and `http-origin` combine with any profile,** and no longer need `own-site`.
- **A relay that came off a borrowed site has a new line:** the manager gives its servers the new one at the next Publish, or by hand, `relay-entry` on the relay, then that line in each server's `relays` secret.
- **Its facts name the server each group goes through now,** as `picked`, and `task run servers` shows it, so the manager names the leg a device's traffic took.
- **Its door names and `cdn_only` come from the manager** once it reads the relay at 0.29: Publish sets `http_origin_host` to its door CDNs' hosts, each with its path, and `cdn_only` as its settings there say, so a host taken out of a CDN leaves its line at once. On the relay, `config set` of either then needs `--force`.

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.0
```

### Added

- A relay's facts name the server, or relay, each group goes through now, as `picked`, and `task run servers` shows it on the group's line.

### Changed

- Every relay serves a site of its own under its domain, which it now requires, as a server does: Caddy, subscriptions through the relay, XHTTP, CDNs and the door come with any relay. Its facts always carry its CDN path, and `entry_host` left at `none` takes the domain.

- A relay's `hysteria2` and `http-origin` profiles combine with any other, and no longer need `own-site`.

- A relay's `own-site` profile is accepted and ignored, to be removed later. A relay that runs it updates as it is. Keep it in `installation.profile` while you may still roll back to 0.28, which needs it there.

- A relay's manager may set its `http_origin_host` and `cdn_only`: a manager of 0.29 does, from its door CDNs and its settings.

### Removed

- **Breaking:** a relay's borrowed site, the `site` parameter. A relay with no domain refuses to update and stays as it is: point a domain at it, `sudo morzer config set installation.domains=<it>`, then update it, and its servers take its new line, by hand or from the manager.
