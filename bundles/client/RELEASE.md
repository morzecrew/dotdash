# dotdash-client 0.29.0

Released with dotdash 0.29.0, with no changes of its own: the release changes the server, the relay, the canary and the manager. Nothing needs doing before updating from 0.28, and `morzer rollback` back to 0.28.0 works. It needs morzer 0.18.0 or later, as 0.28 did:

```sh
sudo morzer update --stage
sudo morzer update --to 0.29.0
```
