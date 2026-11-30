# dotdash-relay 0.23.0

Released with dotdash 0.23.0, with no changes of its own: the release changes the server and the manager. Nothing needs doing before updating from 0.22, and `morzer rollback` stays refused, as before: restore the pre-update backup instead. It needs morzer 0.18.0 or later, as 0.22 did:

```sh
sudo morzer update --stage
sudo morzer update --to 0.23.0
```
