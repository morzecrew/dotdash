# dotdash 0.42.0

**Subscriptions keep UDP over a REALITY link on a few connections** in apps that run Xray 26.12.22 or later, which ignores the setting sent until now and would open a connection for each UDP flow. Older Xray works as before. Each device takes it at its next refresh; nothing to set.

This release also brings the client to Windows, and rules that name a program.

Like 0.41, it needs morzer 0.24.0 or later. Its xray image is new, so Xray restarts once. Nothing needs doing before updating from 0.41, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.42.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
