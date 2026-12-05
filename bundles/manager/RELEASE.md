# dotdash-manager 0.28.0

**Update the manager first, before any machine:** its image carries morzer 0.22.0, and a machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read and won't publish to. A machine already on morzer 0.22 comes back once this one runs. Then update the servers, for CDN names in their devices' links and their own CDNs checked, then the relays, for a rename reaching their links and their SNI names and door's edge addresses set from their CDNs. The bundle needs morzer 0.20.0 or later on its own machine, as 0.27 did.

**Going back is a restore of the pre-update backup, never `morzer rollback`:** 0.28.0 keeps what 0.27 can't read, such as its CDNs and the slow lines per canary.

**Before you publish to a server of 0.28,** rename any CDN whose name says too much. The first start makes a CDN of every host a relay reports and of each server's CDN hosts, keeping any name you gave one, and servers of 0.28 put a CDN's name in its devices' link titles, which every device's app shows.

CDNs, as the manager's own:

- **Each in front of a relay or a server,** with a kind, HTTPS or a door, its hosts and an optional name, shown wherever its host was. Pause one, move it, or put it whole in a pool. A host new to its relay stays off devices' links until a canary reads it through.
- **A CDNs page,** under Network, failing first, with the hosts relays report that no CDN holds. **Add a CDN** ends on its checklist, commands ready to copy. A CDN's page has its hosts, readings and history, and a Setup card that ticks itself. **Topology** draws them under **Show** › **CDNs**.
- **Servers of 0.28** title the links through a named CDN by its name, and their canaries check the server's own CDNs.
- **Relays of 0.28** take their SNI names from their HTTPS CDNs' hosts and their door's edge addresses from a door CDN's **Edge addresses**, at Publish. A host such a relay reports that no CDN holds leaves its SNI names at the next Publish: Checks warns of it, and **Make it a CDN** keeps it.
- **A CDN reads failing below 80 % through,** in Settings › General, not below 100 %.

And:

- **A rename reaches a relay's links** only on a relay of 0.28 or later. An older one, one cut off since 0.26 included, gets its document again under its old name, and Apply says to update it.
- **Slow lines per canary and target,** in the canary's Settings; Slow path above covers the rest. The Overview's latency tile counts the paths over their own line.
- **Update to …** names the release in the machine's document where it can take one, so Publish installs it within a sync with no command to run.
- **A machine on a newer morzer** says so on its page, in Machines and in Publish, and to update the manager, rather than reading as having no row or as refusing its document.
- **Steadier pages:** a request that never comes back fails after 30 s for a page and 10 minutes for an action, and the UI keeps working when the browser says it is offline.
- **Pages use the whole width,** one dialog shows at a time, and canaries and server groups are picked from dropdowns. A canary's page has no Paths tab: its Overview's table has every path.

```sh
sudo morzer update --stage
sudo morzer update --to 0.28.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
