# dotdash-canary 0.28.0

Released with dotdash 0.28.0, with no changes of its own: a manager of 0.28 puts a server's own CDNs on its line for that server, and it checks them as it does a relay's. Update the manager first: it carries morzer 0.22.0, and a machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read. Nothing needs doing before updating from 0.27, and `morzer rollback` back to 0.27.0 works. It needs morzer 0.17.0 or later, as 0.27 did:

```sh
sudo morzer update --stage
sudo morzer update --to 0.28.0
```
