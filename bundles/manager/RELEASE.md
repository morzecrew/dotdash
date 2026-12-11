# dotdash-manager 0.35.0

- **Machines lists cover apps under Utilities**, beside acme-dns, with their host. The Cover apps tab is gone. Cover apps still show under their server or relay in every other tab.
- An acme-dns machine's page says which zone it answers ACME challenges under, not its document's serial.
- An upstream's latency no longer has a tooltip about the probe before and after 0.29.
- The topology's **Show** menu remembers its layers in the browser.

Nothing needs doing before updating from 0.34. Going back from it is a restore, not `morzer rollback`, as for 0.34.

```sh
sudo morzer update --stage
sudo morzer update --to 0.35.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
