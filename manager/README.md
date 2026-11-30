# dotdash-manager

Runs a dotdash network from a local service: server groups with their own
keys, devices and exits, and the relays that carry each device to its group.
The service is being rebuilt. For now it sets up, locks and unlocks the store
where it keeps the network sealed under your passphrase, signs you in with a
passkey, or a TOTP code and the passphrase, and while unlocked reads every
machine's facts, judges its canaries' findings, publishes what they change and
renews the documents nearing their expiry. Server groups, devices, pools and
the shared settings are edited in a draft, which Apply previews and Publish
sends. Snapshots of the store are kept locally and in the bucket, each with a
recovery kit for the age recipient you set up before the first publish.

```sh
uv run --locked pytest                          # the tests
(cd web && npm ci && npm run build)             # the web UI, which the service serves at /
uv run dotdash-manager serve --data ./data      # then browse to http://localhost:8470
```

On its first start, the service prints a one-time setup code to its log. It
listens on 127.0.0.1 only, and answers requests for `localhost:8470` only.
Without `web/dist` it serves the API alone; `--web` points it at another
build.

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

**The browser smoke** (`e2e/smoke.spec.ts`) starts `dotdash-manager serve` on a
spare port with a data directory of its own, reads the setup code from its log,
and drives Chromium with its virtual WebAuthn authenticator: setup, a passkey,
Lock, Unlock, sign-in with the passkey, Machines and Topology. It fails on
anything the service's CSP refuses. Run `npx playwright install chromium` once.
If your shell sets `http_proxy`, set `NO_PROXY=localhost,127.0.0.1` too.

The service's CSP is `default-src 'self'`: the UI has no inline script or
style and loads nothing from elsewhere (its font ships with `@morze/ui`, and
`vite build` inlines no asset as a `data:` URL). React's `style` props and the
kit's are CSSOM writes, which the CSP allows. A modal's scroll lock is the one
`<style>` element Radix writes; the CSP refuses it, and a rule in
`src/app/styles.css` stands in.
