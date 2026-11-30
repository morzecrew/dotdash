# dotdash-relay 0.22.1

Released with dotdash 0.22.1, with no changes of its own: the release fixes the manager alone. Nothing needs doing before updating from 0.22.0, and `morzer rollback` stays refused, as before: restore the pre-update backup instead. It needs morzer 0.18.0 or later, as 0.22.0 did:

```sh
sudo morzer update --stage
sudo morzer update --to 0.22.1
```
