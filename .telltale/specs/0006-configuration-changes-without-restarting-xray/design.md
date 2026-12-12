# Spec 0006 — Configuration changes without restarting Xray

- **Status:** ❌ Rejected — 2026-12-12, from an external review's backlog
- **Scope:** Proposed applying a changed client subscription, and a relay's
  device revocations, through Xray's runtime API instead of a restart, to keep
  unaffected sessions open. Rejected: the cheap half already exists, and the
  rest needs a writable API on the client that would let any local process
  route traffic around dotdash. No contract changes.
- **Related:** [subscription.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/subscription.go),
  [gateway_agent.go](https://github.com/morzecrew/platform-images/blob/main/images/xray/entrypoint/gateway_agent.go),
  [templates/config.json.tmpl](../../../bundles/client/templates/config.json.tmpl)

---

## 1. Summary

Nothing ships. The native client keeps restarting Xray when its subscription's
outbounds change, and a relay keeps restarting only to cut a revoked device
that is still connected.

## 2. Current state

- **Client.** The entrypoint fetches the subscription every
  `XRAY_SUBSCRIPTION_INTERVAL` (the client's `subscription_interval`,
  default 3600 s), and restarts Xray only when the result differs and
  `xray run -test` passes it: an unchanged fetch is compared byte for byte
  (`!bytes.Equal(b, subs[name])` in subscription.go) and causes no restart.
  Outbounds change when the operator publishes, which is rare.
- **Relay.** The gateway agent already adds and removes device users and
  replaces routing through Xray's API with no restart, then reads it back. It
  restarts Xray only when a removed device is still connected, because the API
  cannot cut a user's open connections and Hysteria2 keeps taking requests on
  a logged-in one (gateway_agent.go header).
- **Client API.** The client config exposes no Xray API. Its only listener
  besides the proxy, probe and sub ports is the read-only metrics port 7893
  (`links` task).

## 3. Why rejected

- **No-op detection exists**, so routine hourly fetches already keep sessions.
- **A live outbound swap on the client needs HandlerService and
  RoutingService on a listener.** Under `tun` that listener is on the host's
  loopback, where any local process could add a rule to the `direct`
  outbound and send traffic around dotdash without tripping the kill switch,
  since Xray's own connections are allowed out. The saving, keeping sessions
  open across a rare publish, does not pay for that.
- **Targeted revocation on relays** waits on Xray: the API has no call that
  cuts one user's open connections. Restarting is what makes revocation
  prompt, and it happens only when a revoked device is connected.

## 4. What would reopen it

- Xray gains an API call that cuts one user's connections: the relay could
  revoke without a restart. That is a change in platform-images'
  gateway_agent.go alone.
- Xray's API can listen on a Unix socket only root reaches, or the client
  moves to a runtime where no other local process shares its loopback.

## 5. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).
