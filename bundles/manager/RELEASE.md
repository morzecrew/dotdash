# dotdash-manager 0.29.0

**Update the manager first, then the relays, servers and canaries:** a relay of 0.29 needs a domain of its own, and this manager's install ticket asks for one, sets a relay's door names and `cdn_only`, and says of a relay of 0.28 still on a borrowed site that it needs a domain and the update. It reads the new figures servers, relays and canaries of 0.29 report, and works out or assumes the ones older machines don't. The bundle needs morzer 0.20.0 or later on its own machine, as 0.28 did.

**Going back to 0.28 is `morzer rollback`:** 0.29.0 keeps nothing 0.28 can't read. It updates from 0.28.0 or later: an older manager goes to 0.28 first.

- **Where the time goes** splits a canary's round trip on a path into the way to the entry, the relay's leg and the upstream line, and its new connection into setup and the site's round trips, and says what stands out. It opens from any latency in a paths matrix and from **Break down** on a canary's Topology panel.
- **Latency is one round trip:** a canary of 0.29 reports the round trip on a kept connection, about a third of what it read before, so its charts drop from the update. The fresh fetch shows in each latency's tip.
- **A removed CDN host goes for good:** on relays of 0.29 the manager sets `http_origin_host` from their door CDNs and `cdn_only` from their settings, so a host taken out of a door CDN leaves the relay's line, its servers' links and its canaries' checks at once, rather than staying as an unnamed `cdn n`.
- **Relays need a domain:** a relay's install ticket asks for it alone, and a relay of 0.28 on a borrowed site is still followed, its warnings saying what it needs.
- **Machines** has a Through · 24 h column; **Add a server like …** and **Add a relay like …** copy one; **Read facts now** reads every machine's facts at once.
- **Pages:** the CDNs page has the Machines page's toolbar, and a CDN's page is laid out as a machine's. A server's Paths have a row per canary, device traffic is drawn as bars, a relay's legs are named by their server group, and Overview says **Up to date** when every machine runs the newest release.
- **Edits:** a relay's Links settings tick the paths devices get, a machine is renamed from its Settings, adding an update to the draft stays where you were, and write-only secrets are a row with Change… or Set….
- **Checks** warn of a machine that keeps every attestation, once its morzer reports it in its row.
- **Fixed:** a group's paths through count a server's only while its devices reach it; a machine whose row didn't read in a round keeps the last one, rather than Apply showing its documents drop their release; a chart's Latency choice stays, disabled, under Through; Topology counts a group's devices from the roster.

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
