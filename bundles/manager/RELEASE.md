# dotdash-manager 0.37.0

**Update the manager before your servers.** Servers on 0.37 give relays new device ids, and a manager before 0.37 would keep checking each relay with its canary's old id and mark it burned.

- **A line through the manager names its release** at the Publish that switches it, so its machines stop updating themselves. For a line already through the manager, Publish once.
- **A cover app release that moves its data to a newer generation waits for you**, machine by machine, from dotdash-utils 0.7.0.
- **Cover apps cyberchef, memos and dufs**, and **Checks that warn when your spares share what fails**: one exit, one network or one provider.
- **Security:** new recovery kits and authorities use hybrid age keys (open a kit with age 1.3 or later), and every document is signed with ML-DSA-65 too, which each machine joined from now on pins. **Take over again** a machine joined before to pin it. The manager never looks up a server's own address.

Its image carries morzer 0.26.0. Nothing needs doing before updating from 0.36. Going back from it is a restore, not `morzer rollback`, as for 0.36.

```sh
sudo morzer update --stage
sudo morzer update --to 0.37.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
