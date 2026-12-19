# dotdash-manager 0.40.0

**Install asks a server's upstreams row by row**, each unfolding into the fields its way out needs, or as lines to paste, and turns on the `warm` and `openvpn` profiles those lines need. **A server or relay can be installed with its certificate over acme-dns**, its parent's registration in the script. A server or relay still under Let's Encrypt over HTTP now gets its parent's acme-dns registration too, so switching it to `cert_issuer=acme-dns` works (it re-creates its Caddy once when the registration first arrives).

Also fixed: a new group's first server gets its document (no empty `vless_clients`), **Take over instead** keeps the group typed, device warnings show on Overview and fit their row, dialogs no longer overlap, and Overview puts at most two groups to a row.

Its image carries morzer 0.26.0. Nothing needs doing before updating from 0.39. Going back from it is a restore, not `morzer rollback`, as for 0.39.

```sh
sudo morzer update --stage
sudo morzer update --to 0.40.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
