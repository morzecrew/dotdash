# Spec 0012 — Manager-run subscription signing

- **Status:** 🚧 In progress. P1 (server: facts pin, subscription_issued, managed lists) built 2026-12-13 in #609; P2 (the manager) waits for P1's release.
- **Scope:** The manager runs spec 0004's signed subscriptions for the
  groups it manages. It makes each group's signing key, sends it to the
  group's servers once they and the group's client machines can take it,
  pins each client machine once its servers sign, and gives a group's
  servers one issued time. Touches `images/manager` (keys, render, apply,
  takeover) and, in the server bundle, `tasks/facts.sh`,
  `tasks/subscription.sh` and a new parameter. Contract changes: server
  facts gain `subscription_pin`; the server gains a `subscription_issued`
  parameter. Not in scope: rotating the signing key, and hand-configured
  clients the manager doesn't run.
- **Related:** spec 0004 (rows 3–8 and 15–23, its P2 log),
  `images/manager/src/dotdash_manager/core/keys.py` (SHARED_KEYS, fill),
  `core/render.py` (applied_keys, client documents), `app/apply.py`
  (at_least and the takes_* gates), `core/takeover.py` (OPTIONAL),
  `core/rotate.py` (KEYS), `bundles/server/tasks/facts.sh`

---

## 1. Summary

A group the manager runs signs its devices' configs without the operator
doing anything, and every client machine it runs takes only what that
group signed. The manager waits for both sides: servers sign only once
every client machine of the group can read a signed config, and a client
is pinned only once every server it fetches from signs. All servers of a
group sign with one issued time, so a client failing over between them is
not refused.

## 2. Motivation

- Spec 0004 shipped signing opt-in (its row 16): an operator sets the key on
  every server and the pin on every client by hand. A managed fleet has no
  one doing that, so it stays unsigned.
- Order matters, and an operator can get it wrong. A client pinned before
  its servers sign has no links and fails its apply. A server that signs
  before a client is updated leaves that client without updates (spec 0004
  row 23).
- Each server signs with its own service start time (spec 0004 row 20). A
  client failing over to another server of its group refuses that server's
  configs as older until it signs later.

## 3. Current state

- **Keys.** `SHARED_KEYS` in `core/keys.py` lists each secret a group's
  servers share with its generator; `fill` makes any a group lacks, so a key
  added there reaches every existing group on the next fill. Takeover keeps
  a server's own keys and refuses one lacking a key not in `OPTIONAL`
  (`relay_seed`, `hysteria2_key`, `hysteria2_seed`). Rotation (`core/rotate.py`)
  covers `reality_key` and `reality_short_id`.
- **Readiness.** `applied_keys` in `render.py` marks a server ready once its
  facts' `public_key` matches its group's `reality_key`; client machines get
  subscription URLs from ready servers only.
- **Release gates.** `app/apply.py` gates document fields on a fleet row's
  release (`at_least(version, (0, 28))`, the `takes_*` sets), because an
  older release refuses a document naming a field it doesn't know.
- **Server.** `subscription_signing_key` is an optional server secret
  mounted into the subscription service and client-config, where the facts
  task runs. `tasks/subscription.sh` signs with `issued=$(date +%s)` taken
  once per run. Facts don't report the pin.
- **Client.** `subscription_pin` is a client parameter, from the release
  after 0.36.0 (0.37.0 when it ships). A client document today holds only
  the secrets `subscription_url` and `proxy_password`.

## 4. Goals / Non-goals

**Goals**

- Signing on in every managed group, with no operator step.
- No managed client loses its links or its updates on the way.

**Non-goals**

- Rotating the signing key.
- Hand-configured dotdash clients outside the manager: it can't see their
  release. The docs say to update them first.

## 5. Design

### 5.1 The key

`subscription_signing_key` joins `SHARED_KEYS`, made like the server
bundle's other 32-byte keys (64 hex). `fill` gives every group one, the
existing ones included. Takeover keeps a server's own key as its group's,
and doesn't refuse a server without one.

### 5.2 When servers sign

A server's document carries its group's key, and the group's
`subscription_issued` (5.4), only when two things hold. The server's fleet
row must report 0.37.0 or later. And every client machine the manager runs
in that group must report 0.37.0 or later. Until then the group serves
unsigned configs, and the manager's waiting list names who it waits for.

### 5.3 When a client is pinned

Server facts gain `subscription_pin`: what `xray-entrypoint
subscription-pin` prints for the server's key, or empty with none. A client
machine on 0.37.0 or later gets `subscription_pin` set to its group's pin
once every ready server of its group reports that pin. A client that
fetches through relays is covered too, because a relay passes on its
server's signed config unchanged.

### 5.4 One issued time per group

The server gains a `subscription_issued` parameter, which
`tasks/subscription.sh` signs with when set, and its start time otherwise.
The manager sets it per group (row 5).

## 6. Tests

- Manager unit tests:
  - a new group gets a key, and an existing group gets one on fill;
  - the key and issued are held back while a server or a client machine of
    the group is older than 0.37.0;
  - a client is pinned only once every ready server reports the pin;
  - issued stays put when nothing else in the group's server documents
    changed, and moves forward when something did.
- Server smoke: facts report the pin with a key and empty without one;
  `<url>.json`'s issued is `subscription_issued` when set.
- Takeover tests: a server without the key is taken over; one with a key
  keeps it as its group's.

## 7. Out of scope

- Rotating the signing key, which needs clients to hold both pins first.
- Unpinning a client whose group stops signing: no path removes the key
  from a managed group.

## 8. Risks

- **A server rolled back below 0.37.0** after its group signs refuses the
  document holding the key, and the manager's gate then holds the key back
  from it alone. Pinned clients refuse that server's unsigned configs and
  keep their links.
- **Hand-configured clients** older than 0.37.0 stop taking updates once
  the group signs (spec 0004 row 23). The manager's docs say so.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Server.** Facts report `subscription_pin`; the
  `subscription_issued` parameter, and `subscription.sh` signing with it.
  Rows 3, 5 (the server half).
- **P2 — Manager.** The key in `SHARED_KEYS`, the gates, the pin, issued,
  takeover, and the docs. Rows 1, 2, 4, 5–8. Needs P1 released.
