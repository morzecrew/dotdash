# dotdash-manager 0.31.0

**Nothing needs doing before updating from 0.28 or later, but going back is a restore, not `morzer rollback`:** 0.31 keeps fields 0.30 refuses (acme-dns and cover apps as machines, Through the manager, acme-dns registrations, the CleanIP and ipapi.is keys), so `morzer rollback` is refused and the pre-update backup takes it back. It needs morzer 0.20.0 or later on its own machine, as 0.30 did.

**Servers and relays on 0.31 report their cover and certificate issuer:** the Cover card shows a site's face from them, and an acme-dns parent's registration goes only to machines that report `cert_issuer=acme-dns`.

- **acme-dns as a machine:** take it over or add it on Machines with the kind **Acme DNS** (dotdash-utils 0.4.0 and later), listed under Utilities. The manager gives it its updates, release and register token, asks its API and zone each round, and keeps each parent's registration, sent as `acme_dns` to the servers and relays under it once the parent's CNAME points there.
- **Cover apps:** Machines has a **Cover** column and a machine's page a **Cover** card. **Take over** follows a dotdash-utils cover app installed by hand, **Add a cover app** installs one on a site that serves the bundled page, and the card swaps or uninstalls one. **Checks** warns about a site on the bundled page and about one app behind most sites.
- **Through the manager:** a third choice on each kind's line in Settings, **Updates**: the manager names each new release itself, sent at the kind's hour in waves with auto-apply on, otherwise drafted for Publish.
- **Exits:** with a CleanIP or ipapi.is key under Settings, **Advanced**, a server's **Exit** card shows its purity score, what the address looks like, and each source's word on VPN, proxy, Tor and abuser. With **Upstreams** shown, Topology draws each exit as a node the servers leaving there share.
- **Topology** draws a canary's line where it finds a path blocked or once selected, and its inspector lists the canaries watching a machine as rows.
- **Fixed:** a machine sent a release reads **Updating** from Publish; **Update now** offers each minor's newest patch and moves machines with releases of their own; the Overview's list of what needs you gives each machine's health.

```sh
sudo morzer update --stage
sudo morzer update --to 0.31.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
