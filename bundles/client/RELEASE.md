# dotdash-client 0.38.0

**The client fetches its subscription early, once, when a link has been down 3 minutes** and went down since the last fetch. Links a server changed, such as each device's id at relays in 0.37, come back within minutes rather than at the next `subscription_interval`, with no `sudo morzer restart xray`. A link that stays down costs that one fetch.

Like 0.37, it needs morzer 0.26.0 or later. Nothing needs doing before updating from 0.37, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.38.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
