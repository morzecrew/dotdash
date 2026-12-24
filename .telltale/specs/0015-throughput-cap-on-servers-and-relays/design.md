# Spec 0015 — Throughput cap on servers and relays

- **Status:** ✅ Complete. P1 (the shaper profile in the server and relay bundles) built 2026-12-20 in #684; released in v0.41.0.
- **Scope:** An opt-in cap on everything a server or relay sends out through
  its uplink, set by the operator in Mbit/s, so one device's long download
  can't fill a small machine's CPU and slow every other device. A new
  `shaper` profile and `shaper_rate` parameter in the server and relay
  bundles, a `shaper` service in the host's network namespace that holds
  `NET_ADMIN` alone, its script, smoke checks, and the parameter docs.
  No contract change: nothing changes until an operator turns the profile
  on. Out of scope: per-device rates, shaping what arrives, the manager,
  canaries and clients, host networking for Xray and Caddy, and choosing
  the rate automatically.
- **Related:** [`bundles/server/manifest.yaml`](../../../bundles/server/manifest.yaml),
  [`bundles/relay/manifest.yaml`](../../../bundles/relay/manifest.yaml),
  [`bundles/client/compose/compose.yaml`](../../../bundles/client/compose/compose.yaml)
  (the `killswitch` service, the one host-network service dotdash runs today),
  [`bundles/client/killswitch/killswitch.sh`](../../../bundles/client/killswitch/killswitch.sh),
  [`pages/docs/operate/monitoring.md`](../../../pages/docs/operate/monitoring.md)
  (the CPU card and its ⚠), spec 0014 (the CPU readings).

---

## 1. Summary

An operator who sees a machine's CPU fill under one heavy device turns on
the `shaper` profile with `shaper_rate` a little under what the machine
carries at full CPU. A small service then puts an HTB class at that rate,
with fq_codel under it, as the root queue of each device a default route
leaves by. The machine never sends faster than the rate, so its CPU keeps
room, and the queue that builds sits in fq_codel, which serves each flow in
turn and keeps a click's packets ahead of a bulk download's. Turning the
profile off removes the queue and the kernel's default comes back.

## 2. Motivation

A relay with one vCPU carried one device's 45 GB download at full speed.
Its CPU sat at 0 % idle (22 % of it the kernel's network work, steal about
5 %), and every device through it slowed: pages, links, both legs. The
network card's offloads were on, so nothing was wasted there; the CPU was
simply full. While a machine's CPU is full every packet waits for it, and
no setting makes the CPU faster. What can change is who waits: below the
CPU's limit, a shaper decides the order, and fq_codel's order lets a click
through while a download queues.

The cure for a small machine that is always full is a larger one (the CPU
card's ⚠ already says so). The cap is for a machine that is fine most of
the day and full when one device pulls as fast as it can.

## 3. Current state

- dotdash sets no queueing discipline on servers or relays. The uplink keeps
  the kernel's default root: `mq` over per-queue children on a multi-queue
  card, otherwise `net.core.default_qdisc` (usually `fq_codel`, sometimes
  `fq` or `pfifo_fast`). Under a full CPU, that queue is rarely the one
  that fills.
- Everything a server or relay sends leaves through Docker's bridge and its
  NAT onto the uplink: Xray's and the gate's connections, Caddy's (the site
  leg, subscriptions, ACME), cover apps, and the host's own (SSH, morzer's
  sync). Each container's TCP settings (`tcp_congestion`, `tcp_notsent_lowat`,
  `tcp_mtu_probing`) live in its own namespace
  ([`bundles/server/compose/compose.yaml`](../../../bundles/server/compose/compose.yaml),
  `gate.sysctls`; [`bundles/relay/compose/compose.yaml`](../../../bundles/relay/compose/compose.yaml),
  `xray.sysctls`).
- The one service dotdash runs in a host's network namespace is the client's
  kill switch: `network_mode: host`, `user: "0:0"`, `read_only`,
  `cap_drop: [ALL]`, `cap_add: [NET_ADMIN]`, `no-new-privileges`,
  `pids_limit: 32`, `mem_limit: 32m`, a script mounted read-only from the
  release. It runs on the OpenVPN image, whose Alpine `iproute2` carries
  `ip` and `tc`. The server bundle already pins that image for its
  `openvpn` profile; the relay bundle pins no such image.
