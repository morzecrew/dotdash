# dotdash-relay 0.34.0

**It needs morzer 0.24.0 or later: run `sudo morzer self-update` first**, which brings 0.25.0. Its fleet publish then runs the facts task only once the facts are 15 minutes old, so a relay reporting each minute runs about a hundred task operations a day, not 1,440. Nothing else needs doing before updating from 0.33, and `morzer rollback` back to it works.

A machine joined before this release keeps every attestation, here and on its backup targets, and the manager's check says so. Bound both, as joining now does:

```sh
sudo morzer config set retention.attestations=500 retention.attestations_remote=500
```

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.34.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
