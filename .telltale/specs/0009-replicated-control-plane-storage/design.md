# Spec 0009 — Replicated control-plane storage

- **Status:** ❌ Rejected — 2026-12-12; storage failover is morzer's design
- **Scope:** Proposed replicating or failing over the bucket that holds
  morzer's desired state and machines' facts, so the manager can publish and
  observe while the primary store is down. Rejected as a dotdash spec: the
  store, its signatures and its sync are morzer's, and forwarding does not
  depend on it. No contract changes.
- **Related:** [operate/access.md](../../../pages/docs/operate/access.md),
  [morzer](https://github.com/morzecrew/morzer), [morzer desired state](https://github.com/morzecrew/morzer/blob/main/pages/docs/reference/desired-state.md)

---

## 1. Summary

Nothing ships in dotdash. A storage outage pauses publishing and fresh
facts; machines keep forwarding on the state they applied.

## 2. Current state

- Machines follow desired state that morzer signs (an ML-DSA-65 signature
  beside each document when the authority has an ML-DSA key) and apply it
  locally; they keep the applied state while the bucket is unreachable.
- The manager publishes to and reads facts from the same bucket. A backup
  mirror (#359) copies backups, not the live desired state.

## 3. Why rejected

- Authority, revisions, signatures and storage access are morzer's. A second
  writer or a failover store in dotdash would duplicate them, and a
  dotdash-side design could not keep morzer's single-authority guarantees.
- The data plane does not stop when the store does, so the outage costs
  management operations, not users' traffic.

## 4. What would reopen it

A morzer proposal for store failover or migration, which dotdash's manager
would then adopt as configuration.

## 5. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).
