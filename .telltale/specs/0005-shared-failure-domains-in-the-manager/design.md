# Spec 0005 — Shared failure domains in the manager

- **Status:** 🚧 In progress. P1 (the checks) shipped 2026-12-13 in #616; P2 (direct exits kept from lookups) remains.
- **Scope:** Checks in the manager that warn when the network's redundancy
  is only apparent: every server leaving through one exit or one exit
  network, every server or every relay of a group on one provider. Uses data
  the manager already holds (servers' exit facts, CleanIP and ipapi.is
  results, the operator's `provider` labels) and sends no new address to
  any third party. Touches `app/checks.py`, its two callers, the Checks
  page and the monitoring docs. No contract changes. Not in scope: looking
  up servers' and relays' own addresses, CDN and bucket provider modelling.
- **Related:** [app/checks.py](../../../images/manager/src/dotdash_manager/app/checks.py),
  [app/cleanip.py](../../../images/manager/src/dotdash_manager/app/cleanip.py), [app/ipapi.py](../../../images/manager/src/dotdash_manager/app/ipapi.py),
  [core/roster.py](../../../images/manager/src/dotdash_manager/core/roster.py),
  [monitoring.md](../../../pages/docs/operate/monitoring.md)

---

## 1. Summary

Three new checks in the `machines` area: `one-exit`, `one-exit-network`
and `one-provider`. Each names the machines it is about and what would
spread them, and each can be dismissed like any other check.

## 2. Motivation

Spare servers and relays protect against one machine failing, not against
the thing they share failing: one upstream exit, one hosting provider. The
manager already shows a shared exit, but only in the topology: servers on
one exit IPv4 are drawn as one node and the Inspector lists "Also leaving
here". Nothing warns, and nothing compares providers.

## 3. Current state

- **Exit facts.** A server's facts carry `exit {ipv4, flag, score}`;
  `views.exits()` collects the exit addresses, which are the only addresses
  the manager looks up. CleanIP (`IpCheck`: `asn`, `as_name`,
  `country_code`, …) and ipapi.is (`IpapiCheck`: `company`,
  `datacenter_name`, …) results live in memory only, re-read every 6 h,
  on `app.state.ips` and `app.state.ipapi`, and only when the operator set
  their keys.
- **Provider.** `Target.provider` (free text, at most 64 characters) is set
  in the machine form's "Where" fields; only `core/report.py` reads it.
- **Checks.** `Check(key, area, state, title, said, machines, fix, at)`;
  areas are documents, recovery, machines and manager. `checks()`
  assembles them; `GET /checks` and `observe.watch()` call it; dismissal
  is by fingerprint. `covers()` (`cover-variety`) is the model: it warns
  when one app serves most sites and lists those machines. The `mirror`
  check already covers a single bucket.
- **Not known:** servers' and relays' own public addresses and networks.

## 4. Goals / Non-goals

**Goals**

- Warn when every server shares an exit, an exit network, or a provider,
  and when every relay of a group shares a provider.
- No new data collection.

**Non-goals**

- Looking up entry addresses (§5.4).
- Scoring or ranking redundancy: a check says what is shared and stops.

## 5. Design

### 5.1 `one-exit`

Shown when the network has at least two servers with exit facts. Warning
when every one of them reports the same exit IPv4; otherwise ok. `said`:
`Every server leaves through one exit, <ipv4>: when it fails or is blocked,
every link fails with it.` `fix`: give at least one server another
upstream. `machines`: those servers.

### 5.2 `one-exit-network`

Shown when at least two distinct exit IPv4s have an ASN from CleanIP or
ipapi.is. Warning when all share one ASN; `said` names the AS name.
Without either key, or before the first results, the check is absent, not
ok. `checks()` takes the in-memory results as a new argument, passed at
both call sites.

### 5.3 `one-provider`

Compares `provider` labels, trimmed and case-folded, ignoring empty ones.
Warning when at least two servers are labelled and all labels match, or when
at least two relays of one group are labelled and all match; one check row
per finding, keyed by the group for relays. Machines with no label are
listed in `said` as not compared.

### 5.4 No entry-address lookups

The manager does not resolve servers' domains or relays' sites to find
their networks, and never sends an entry address to CleanIP, ipapi.is or
any other service: an entry address that reaches a reputation database can
end up on a block list. Operators label providers instead.

### 5.5 Docs

monitoring.md lists the three checks under the Checks section, with what
each compares and that `one-exit-network` needs a CleanIP or ipapi.is key.

## 6. Tests

Pure-function tests on `checks()` with fixture rosters and observed facts:
one and two exits, shared and distinct ASNs, absent lookup results, labels
differing only in case, unlabelled machines, two relay groups. The
diagnostics export test confirms the new checks export key and state only,
as the others do.

## 7. Out of scope

- **CDN and bucket providers:** the CDN model has no provider field, and the
  bucket has the `mirror` check already.
- **acme-dns as a dependency:** certificates renew through one utility, but
  an outage matters only near renewal; the existing `cert_days` warnings
  cover the consequence.

## 8. Risks

- Shared exits may be deliberate (few clean upstreams serving several
  servers). The check is dismissible, and fires only when *every* server
  shares one.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Checks.** §5.1–§5.5, all rows.
- **P2 — Direct exits.** P1's halt (p1#14) found that a server with a
  `direct` upstreams line reports its own entry address as its exit, which
  the manager sent to CleanIP and ipapi.is. The owner kept row 1 on
  2026-12-13: server facts mark an exit that is a direct line's, and the
  manager never looks such an exit up.
