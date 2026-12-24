# dotdash-manager 0.42.0

**A machine the manager joins now writes less to the bucket.** It reports on `fleet.interval`, every 3 minutes for servers and relays and 5 for the rest, and rewrites a row that would change in nothing but its time at most every 15 minutes. Machines joined before keep their schedule until you change it.

An update that moves a machine's data to a newer generation, from a release that doesn't say which generation it reads, is now a ticket for you. Before, it was drafted to install unattended, which morzer 0.27 and later refuse.

**The manager's snapshots reach the bucket through a SOCKS proxy.** Behind a `socks5://` or `socks5h://` one they failed until now; an `http://` one worked.

It no longer reads a `manager.key` or a snapshot from before 0.25, which every unlock since has written again. To restore an older snapshot, restore it on 0.41 first, then update.

Its image carries morzer 0.29.0. Nothing needs doing before updating from 0.41. Going back from it is a restore, not `morzer rollback`, as for 0.41.

```sh
sudo morzer update --stage
sudo morzer update --to 0.42.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
