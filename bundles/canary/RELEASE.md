# dotdash-canary 0.32.0

Released with dotdash 0.32.0, with no changes of its own: the release changes the manager. Nothing needs doing before updating from 0.31, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.31 did; `sudo morzer self-update` to 0.23.0 makes its hourly fleet publish lighter:

```sh
sudo morzer update --stage
sudo morzer update --to 0.32.0
```
