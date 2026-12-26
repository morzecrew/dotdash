# dotdash 0.43.1

**Nothing changes on a server.** This release fixes the client on a Mac. The Xray image is rebuilt for it, with the same Xray 26.12.22, so Xray restarts once.

Nothing needs doing before updating from 0.43.0, and `morzer rollback` back to it works.

## What 0.43.0 brought

**Xray moves to 26.12.22**, whose fixes include a crash of its XHTTP server and one in mKCP. Xray restarts once. Its log now warns that a few settings dotdash uses are deprecated: they still work, and there is nothing to do.

Like 0.42, it needs morzer 0.24.0 or later. Nothing needs doing before updating from 0.42, and `morzer rollback` back to it works.

```sh
sudo morzer update --stage
sudo morzer update --to 0.43.1
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
