# Spec 0004 — Subscription authenticity and credential scope

- **Status:** ✅ Complete. Built 2026-12-13, released in v0.37.0: P1 (allowlist), P2 (signing, opt-in) and P3 (relay-scoped ids, #621). The manager's part is spec 0012.
- **Scope:** What a native client accepts from a subscription, and what a
  seized relay holds. Three changes: the client entrypoint accepts only the
  outbound protocols dotdash serves; the server signs each device's Xray
  subscription and a client with a pinned key refuses any body that fails the
  signature; and a device authenticates to relays with a credential derived
  for relays, not with the id that the servers accept. Touches
  platform-images' `subscription.go` and `relays.go`, the server's
  `subscription.sh` and `client-config.sh`, the client manifest and the
  relay docs. Contract changes: a new server secret, a new client parameter,
  and new device ids in relay links. Not in scope: share-link subscriptions
  for third-party apps, which cannot check a signature.
- **Related:** [subscription.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/subscription.go),
  [relays.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/relays.go),
  [subscription.sh](../../../bundles/server/tasks/subscription.sh),
  [client-config.sh](../../../bundles/server/tasks/client-config.sh),
  [relay Caddyfile](../../../bundles/relay/caddy/Caddyfile),
  [relay-groups.md](../../../pages/docs/guides/relay-groups.md), spec 0002

---

## 1. Summary

A native client stops trusting whoever answers its subscription URL. It
accepts only VLESS and Hysteria2 outbounds (and the `dns-out` DNS outbound);
with a pinned key it accepts only a body the group's servers signed for this
device, no older than the last it took. A relay holds relay-only device
credentials, so seizing one no longer hands out ids that work on the servers
directly.

## 2. Motivation

- **A tampered subscription can send traffic around dotdash.** The client
  takes the body's outbounds as they are: subscription.go checks only that
  the body is a JSON object whose `outbounds` each have a `protocol`. Its
  balancers select every tag starting `dotdash-`
  (`"selector": ["dotdash-"]`, leastPing). A body adding
  `{"tag": "dotdash-x", "protocol": "freedom"}` passes `xray run -test`;
  the observatory's probe through it is a direct request, likely the
  fastest, so leastPing would send new connections straight out of the
  device. Under `tun` the kill switch lets Xray's own traffic out, so this
  goes around it. Not reproduced; it follows from the code above.
- **Relays can rewrite bodies.** A device given a relay's subscription URL
  fetches it from the relay's Caddy, which terminates TLS on the relay's
  domain and reverse-proxies to the server through its tunnel
  (relay Caddyfile): it sees the full token and the plaintext body. Relays
  are designed to be seizable (relay-groups.md, "What a seized relay gives
  away").
- **Relays hold the servers' device credentials.** Each relay's device list
  carries every device's raw VLESS id, the same id the servers accept
  directly. Deleting a seized relay's `relays` line cuts the relay off but
  not those ids; only revoking each device does.
- The fetcher also accepts `http://` URLs.

## 3. Current state

- **Token and files.** A device's token is the first 32 hex of
  sha256(`<subscription_key>:<device id>`); `subscription_key` is mounted
  only into the subscription service. Per device, `/srv/sub` holds
  `<token>` (base64 share links), `<token>.apple` and `<token>.json` (the
  full Xray config from `client-config --full`, outbounds plus
  `{"tag": "dns-out", "protocol": "dns"}`). Caddy serves the `.json` to
  `Accept: application/json`, with `Cache-Control: no-store`.
- **Routes.** The server's public route `^/[0-9a-f]{32}(\.json)?$` refuses
  forwarded requests (X-Forwarded-*, Forwarded, Via, CDN-Loop, …). The
  relay's route `^/([0-9a-f]{12})[0-9a-f]{20}(\.json)?$` requires its own
  Host and proxies to `<12 hex>.sub.dotdash.internal` on the server's
  internal listener (`:8085`, reachable only through Xray as a `relay-`
  user).
- **Client fetch.** Up to 16 URLs from `/run/secrets/subscription_url`, in
  order; through the probe port (`socks5h://127.0.0.1:7891`, so through
  dotdash) first, then directly. `Accept: application/json`, no redirects,
  4 MiB cap, 200 only. Structural check, then `xray run -test`; the
  last-good cache is written only after the test passes; a failed fetch
  keeps the running config. No signature.
- **Relay identity.** A relay's id is a UUID from
  sha256(`<relay_seed>:relay:<name>:<nonce>`); the server admits it as
  `relay-<name>`. Device lists (subscription.sh) carry each device's raw id,
  pseudonym sha256(`<relay_seed>:device:<name>`)[:12] and token prefix.
- **Rotation today.** `subscription_key` moves every URL; `relay_seed` or a
  `relays` line revokes relays; REALITY has a second-key window. Pools hide
  entry points but are not an access boundary.

## 4. Goals / Non-goals

**Goals**

- No subscription body can make a native client send traffic outside a
  dotdash link.
- With a pinned key, no relay, CDN or misissued certificate can change,
  swap or roll back a native client's outbounds.
- A seized relay's device list works on no server.

**Non-goals**

- Signing share-link subscriptions: third-party apps cannot verify them.
  The docs say which URLs to give an app when relays are not trusted.
- Making pools an access boundary: a separate decision about who may use
  which entry point.
- Confidentiality of the body from a relay: signing gives integrity; the
  body still names the device's links. Moving a device off relay URLs is
  the operator's choice.

## 5. Design

### 5.1 Outbound allowlist (P1, platform-images)

subscription.go refuses a body, with its outbounds left unapplied and the
running config kept, when any outbound has a protocol other than `vless`
or `hysteria2`, or `dns` with a tag other than `dns-out`. The message:
`subscription: <url>: outbound <n> (<tag>) is <protocol>, which a dotdash
subscription never serves; kept the running config`. It does not depend on
a pin, so it protects every native client from its first update.

### 5.2 Signed subscriptions (P2)

- **Key.** A new server secret `subscription_signing_key`, an Ed25519 seed,
  the same on every server of a group (several-servers.md lists it with
  `subscription_key`). Mounted only into the subscription service.
- **Envelope.** subscription.sh writes `<token>.json` as
  `{"dotdash_subscription": 1, "issued": <unix seconds>, "body": <the Xray
  config>, "sig": "<base64>"}`, the signature over the bytes
  `dotdash-subscription-v1\n<token>\n<issued>\n` followed by the JSON of
  `body` exactly as written. Binding the token stops a body for one device
  being served to another.
- **Verification.** A client with a pinned key accepts a body only if the
  envelope parses, the signature verifies under a pinned key, and `issued`
  is not older than the last accepted body's (kept beside the last-good
  cache). Otherwise: refused, the running config kept, and the reason
  logged. A pinned client refuses an unsigned body. A client with no pin
  accepts an unsigned body or unwraps an envelope without checking it,
  so servers can sign before every client pins.
- **Rotation.** The pin is a list; a second key is added to clients, then
  the servers switch, then the old key is removed.

### 5.3 Relay-scoped device credentials (P3)

A device's id at relays becomes a UUID from
sha256(`<relay_seed>:device-at-relay:<device id>`), computed by
subscription.sh for the device lists and by client-config for relay links.
Relays authenticate devices with it and nothing else changes on the relay.
The servers never admit it. A seized relay's list then works only on relays
of that group, which a new `relay_seed` revokes. Relay links change once,
so devices pick up new relay links at their next subscription refresh
(6 hours by default).

### 5.4 Docs

- relay-groups.md, "What a seized relay gives away": add the subscription
  bodies and tokens of devices that fetch through it, until P2, and its
  devices' ids, until P3 (then: relay-only ids).
- The client guide: what the pin protects, where it comes from, and that
  third-party apps should use a server's URL where relays are not trusted.

## 6. Tests

- Entrypoint unit tests: a body with `freedom`, `blackhole`, `socks` or a
  `dns` outbound tagged `dotdash-x` is refused and the running config kept;
  envelope cases (good, bad signature, other token, older `issued`,
  unsigned with and without a pin).
- Client smoke: a rig subscription with a `freedom` outbound tagged
  `dotdash-x` leaves the client on its previous links.
- Server smoke: `<token>.json` verifies under the group's key.
- Relay smoke: a device's raw id is refused by the relay; its relay-scoped
  id is refused by the server.

## 7. Out of scope

- **Encrypting the body for the device:** integrity is the threat named
  here; confidentiality from relays would need a per-device key.
- **TLS pinning of the fetch:** with a signed body, who serves it no longer
  matters.

## 8. Risks

- A pinned client whose servers lose the signing key keeps its last-good
  config and refuses updates until re-pinned. Accepted: it fails closed, and
  rotation (§5.2) avoids it.
- P3 changes relay links for every device; an app that does not refresh
  its subscription loses relay links until it does.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Allowlist and docs.** §5.1 in platform-images (owner merges), the
  xray pin bumped here, §5.4's relay-groups.md lines. Rows 1, 2, 10.
- **P2 — Signing.** §5.2: server secret, envelope, client verification and
  pin. Rows 3–8.
- **P3 — Relay-scoped ids.** §5.3. Row 9.
