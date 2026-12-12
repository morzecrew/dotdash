# Spec 0008 — Transport and egress performance experiments

- **Status:** ❌ Rejected — 2026-12-12; experiments belong to dotdash-lab
- **Scope:** Proposed a backlog of performance experiments: client upload
  congestion control, multiplexing, bulk traffic starving interactive
  requests, upstream warm pools, DNS cache behaviour, and constrained CPUs.
  Rejected as a dotdash spec: experiments run in dotdash-lab, and only a
  decision and its value come back here (AGENTS.md). No contract changes.
- **Related:** [AGENTS.md](../../../AGENTS.md),
  [server compose](../../../bundles/server/compose/compose.yaml),
  [server template](../../../bundles/server/templates/xray.json.tmpl),
  spec 0003 (the CI benchmark)

---

## 1. Summary

Nothing ships here. Settled values stay as the code states them; open
questions go to the lab's own backlog.

## 2. Current state

Values already decided, as the code holds them:

- **Congestion control:** servers and relays send on BBR, set per container
  by `tcp_congestion` (default `bbr`).
- **DNS:** the server's Xray DNS has `"serveStale": true,
  "serveExpiredTTL": 86400`.
- **Warm upstream connections:** the server's `warm` profile
  (`compose/warm.yaml`, image `proxy-warm`).

## 3. Why rejected

- AGENTS.md keeps dotdash-lab's captures, scores and spec numbers out of
  `.telltale/` and commits here. An experiment spec would have to carry them.
- Several items are already decided (the values above). Re-running them
  without a changed hypothesis would repeat work.
- Regression measurement in CI is spec 0003, which needs no lab material.

## 4. What would reopen it

A lab result that changes a default: it arrives as a dotdash change stating
the new value, with no lab reference.

## 5. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).
