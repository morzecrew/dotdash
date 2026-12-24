# Spec 0013 — Client routing: sniffing, diagnostics and route-proving tests

- **Status:** ✅ Complete. P1 (sniffing) shipped 2026-12-14 in #650, P2 (diagnostics) in #654, P3 (route-proving tests) in #660; released in v0.37.0. The time rules (rows 1, 7 and 19), #721, released in v0.43.0.
- **Scope:** Three changes to the client's Xray configuration and its tests,
  on Linux and on a Mac. The proxy port learns the name behind an address
  (sniffing, as the tun inbound does), so domain rules match apps that resolve names
  themselves. The client stops logging every destination by default, and a
  `diagnostics` parameter turns the access log back on together with the
  rule group that took each connection. The client smoke tests prove where a
  rule sends a request, not only that the rule was accepted. Touches both
  client templates, the client manifest, the client smoke tests (Linux and
  Mac) and the client docs. Contract changes: one new client parameter
  (`diagnostics`); the access log is off by default (a behaviour change).
  Not in scope: resolving names for IP rules (rejected, §8), the server's
  and relay's logs (already `access: none`), the rule order, the probe and
  subscription ports.
- **Related:** [Linux template](../../../bundles/client/templates/config.json.tmpl),
  [Mac template](../../../bundles/client/templates/darwin/config.json.tmpl),
  [client manifest](../../../bundles/client/manifest.yaml),
  [rules guide](../../../pages/docs/guides/client/rules.md),
  [rules smoke](../../../.github/client-smoke.d/10-rules.sh),
  [geodata smoke](../../../.github/client-smoke.d/17-geodata.sh),
  [fail-closed smoke](../../../.github/client-smoke.d/12-fail-closed.sh),
  spec 0001 (fail-closed matrix).

---

## 1. Summary

A name listed in a GeoSite category of `direct_rules` can still go through
dotdash when the app hands the proxy port an address instead of the name.
The proxy port sniffs HTTP, TLS and QUIC and goes on by the sniffed name,
as the tun inbound does: the name matches its rule, and dotdash resolves it
on the server, not the app's local answer. The access log, on by default
today, is off unless `diagnostics=on`, which also names the matched rule
group in the log. The smoke tests send requests to the names their rules
list and check which way each one went.

## 2. Motivation

- **Domain rules miss address-only requests.** The `proxy` inbound
  (`bundles/client/templates/config.json.tmpl`, tag `proxy`; the Mac
  template's likewise) has no `sniffing`. A SOCKS client that resolves the
  name itself (SOCKS5 without remote DNS) sends an address, and no
  `DOMAIN*` or `GEOSITE` rule of any group matches it: a direct rule's site
  goes through dotdash, a block rule's site is not refused. An HTTP proxy
  request (`CONNECT host:443`) and a SOCKS5 request with the name are
  unaffected. The `tun` inbound already sniffs (`fakedns`, `http`, `tls`,
  `quic`).
- **The client logs every destination.** Both templates set
  `"log": {"loglevel": "warning"}` and no `access`. Xray then writes its
  access log to stdout (`infra/conf/log.go`: an empty `access` is the
  console; only `"none"` turns it off). Every connection is a line such as
  `from 127.0.0.1:50000 accepted tcp:example.org:443 [proxy -> direct]`. On
  Linux that is the container's log (`compose/compose.yaml`: driver `local`,
  3 files of 10 MB); on a Mac, the launchd service's log. A device keeps a
  history of what it visited. The server and relay templates already set
  `"access": "none"`.
