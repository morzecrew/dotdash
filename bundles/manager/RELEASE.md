# dotdash-manager 0.36.0

**A newly joined server or relay reports every 3 minutes, and a canary, acme-dns or cover app every 5**, not every minute, which eases the load on small machines. A block still shows within about 5 minutes. Machines already joined keep their schedule; to move one to the new one:

```sh
sudo morzer config set fleet.schedule='*-*-* *:0/3:00' sync.interval=2m   # a server or relay
sudo morzer config set fleet.schedule='*-*-* *:0/5:00' sync.interval=5m   # a canary, acme-dns or cover app
```

Nothing needs doing before updating from 0.35. Going back from it is a restore, not `morzer rollback`, as for 0.35.

```sh
sudo morzer update --stage
sudo morzer update --to 0.36.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
