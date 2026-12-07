# dotdash-relay 0.31.0

**Nothing needs doing before updating from 0.30,** and `morzer rollback` back to it works: a manager then stops sending `acme_dns`, as 0.30 doesn't report its `cert_issuer`. It needs morzer 0.18.0 or later, as 0.30 did.

- **Its facts carry `cert_issuer` and `cover`:** the manager shows the site's face on its **Cover** card, and finds the machines under an acme-dns parent.
- **`acme_dns` from the manager:** under `cert_issuer=acme-dns`, a manager that follows the acme-dns server sends the parent's registration. A change re-creates Caddy.

```sh
sudo morzer update --stage
sudo morzer update --to 0.31.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
