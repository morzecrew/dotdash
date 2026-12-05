# dotdash 0.28.0

Update the manager first: it carries morzer 0.22.0, and a machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read. Nothing needs doing on a server before updating from 0.27, and `morzer rollback` back to 0.27.0 works: it drops `cdn_names`, and refuses a document setting it until the manager reads its row at 0.27. It needs morzer 0.18.0 or later, as 0.27 did.

Before you publish to a server of 0.28, rename in the manager any CDN whose name says too much: every device's app shows it.

- **Links through a named CDN carry its name,** `r1 · edge a` for `r1 · cdn 2`, through a relay's CDNs and the server's own, from the new `cdn_names`, which the manager sets once it reads the server at 0.28. An unnamed CDN keeps its number, and the client's `cdn=skip` still finds every CDN link.
- **Its own CDNs are checked:** its facts carry its CDN path, and the manager puts its CDNs on its canary's line, so the canary reads each through as devices' links go. By hand, add `cdn=<host>,… cdnpath=<the facts' cdn_path>` to that line in the canary's `targets`.

```sh
sudo morzer update --stage
sudo morzer update --to 0.28.0
```

### Added

- Devices' links through a named CDN are titled by its name, `r1 · edge a` for `r1 · cdn 2`, on a relay's CDNs and a server's own, from the server's new `cdn_names`, which the manager sets. Every device's app shows it, so pick a name that says nothing of the provider or the account. An unnamed CDN keeps its number.

- A canary checks a server's own CDNs as it does a relay's, through the CDN as devices' links go: the server's facts carry its CDN path, and the manager puts its CDNs on the server's canary line. By hand, add `cdn=<host>,… cdnpath=<the facts' cdn_path>` to that line in the canary's `targets`.

### Changed

- The manager's image and `bootstrap.sh` carry morzer 0.22.0. A machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read, and that manager won't publish to it, so update the manager before any machine.
