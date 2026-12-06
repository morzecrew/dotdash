# Releases and CI

[bundle-ci](https://github.com/morzecrew/bundle-ci) builds, signs and
smoke-tests every pull request and push. The [changelog](changelog.md) lists
each release's changes.

## Tags

Bundles are `ghcr.io/morzecrew/dotdash/<bundle>`, where `<bundle>` is
`server`, `relay`, `client`, `canary` or `manager`.

| Tag | Published on |
| --- | --- |
| `:stable` | the newest `vX.Y.Z` tag |
| `:X.Y.Z` | each `vX.Y.Z` tag |
| `:main` | every push to `main`, may be broken |

A `vX.Y.Z` tag also publishes a GitHub release and the manager's image.
[Signing keys](../index.md#releases) lists the keys.

Verify a bundle's build provenance:

```sh
gh attestation verify oci://ghcr.io/morzecrew/dotdash/server:<version> --owner morzecrew
```

## Checks

Check a bundle change with
`morzer release verify ./bundles/server --render-check`. A weekly benchmark of
REALITY and XHTTP under added latency and loss never gates.

## Documentation

The site is [Zensical](https://zensical.org) with
[mike](https://github.com/squidfunk/mike) versions on `gh-pages`. Pushes to
`main` under `pages/` publish `dev`. A `vX.Y.Z` tag publishes `X.Y`, and the
newest minor becomes `latest`.

```sh
cd pages && uv run zensical serve    # http://localhost:8047
```

Diagrams are [d2](https://d2lang.com) sources in `pages/diagrams`. The build
doesn't run d2. After changing one, run `pages/diagrams/render.sh` and commit
the SVGs.