- Server and relay profiles are compose files listed under `profiles:` in
  each manifest (the server's `xdns`, `xhttp-reality`, `openvpn`, `warm`;
  the relay's `mkcp` among others).
- `hysteria2_up` is unrelated: it is the rate Hysteria2 sends each device at,
  regardless of loss, for devices that ask for it. It limits nothing else.
- Spec 0014 gives the manager each machine's CPU busy, softirq and steal,
  and marks the CPU card ⚠ at busy ≥ 90 % or steal ≥ 10 %.

## 4. Goals / Non-goals

**Goals**

- One switch and one number per machine, on servers and relays alike.
- A cap that costs no measurable CPU while traffic is under it.
- Back to the kernel's default, exactly, when the switch is off.
- Never touch a queue another tool on the machine set.
- The new service holds no power beyond `NET_ADMIN`, and exists only on a
  machine whose operator turned the profile on.

**Non-goals**

- A rate per device. Xray has no per-user bandwidth limit, and an IP-level
  rate per device can't see devices behind a relay or a CDN.
- Shaping what arrives. A server or relay sends on what it receives, so
  capping what leaves caps both directions of a device's traffic; shaping
  ingress needs an `ifb` device and a kernel module.
- The manager. Operators set the profile and rate with morzer, as they set
  `tcp_congestion`; the manager keeps parameters it doesn't own.
- Canaries and clients: neither forwards anyone's traffic.
- Host networking for Xray and Caddy: a separate, larger change.
- A rate chosen for the operator. The machine's capacity depends on its CPU,
  its transport mix and its provider; the docs say how to read it.

## 5. Design

### 5.1 Profile and parameter

Both manifests gain a `shaper` profile, listing `compose/shaper.yaml`, and
an integer parameter:

```yaml
shaper_rate:
  type: int
  default: 0
  description: "Mbit/s this machine sends out at most, under the shaper profile, on each device a default route leaves by: everything it sends, devices' traffic both ways, cover apps and the host's own. Set it a little under what the machine carries with its CPU full (the CPU card at 90 % busy or more), or under the plan's port speed if that is lower; 0 with the profile on fails the apply"
  services: [shaper]
```

Under the profile, a `shaper_rate` of 0 or less makes the service exit at
start with `shaper_rate is 0: set the Mbit/s this machine may send, or turn
the shaper profile off`, so the apply fails and morzer rolls back.

### 5.2 The service

`compose/shaper.yaml` in each bundle:

- `image:` the OpenVPN image, pinned as the server already pins it; the
  relay's manifest gains the same pin.
- `network_mode: host`, `user: "0:0"`, `read_only: true`,
  `cap_drop: [ALL]`, `cap_add: [NET_ADMIN]`,
  `security_opt: ["no-new-privileges:true"]`, `pids_limit: 32`,
  `mem_limit: 32m`, `restart: unless-stopped`, the `local` log driver at
  1 MB × 2, as the client's kill switch.
- `entrypoint: ["sh", "/shaper/shaper.sh"]`, the script mounted read-only
  from the release (`shaper/shaper.sh`), the rate in its environment.
- A tmpfs at `/run` for its health file; the compose healthcheck passes
  while `/run/healthy` exists.

The script, every 10 seconds:

1. Lists the devices of the IPv4 and IPv6 default routes (`ip -4 route show
   default`, `ip -6 route show default`), each once.
2. For each, reads the root qdisc (`tc qdisc show dev X root`):
   - handle `5e7a:` and class `5e7a:1` at the rate: nothing to do;
   - handle `5e7a:` at another rate, or a kernel default (`mq`,
     `pfifo_fast`, `fq_codel`, `fq`): replace it with
     ```sh
     tc qdisc replace dev X root handle 5e7a: htb default 1
     tc class replace dev X parent 5e7a: classid 5e7a:1 htb rate ${R}mbit ceil ${R}mbit
     tc qdisc replace dev X parent 5e7a:1 handle 5e7b: fq_codel
     ```
   - anything else (an operator's own shaping): leave it, and log
     `X has a root qdisc of its own (<kind>): the shaper leaves it`.
3. Writes `/run/healthy` when every listed device carries `5e7a:` at the
   rate, and removes it otherwise.

On `SIGTERM` (the profile off, the service stopped, an update) it deletes
the root qdisc of every device whose root handle is `5e7a:`, and only
those, so the kernel's default returns. A service killed without
`SIGTERM` leaves its queue in place until the next start (which keeps it at
the rate, or removes it on stop) or a reboot.

A kernel without `sch_htb` or `sch_fq_codel` fails the `tc` call; the
service logs `tc` refused, stays unhealthy, and the apply rolls back, as
`tcp_congestion=bbr` does on a kernel without `tcp_bbr`.

### 5.3 Fairness

Under the cap, fq_codel's own hashing serves each flow in turn: a device
with one download and another with a page load get one share each, and a
sparse flow (a keystroke over SSH, a click) goes ahead of a bulk one. A
device with many parallel flows gets as many shares (row 3).

### 5.4 What it shapes

Everything leaving by the listed devices: devices' downloads (sent to them)
and uploads (sent on to the server or the internet), the site leg, cover
apps, ACME, morzer's sync and SSH. Traffic between containers on the same
machine never reaches the uplink and isn't shaped.

### 5.5 Alternatives considered

- **cake with `dual-dsthost`** (fair per destination host, then per flow):
  costs the CPU the cap is there to save, on exactly the machines that are
  short of it.
- **Shaping inside Xray's and Caddy's namespaces** from sidecars sharing
  them: no host privilege, but two caps that don't add up to one, and cover
  apps and the host's own traffic outside both.
- **An always-on service that idles at rate 0:** a privileged host container
  on every machine, including all that never shape.
- **Shaping ingress through `ifb`:** needs a kernel module and a second
  queue, for traffic the egress cap already limits.
- **Hysteria2's Brutal rate (`hysteria2_up`):** a send rate per device on
  one transport, not a limit.

## 6. Tests

On GitHub's runners, in the server and relay smokes (never on a developer's
machine: the shaper changes the host's queue):

1. Under the profile at a rate R, the runner's default-route device has
   root `htb` handle `5e7a:`, class `5e7a:1` at R mbit, fq_codel under it,
   and the service is healthy.
2. The class's sent-bytes counter grows after the rig sends something out
   through the uplink.
3. With the profile off again, the root qdisc is the one the runner had
   before.
4. Rate 0 under the profile: the apply fails and morzer rolls back.
5. A root qdisc of another kind set first (`tbf`): the service leaves it in
   place and stays unhealthy.

## 7. Docs

- [`pages/docs/reference/server-parameters.md`](../../../pages/docs/reference/server-parameters.md)
  and [`pages/docs/reference/relay.md`](../../../pages/docs/reference/relay.md):
  the `shaper` profile and `shaper_rate`.
- [`pages/docs/operate/monitoring.md`](../../../pages/docs/operate/monitoring.md),
  beside the CPU card's ⚠: "Cap what one device can take", how to read the
  rate (the machine's send rate while the CPU card reads 90 % or more), set
  `shaper_rate` to about 90 % of it or of the plan's port speed, whichever
  is lower, and the commands to turn it on and off.
- A changelog entry.

## 8. Out of scope

See the non-goals. A manager field for the profile and rate can follow if
operators ask for it; until then morzer's `config set` is the way.

## 9. Risks

- **A rate set too low** caps every device at it. The docs give the rule
  above, and the profile comes off in one command.
- **One transmit lock:** an `mq` root becomes a single HTB queue. At the
  rates a small machine carries this costs nothing measurable.
- **A privileged host container** while the profile is on, with the kill
  switch's powers (`NET_ADMIN` alone): it can change the host's routes and
  queues, not its files or processes.
- **A hard kill leaves the queue**: the next start or a reboot clears it.

## 10. Decisions

The graded rows are in [decisions.yaml](decisions.yaml).

## 11. Phasing

- **P1, bundles:** the profile, parameter, service and script in the server
  and relay bundles, the relay's image pin, the smoke checks, the docs, a
  changelog entry. One phase; it ships in a dotdash release.
