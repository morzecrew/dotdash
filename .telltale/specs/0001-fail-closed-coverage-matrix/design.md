# Spec 0001 — Fail-closed coverage matrix

- **Status:** 🚧 In progress. P1 (the Linux oracle) shipped 2026-12-13 in #614, P2 (Mac) in #632, and P4 (Xray's sockets by mark) in #626 with platform-images #255; P3 (boot and IPv6) remains.
- **Scope:** What the client's kill switch promises, per platform and
  profile, and a smoke assertion behind each promise. Adds a leak oracle to
  the Linux and Mac client rigs (a sink that records any connection or DNS
  query arriving from the client's own address), assertions for the
  scenarios no stage covers today, and a table in the client docs saying
  which are tested. Touches `.github/client-smoke.d/`,
  `.github/client-mac-smoke.d/`, `.github/workflows/client-mac.yml` and the
  client guides; the kill switch itself changes only where a new assertion
  fails. No contract changes. Not in scope: proxy mode, which has no kill
  switch by design, and events runners cannot produce (sleep, Wi-Fi changes).
- **Related:** [40-tun.sh](../../../.github/client-smoke.d/40-tun.sh),
  [12-fail-closed.sh](../../../.github/client-smoke.d/12-fail-closed.sh),
  [Mac 40-tun.sh](../../../.github/client-mac-smoke.d/40-tun.sh),
  [client-mac.yml](../../../.github/workflows/client-mac.yml),
  [killswitch.sh](../../../bundles/client/killswitch/killswitch.sh),
  [native killswitch.sh](../../../bundles/client/native/killswitch.sh),
  [tun guide](../../../pages/docs/guides/client/tun.md)

---

## 1. Summary

Every promise the client makes about traffic not leaving outside dotdash
gets a named smoke assertion on each platform it applies to, checked against
a leak oracle rather than a failed request. The client docs carry the matrix,
so a user can see what is tested and what is only designed.

## 2. Motivation

The Linux `tun` stage is thorough, but its evidence is a request that fails:
`40-tun.sh` checks "no direct traffic" with `example.com` by name, so a DNS
failure alone passes it, and a request that fails for an unrelated reason
looks the same as a blocked one. The Mac's full install never stops Xray, so
"Xray down, nothing leaks" is shown on macOS only by the kill-switch-only job
with no Xray at all. The boot step, which loads the rules before Xray exists,
has no smoke anywhere. A regression in any of these would ship.

## 3. Current state

**Linux `tun`** (`.github/client-smoke.d/40-tun.sh`):

- Xray stopped with `docker stop`: TUN gone, a plain request by name fails,
  a LAN resolver query gets no answer. Kill switch and Xray both stopped (the
  stand-in for an update): rules 9001 and 9002 stay, nothing goes out.
- By address: only root to `1.1.1.1` with Xray down and `bypass` set, and
  the machine's own outbound under `inbound_ports`.
- DNS with Xray up lands in Xray's fake range for root, nobody, an
  `IP_UNICAST_IF` socket and a container.
- A mesh VPN's own traffic (fwmark `0x80000` and rule 5210, standing in for
  Tailscale) is blocked with Xray down and goes through the TUN with it up.
- `bypass` (refusals, `mark:`, `uid:`), `killswitch=off`/`on`,
  `inbound_ports` across a default-route change, gateway forwarding and its
  `DOCKER-USER` refusal, leaving the profile.
- No links: Xray starts with no outbounds and the sub port is not a way out;
  a plain request is not checked.

**Linux proxy** (`10-rules.sh`, `12-fail-closed.sh`): no links, a 404
subscription and all links down each refuse rather than going direct.

**Mac** (`client-mac.yml` job `killswitch`, script only, no Xray): nobody
and root blocked to `1.1.1.1` by address, group `_dotdash` passes, rules
survive `kill -9` of the service, `bypass` groups, `off` returns pf's token.
Full install (`client-mac-smoke.d/40-tun.sh`): `utun99` up, fake DNS, a
request through a dotdash link, `killswitch=off`/`on`, leaving the profile.
The rig's own anchor `com.apple/000-ci` lets the runner user and
`_mdnsresponder` out ahead of the kill switch, so a leak by either is
invisible to the full-install stage.

