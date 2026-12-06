# dotdash-manager 0.29.1

**Nothing needs doing before updating from 0.29.0,** and the machines stay as they are: the release changes the manager's pages alone. **Going back is `morzer rollback`,** to 0.29.0 or 0.28, as before. It updates from 0.28.0 or later, and needs morzer 0.20.0 or later on its own machine, as 0.29.0 did.

- **Sign-in, unlock, recovery and setup** take the graphite look of the rest, with neutral buttons and the kit's own fields.
- **Where the time goes** drops the strip of machines over its bars, and a segment too narrow for its label shows its figure alone, or nothing.
- **A CDN's page** reads as a machine's: its Overview is one table of its hosts, each with its share through and every canary's newest reading of it.
- **A machine's CDNs card** reads the same on a relay, server or canary page: each row opens the CDN's page.
- **Checks** sets each area's title on a band of its own, and a verified snapshot's line is shorter.
- **Fixed:** Apply's Deployments sent older ones to an Activity list that does not exist; **Show older** lists the rest of the 100 kept.

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.1
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