- **The log can't say which rule matched.** The access log shows the inbound
  and outbound (`->` a rule's choice, `>>` no rule), not the rule group. Xray
  prints `Hit route rule: [<ruleTag>] so taking detour [<outbound>] for
  [<destination>]` at log level `info`, and only for rules carrying a
  `ruleTag`; none do.
- **The geodata test proves acceptance, not routing.**
  `.github/client-smoke.d/17-geodata.sh` builds a `SMOKETEST` list holding
  `smoke.test`, sets `direct_rules` to `GEOSITE,smoketest`, then fetches
  `www.gstatic.com`, which the list doesn't hold. A list that never matched
  would pass.

## 3. Current state

- Rule order, both templates: the tun DNS rules, `ipv6=block`'s `::/0` to
  `block`, `probe` and `sub` to dotdash, then `block_rules`, `proxy_rules`,
  `direct_rules`, and last `{"network": "tcp,udp"}` to dotdash. With no
  links, what would go to dotdash goes to `block` (12-fail-closed.sh).
- `routing.domainStrategy` is `AsIs`; the rules guide's "IP rules match
  addresses, not names" says so on purpose.
- 10-rules.sh proves a direct rule by stopping the stand-in server
  (`client-rig-server`) and fetching through the proxy port; a block rule by
  a refused fetch; proxy-over-direct the same way.
- Inbounds: `proxy` (SOCKS and HTTP, Xray's socks inbound takes both),
  `probe` (7891), `sub` (7892, tun only), `tun`, `dns-in`.

## 4. Goals / Non-goals

**Goals**

- A domain rule matches an address-only request on the proxy port when the
  traffic names its host (HTTP Host, TLS SNI, QUIC).
- No destination is logged by default; one parameter shows each
  connection's route and rule group.
- The smoke tests fail when a rule is accepted but its traffic takes the
  wrong way.

**Non-goals**

- Matching IP rules against a name's addresses (§8).
- Logging the matched rule's line: Xray knows only the tag.
- Sniffing on `probe`, `sub` or `dns-in`: their routes don't depend on
  names.

## 5. Design

### 5.1 Sniffing on the proxy port

The `proxy` inbound, both templates, gains:

```json
"sniffing": {"enabled": true, "destOverride": ["http", "tls", "quic"]}
```

Under `tun`, `destOverride` also holds `"fakedns"` first: an app on the
host that resolves through the system resolver gets a FakeDNS address and
hands it to the proxy port; Xray swaps a FakeDNS address back to its name.
Without `tun` there is no FakeDNS pool, so `fakedns` is left out.

No `routeOnly`: the sniffed name replaces the address, as on the tun
inbound. The rule matches the name, and the outbound gets the name: dotdash
resolves it on the server, and the direct outbound as it resolves a name an
app gives today. An app that resolved the name locally may have got a
filtered or wrong answer; it no longer matters. A request with no name to
sniff (plain TCP, or a TLS hello without SNI) keeps its address and is
matched by IP rules and the last rule as today.

Rejected: `routeOnly: true`, which picks the rule by the name but connects
to the app's local address. It keeps a filtered local answer, and it
differs from the tun inbound for no gain (chosen by the owner on
2026-12-14).

### 5.2 Diagnostics

A client parameter:

```yaml
diagnostics:
  type: enum
  values: ["off", "on"]
  default: "off"
  description: "on: Xray logs each connection's destination and route, and the rule group that took it (morzer logs). It records what this device visits: turn it off when done"
  services: [xray]
```

- `off`: `"log": {"loglevel": "warning", "access": "none"}`.
- `on`: `"log": {"loglevel": "info"}` (access log to stdout, as today).
- Every routing rule the templates write carries a `ruleTag`, whatever
  `diagnostics` says: `dns` (tun's DNS rules), `ipv6-block`, `probe`,
  `sub`, `block`, `proxy`, `direct`, `default` (the last rule). With
  `diagnostics=on`, `Hit route rule: [direct] so taking detour [direct] for
  [tcp:example.org:443]` then names the group.

### 5.3 Route-proving tests

The client smoke tests check where a request went, by the stand-in server's
presence as 10-rules.sh does, or by the access log under `diagnostics=on`
(§5.2), and fail when a rule is accepted but its traffic takes the wrong
way. Cases:

| Case | Expected |
|---|---|
| A name in a custom GeoSite list, in `direct_rules` | direct |
| The same, in `proxy_rules` | dotdash |
| The same, in `block_rules` | refused |
| In `proxy_rules` and `direct_rules` | dotdash |
| In all three | refused |
| A name in no list | dotdash |
| SOCKS request by address, its TLS naming a host in `direct_rules` | direct |
| SOCKS request by address with no name to sniff | IP rules, else dotdash |
| A direct name with dotdash down | direct still works |
| Any other name with no links | refused (12-fail-closed.sh) |
| `diagnostics` unset | no access-log line |

Names resolve inside the rig (a hosts entry or the rig's resolver), not on
the internet.

## 6. Tests

§5.3's cases on Linux (client smoke). On a Mac (client-mac-smoke), the
template renders and validates (`xray run -test`) with each `diagnostics`
value and the sniffing object, and one SOCKS address-only request with a
TLS name matches a direct rule. Each new assertion is shown failing once
against a broken change (sniffing removed; a `ruleTag` missing; a direct
rule pointing to dotdash) in a run that is not committed.

## 7. Docs

- Rules guide: the proxy port matches names from the traffic as well; when
  a domain rule can't match (no name in the traffic); that an app resolving
  names itself still asks its own resolver first, and SOCKS5 with remote DNS
  (`socks5h`) keeps the lookup inside dotdash; a new "Which way did
  it go" section with `diagnostics=on` and how to read a log line.
- Client reference: the `diagnostics` parameter, its privacy note.
- Changelog: Changed (access log off by default), Added (`diagnostics`),
  Fixed (domain rules on address-only proxy requests).

## 8. Out of scope

- **Resolving names for IP rules** (`domainStrategy` `IPIfNonMatch` or
  `IPOnDemand`): rejected. The last rule, which sends everything else to
  dotdash, matches before `IPIfNonMatch` could look a name up, so it would
  need the fallback redesigned and the fail-closed behaviour proven again.
  `IPOnDemand` looks a name up whenever an IP rule is in the way, adding a
  lookup per new name. A GeoSite list next to a GeoIP rule already covers
  names. What would change this: a list of names that can't be expressed
  as GeoSite.
- **The server's and relay's logs:** already `access: none`, with
  `log_level`.

## 9. Risks

- An app that connects one address while naming another host in its TLS
  (rare) is sent to the named host instead, as under tun today.
- QUIC sniffing reads only an Initial packet with a readable SNI; some
  QUIC traffic stays unnamed and follows IP rules.
- Sniffing waits for the first bytes before routing: a protocol where the
  server speaks first (SMTP, SSH) waits Xray's sniffing timeout before it is
  routed by IP.
- `info` level is noisy: `diagnostics=on` is meant for minutes, not days.

## 10. Unresolved questions

- How the rig resolves the test names (hosts entry or resolver): OPEN.
- Whether the Mac's launchd log is rotated, and by what: to check in P1.

## 11. Decisions

The rows are in `decisions.yaml`.

## 12. Phasing

- **P1 — Sniffing.** §5.1 on both templates, the SOCKS cases of §5.3
  (shown by the stand-in server: a direct name reaches its target with
  dotdash down), and the Mac check. First, as it fixes what users hit.
- **P2 — Diagnostics.** §5.2, its docs and changelog, and its test (no
  access line by default; with `on`, a `Hit route rule` line names the
  group).
- **P3 — Route-proving tests.** The rest of §5.3, using P2's log where the
  stand-in server can't tell.
