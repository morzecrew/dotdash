# dotdash-client 0.24.0

Nothing needs doing before updating from 0.23, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.23 did.

- **Its subscription secret takes several URLs,** one a line, as `client-config` and the manager's Links now print them: each fetch takes the first that answers. One URL, as before, works unchanged.

```sh
sudo morzer update --stage
sudo morzer update --to 0.24.0
```
