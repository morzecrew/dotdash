# dotdash-manager

Runs a dotdash network from a local service: server groups with their own
keys, devices and exits, and the relays that carry each device to its group.
The service is being rebuilt. For now it sets up, locks and unlocks the store
where it keeps the network sealed under your passphrase, signs you in with a
passkey, or a TOTP code and the passphrase, and while unlocked reads every
machine's facts, judges its canaries' findings, publishes what they change and
renews the documents nearing their expiry. At first run it takes the bucket
and makes (or takes) the authority's key and identity. Machines set up by hand
are taken over, and new ones installed, each by a one-time ticket whose
one-liner pipes a script to the machine over your own ssh and its output back:
`curl … | ssh root@<host> sh | curl --data-binary @- …`. Server groups,
devices, machines, pools and the shared settings are edited in a draft, which
Apply previews (a machine taken over against what it held, so ideally nothing
shows) and Publish sends. Snapshots of the store are kept locally and in the
bucket, each with a recovery kit for the age recipient you set up before the
first publish.

```sh
uv run --locked pytest                          # the tests
(cd web && npm ci && npm run build)             # the web UI, which the service serves at /
uv run dotdash-manager serve --data ./data      # then browse to http://localhost:8470
```

On its first start, the service prints a one-time setup code to its log. It
listens on 127.0.0.1 only, and answers requests for `localhost:8470` only.
Without `web/dist` it serves the API alone; `--web` points it at another
build.

`Dockerfile` builds the image released as `ghcr.io/morzecrew/dotdash/images/manager`:
the service, the built UI, morzer and age. `bundles/manager/compose/compose.yaml`
runs it on the host's network, its data in a volume
(`docker compose -f bundles/manager/compose/compose.yaml up -d`, from the
repository's root), and morzer runs it as the bundle
`ghcr.io/morzecrew/dotdash/manager`, released with the image. The docs' [Run the manager](../../pages/docs/get-started/manager.md) page says
how to run it and everything after.

## The web UI

`web/` is the UI: Vite, React 19, TanStack Router and Query, `@morze/ui` on
Tailwind 4, and `@xyflow/react` with dagre for the topology. Its API types are
generated from the service's OpenAPI, which `scripts/openapi.py` prints from
`create_app` without a server:

```sh
cd web
npm ci
npm run dev           # http://localhost:5173, with /api proxied to the service on :8470
npm run api:types     # after a change to the API: regenerates src/shared/api/schema.d.ts
npm run check         # lint, format, types, unit tests and the build, as CI runs them
npm run test:e2e      # builds, then the browser smoke against a real service
```

**`npm run dev`.** The service answers `Host: localhost:8470` alone, and
refuses anything but a GET whose `Origin` isn't `http://localhost:8470`. Vite's
proxy sends it both as its own page would (`API_URL` points it at another
port). The session cookies are the service's own, as `localhost` cookies are
shared across ports. Passkeys are the exception: the browser signs the page's
own origin into each one, and the service takes only `http://localhost:8470`.
In `npm run dev`, sign in with TOTP and the passphrase; to work on passkeys,
use the build the service serves, kept current with `npm run build -- --watch`.

**The browser smoke** runs three specs against the real service, each on a
spare port with a data directory of its own, its setup code read from its log,
and Chromium's virtual WebAuthn authenticator for the passkey:

- `e2e/smoke.spec.ts`: setup, a passkey, Lock, Unlock, sign-in with the
  passkey, Machines and Topology, then a recovery kit to a new identity, a
  network setting, a group and a device, and Apply, which waits for an
  authority.
- `e2e/first-run.spec.ts`: Getting started (a `file://` bucket and its test,
  the authority, the recovery kit), a takeover ticket's one-liner, whose script
  curl fetches once, then a snapshot restored into a second service.
- `e2e/publish.spec.ts`: `e2e/seeded.py` in place of the service's own
  entrypoint, setup sealing the network the API tests publish with a fake
  morzer behind it: it adds a device, publishes and shows the device's links.

The service runs `e2e/bin/morzer` in place of morzer, an empty fleet on any
target. Each spec fails on anything the service's CSP refuses. They need
`age-keygen`, and `npx playwright install chromium` once. If your shell sets
`http_proxy`, set `NO_PROXY=localhost,127.0.0.1` too.

The service's CSP is `default-src 'self'`: the UI has no inline script or
style and loads nothing from elsewhere (its font ships with `@morze/ui`, and
`vite build` inlines no asset as a `data:` URL). React's `style` props and the
kit's are CSSOM writes, which the CSP allows. Two parts of Radix write
`<style>` elements: its Select, which the UI doesn't use (native selects
instead), and its modals' scroll lock, which `vite.config.ts` aliases to
`src/shared/ui/scrollLock.ts`, the same lock by an attribute that
`src/app/styles.css` styles.
