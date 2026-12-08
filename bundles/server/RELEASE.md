# dotdash 0.33.0

**Fixed:** after a change to `upstreams`, `upstream_pin` or `ipv6`, the server's facts no longer give the old lines' verdicts: the observatory restarts with the gate. Nothing needs doing before updating from 0.32 or 0.31, and `morzer rollback` back to either works. It needs morzer 0.18.0 or later, as 0.32 did; `sudo morzer self-update` to 0.23.0 makes its hourly fleet publish lighter:

```sh
sudo morzer update --stage
sudo morzer update --to 0.33.0
```
