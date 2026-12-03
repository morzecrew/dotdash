# dotdash-client 0.25.0

Nothing needs doing before updating from 0.24, and `morzer rollback` back to it works. It needs morzer 0.17.0 or later, as 0.24 did.

- **A rule line can combine conditions:** `AND,((DOMAIN-SUFFIX,github.com),(DST-PORT,443))` matches only when all of them do, at most one name, one address and one port condition. With it in `proxy_rules` and `DST-PORT,22` in `direct_rules`, GitHub's web goes through dotdash and SSH around it ([Rules](https://morzecrew.github.io/dotdash/latest/client/rules/#several-conditions-at-once)).

```sh
sudo morzer update --stage
sudo morzer update --to 0.25.0
```

### Added

- The client's rules take `AND,((DOMAIN-SUFFIX,github.com),(DST-PORT,443))`, matching only when all its conditions do (one name, one address and one port at most): GitHub's web through dotdash and its SSH around it, say.
