# dotdash-manager 0.26.0

Nothing needs doing before updating from 0.25. **Going back is a restore of the pre-update backup, never `morzer rollback`:** 0.26.0 keeps what 0.25 can't read, such as a renamed machine's folder and the checks you set aside. The bundle needs morzer 0.20.0 or later on its own machine, as 0.25 did, and its image still carries morzer 0.21.0.

A calmer manager, page by page:

- **An Overview to land on:** machines healthy, relays live and burnt, paths getting through, failing checks, what needs you, staged updates and each server group. Until the first Publish, it holds the setup checklist that Getting started was.
- **Machine pages by kind:** its figures as tiles, then **Overview**, **Paths**, **History** and **Document & sync**. History has a card per path, upstream or leg with its trend against the span before; click one to chart it. **Edit settings** moved into **Actions**, as a dialog with side tabs.
- **Checks** list only failures, warnings and unknowns. A warning or an unknown can be dismissed until it changes, until the next release, or for a week; the sidebar counts the rest.
- **Topology** with an inspector: click a machine to light its chain and see its figures. Filter by group, show canaries or upstreams, or find a machine by name.
- **Devices, Pools and Groups** as tabs. **Rename** a device from its row's menu, or a machine from its **Actions**: a machine keeps its folder in the bucket, and a relay's name in its devices' links changes only if you ask, with Publish.
- **Apply** as a review: a checklist of what Publish needs, a card per machine, and after Publish a rollout tracker until every machine has answered.
- **Settings in sections:** General, Updates, Login, Backups, Alerts and Advanced. **Updates** gathers the hold, each kind's release and the machines on each version.
- **Signing in** asks for the passphrase first, then the code in six cells.
- **A machine's history** shows one canary's readings at a time, with a choice where two or more watch it.
- With `front=external`, the bundle no longer requires `https_port` free, which your own front holds.

```sh
sudo morzer update --stage
sudo morzer update --to 0.26.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
