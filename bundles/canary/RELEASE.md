# dotdash-canary 0.33.0

Released with dotdash 0.33.0, with no changes of its own: the release changes the manager and the server. Nothing needs doing before updating from 0.32 or 0.31, and `morzer rollback` back to either works. It needs morzer 0.17.0 or later, as 0.32 did; `sudo morzer self-update` to 0.23.0 makes its hourly fleet publish lighter:

```sh
sudo morzer update --stage
sudo morzer update --to 0.33.0
```