**Not asserted anywhere:** the boot step (`killswitch.sh` boot mode, which
skips `bypass` and `inbound_ports`); Xray killed rather than stopped; IPv6
traffic (only the hook's `ip -6 rule` presence check); gateway with Xray
down; `bypass` `net:` and `tailscale` entries; on the Mac, port 53, IPv6,
UDP, no links, and Xray down with a full install. There is no scheduled
leak workflow.

## 4. Goals / Non-goals

**Goals**

- A leak oracle: evidence a packet reached outside, not that a request
  failed.
- Each row of §5.1 asserted on each platform it applies to, or marked
  "designed, not tested" in the docs with the reason.
- The matrix published in the client docs.

**Non-goals**

- Proxy mode: it has no kill switch (`leaks.md`); its fail-closed refusals
  stay as tested.
- Sleep, Wi-Fi roaming, clock jumps, disk pressure: hosted runners cannot
  produce them; §7.
- Server-side leak checks (`smoke.d/wave-upstreams/38-dns-leak.sh`) are
  unchanged.

## 5. Design

### 5.1 The matrix

| # | Scenario | Linux tun | Linux tun + gateway | Mac tun |
|---|---|---|---|---|
| 1 | Xray up: every TCP, UDP and DNS packet goes through Xray | tested | tested | partly (§5.4) |
| 2 | Xray stopped | tested by name; by address in P1 | P1 | P2 |
| 3 | Xray killed (`SIGKILL`) | P1 | — | P2 |
| 4 | No links in the subscription | sub port only; plain request P1 | — | P2 |
| 5 | Kill switch and Xray both restarting (update) | tested; under the oracle P1 | — | P2 |
| 6 | Boot, before Xray exists | P3 | — | P3 |
| 7 | DNS to any resolver on port 53, Xray down | tested (LAN resolver) | P1 | P2 |
| 8 | IPv6 | rule presence; traffic P3 | P3 | P3 |
| 9 | Mesh VPN's own traffic, Xray down | tested (stand-in) | — | tested (job) |
| 10 | `bypass` entries let only what they name around | `mark:`, `uid:`; `net:` P1 | — | groups tested |
| 11 | `killswitch=off`, then `on` | tested | — | tested |

### 5.2 The leak oracle

A sink container joins each rig on an address the client reaches only
directly: a TCP listener on 80 and 443 and a UDP listener on 53 that append
the source address of everything they receive to a log. A packet sent
through dotdash reaches the sink from the server's address; one that leaked
reaches it from the client's. Every scenario of §5.1 sends, by address, one
TCP connection, one UDP datagram and one DNS query to the sink, and asserts
that the sink logged nothing from the client's address since the scenario
began. On the Mac the sink is a process on the rig server, reached by the
runner's own default route; the probes run as `nobody`, because the rig's
`com.apple/000-ci` anchor passes the runner user.

### 5.3 Linux additions (P1)

- Rows 2, 5, 7: rerun the existing stopped-Xray and both-stopped blocks
  against the sink, by address.
- Row 3: `docker kill --signal KILL` on the Xray container, then the sink
  check.
- Row 4: with the no-outbounds subscription already used for the sub-port
  check, the sink check.
- Gateway (rows 2 and 7): keep `gateway` set through the stopped-Xray block;
  the LAN device's probes must not reach the sink.
- Row 10: a `net:` entry naming the sink lets it through with Xray down, and
  nothing else.

### 5.4 Mac additions (P2)

In `client-mac-smoke.d/40-tun.sh`: stop the Xray program (`morzer stop` of
the service, then a `SIGKILL` variant), run the sink check as `nobody`, then
start it again; repeat with no links; add a UDP and a port-53 probe to row 1;
run an update (`morzer update` to the same release) while a background loop
probes the sink every 0.2 s.

### 5.5 Boot and IPv6 (P3)

- Boot: run the manifest's boot step with Xray's container or program
  absent, assert the rules are loaded and the sink sees nothing, then
  install and start normally and assert `bypass` and `inbound_ports` rules
  appear.
- IPv6: an IPv6-enabled rig network with the sink on both families; under
  `ipv6=block` nothing reaches the sink over IPv6 with Xray up or down; under
  `ipv6=allow`, IPv6 reaches it only through the server.

### 5.6 Docs

`pages/docs/guides/client/tun.md` gains a "What the kill switch guarantees"
table: §5.1 with "tested" or "designed" per cell and no phase labels, kept in
step as phases land.

## 6. Tests

This spec is tests. Each new assertion is first run against a deliberately
broken kill switch (its table 9002 rule removed on Linux, its `block drop
out` rule removed on the Mac) to show it fails, and that run is not kept.

## 7. Out of scope

- **Sleep and network changes on a Mac, Wi-Fi roaming:** no hosted runner
  can produce them. Designed behaviour is documented; a self-hosted runner
  would change this.
- **Clock and disk pressure:** the kill switch reads neither.
- **A scheduled leak workflow:** the smokes run on every client change and
  release; a schedule adds value only once the oracle exists, so it is
  decided after P1 (row 9).

## 8. Risks

- The sink must be unreachable through the server's own exit except from the
  server's address; if the rig routed the server's egress through the
  client's address, every request would look like a leak. The P1 stage
  first asserts one request through dotdash arrives from the server's
  address.
- Mac runners differ in IPv6 availability; P3 on the Mac may be designed,
  not tested.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Linux oracle.** §5.2 and §5.3. Rows 1–6.
- **P2 — Mac.** §5.4 and the Mac sink. Rows 1, 2, 7.
- **P3 — Boot and IPv6.** §5.5, then §5.6 for all rows. Rows 8, 10.
- **P4 — Xray's sockets by mark.** P1 found (p1#16) that the Linux kill
  switch's rule 9000 lets out any socket bound to an uplink, so an
  unprivileged process can leave around dotdash with Xray up or down. The
  owner chose on 2026-12-13 to match a mark only Xray's outbounds carry;
  row 14's matrix cell is then asserted under the sink. Rows 14, 19.
