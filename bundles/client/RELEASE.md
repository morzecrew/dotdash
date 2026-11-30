# dotdash-client 0.22.0

Released with dotdash 0.22.0, its one change the Xray image. Nothing needs doing before updating from 0.21.0, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.21.0 did.

- **Its Hysteria2 link changes** once its servers update, as every device's does: it gets the new one at its next subscription refresh.

```sh
sudo morzer update --stage
sudo morzer update --to 0.22.0
```

### Security

- The Xray image's Go programs listen without Multipath TCP by default.
