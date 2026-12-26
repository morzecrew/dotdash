# dotdash-manager 0.43.1

Nothing changes in the manager. This release fixes the client on a Mac, which could hang for up to a minute after a sleep.

Nothing needs doing before updating from 0.43.0. Going back from it is a restore, not `morzer rollback`, as for 0.43.0.

## What 0.43.0 brought

Nothing changes in the manager. This release moves servers, relays, clients and canaries to Xray 26.12.22, keeps a client's clock right under `tun`, and brings rules that name a program to the Linux client.

Nothing needs doing before updating from 0.42. Going back from it is a restore, not `morzer rollback`, as for 0.42.

```sh
sudo morzer update --stage
sudo morzer update --to 0.43.1
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
