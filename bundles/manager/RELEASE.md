# dotdash-manager 0.34.0

- **Its image carries morzer 0.25.0**, which reads every machine on 0.24 or earlier. A machine still on morzer 0.24.0 updates to 0.25.0 before any later morzer, with `sudo morzer self-update --to 0.25.0`, as later releases carry a signature 0.24.0 refuses.
- **Joining or taking over a machine** has it keep 500 attestations, here and on each backup target. The check warns about a machine that keeps every one in either place, which morzer 0.24 reports.
- **Servers, relays and canaries refresh their facts** every 5 minutes, 15 on a relay, while their rows still come each minute: what the manager shows of a line, an exit or a canary reading is at most that old.
- A server's Overview opens its side column on **Exit**, above **Address** and **Cover**.

Nothing needs doing before updating from 0.33. Going back from it is a restore, not `morzer rollback`, as for 0.33.

```sh
sudo morzer update --stage
sudo morzer update --to 0.34.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
