# dotdash-client 0.32.1

Released with dotdash 0.32.1, with no changes of its own: the release fixes the manager. Nothing needs doing before updating from 0.32.0 or 0.31, and `morzer rollback` back to either works. It needs morzer 0.18.0 or later, as 0.32.0 did; `sudo morzer self-update` to 0.23.0 makes its hourly fleet publish lighter:

```sh
sudo morzer update --stage
sudo morzer update --to 0.32.1
```
