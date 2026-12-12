# Spec 0007 — Link quality policy beyond leastPing

- **Status:** ❌ Rejected — 2026-12-12, from an external review's backlog
- **Scope:** Proposed richer link-quality signals (variance, goodput,
  failures) and a selection policy other than `leastPing`, plus confidence
  states for the manager's observations. Rejected: what users needed from it
  shipped as a pin and a table, Xray offers no stickier balancer, and the
  manager already tells stale readings apart. No contract changes.
- **Related:** [templates/config.json.tmpl](../../../bundles/client/templates/config.json.tmpl),
  [tasks/client-config.sh](../../../bundles/server/tasks/client-config.sh),
  [core/health.py](../../../images/manager/src/dotdash_manager/core/health.py)

---

## 1. Summary

Nothing ships. The native client keeps `leastPing` over a
`burstObservatory` probing every link once a minute with one sample kept.

## 2. Current state

- **Native client.** `"burstObservatory": {"pingConfig": {"interval": "1m",
  "sampling": 1}}` and a `leastPing` balancer (templates/config.json.tmpl).
  Each new connection takes the live link with the lowest last probe time;
  open connections stay on their link until they close.
- **Exported configs** for other Xray apps use `"interval": "30s"`
  (tasks/client-config.sh).
- **Pin and table.** The `link` parameter pins one link, strictly (#601).
  The `links` task prints each link's state and probe time (#602).
- **Manager.** core/health.py already reads a row's `stale` flag and treats
  a stale reading apart from a down one.

## 3. Why rejected

- **Xray's `leastPing` has no tolerance or hysteresis:** it takes the strict
  minimum of the observatory's delays. A sticky policy would mean a new Xray
  strategy, which is out of this project's scope.
- **More samples trade failover for stability:** with `sampling: 3`, a
  link counts as alive while any of its last three probes got through, so a
  dead link keeps getting new connections for up to about three minutes.
  One sample keeps failover near a minute.
- **A user who wants a fixed path pins it** with `link`, and sees the
  candidates with `links`.
- **`leastLoad`** picks at random among the best few, so it changes path
  more often, not less.

## 4. What would reopen it

- Xray gains a balancer setting with a tolerance or a minimum dwell time.
- Users report open sessions or sites suffering from path changes that a pin
  does not solve, for example across links with different exit IPs.

## 5. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).
