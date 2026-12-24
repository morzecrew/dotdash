# Spec 0014 — Machine load in facts and the manager

- **Status:** ✅ Complete. P1 (facts `load` in server, relay and canary) built 2026-12-17 in #673, P2 (the manager's CPU and Memory on History) in #674; released in v0.39.0.
- **Scope:** Servers, relays and canaries report their host's CPU and memory
  counters in their facts. The manager turns two consecutive reports into
  that window's CPU busy, softirq and steal shares and memory in use. It
  stores them in `history.db` beside the other readings and shows them on
  the machine's Overview and History, on the same time axis as latency and
  share through, so a slowdown can be put next to the load at that moment.
  Touches the three bundles' `tasks/facts.sh`, their smoke checks, the
  manager's observer (`app/observe.py`), its history view
  (`app/views.py`), the machine page's Overview and History in the web app,
  and the facts and monitoring docs. Contract change: one new facts field,
  `load`, which older managers ignore. Out of scope: per-minute samples,
  per-container load, the host's network counters, alerts and Checks, and
  machines with no facts task here (utilities, clients, the manager).
- **Related:** [`bundles/server/tasks/facts.sh`](../../../bundles/server/tasks/facts.sh),
  [`bundles/relay/tasks/facts.sh`](../../../bundles/relay/tasks/facts.sh),
  [`bundles/canary/tasks/facts.sh`](../../../bundles/canary/tasks/facts.sh),
  [`app/observe.py::points`](../../../images/manager/src/dotdash_manager/app/observe.py),
  [`app/views.py::history_name`](../../../images/manager/src/dotdash_manager/app/views.py),
  [`features/machines/Overview.tsx`](../../../images/manager/web/src/features/machines/Overview.tsx),
  [`features/machines/History.tsx`](../../../images/manager/web/src/features/machines/History.tsx),
  [`pages/docs/operate/monitoring.md`](../../../pages/docs/operate/monitoring.md),
  [`pages/docs/operate/server.md`](../../../pages/docs/operate/server.md).

---

## 1. Summary

Each facts run adds a `load` object: the host's cumulative CPU ticks from
`/proc/stat` and its memory from `/proc/meminfo`. The manager records, at
each round where a machine's counters moved, the window's CPU busy, softirq
and steal shares and the memory in use, as `cpu/<machine>`,
`cpu/<machine>/si`, `cpu/<machine>/steal` and `mem/<machine>`. A machine's
Overview gains a CPU card and a Memory card. Its History gains their cards,
and its full charts draw the machine's CPU under them on the same time axis.

## 2. Motivation

An operator saw every path through a relay slow down at once while one
device downloaded about 45 GB: both legs to its servers went from about
50 ms to 207 ms and 834 ms, and the canary's paths rose with them. The
manager showed the latency and nothing that explained it. Over SSH, the relay
turned out CPU-bound: 1 vCPU, 0% idle, Xray at 45–66% and Caddy at 28–46% of
the core, 22% softirq, 5.6% steal, while it forwarded about 140 Mbit/s each
way. The fix was a bigger machine. The manager already holds that machine's
latency, legs and device traffic over time. One more series, its CPU, would
have shown the cause on the same page, without SSH.

## 3. Current state

- **Facts.** Each bundle's `facts` task prints one JSON object that the machine
  publishes to the authority it follows. The server's runs in the
  `client-config` service, the relay's in `relay-entry`, the canary's in
  `measure` (each `manifest.yaml`, `tasks.facts`). The server's and relay's
  build the object with `printf` pieces and close it with `printf '}\n'`. The
  canary's prints it with one `printf`. None carries anything about the
  host.
- **Cadence.** `published.refresh_every` reruns facts before a fleet publish
  once they are this old: 5m on servers and canaries, 15m on relays
  (`bundles/*/manifest.yaml`). The manager reads facts every observe round
  (`app/observe.py::INTERVAL`, 60 s), so the same facts are read several
  times in a row.
- **Readings.** `app/observe.py::points` turns a round into history keys:
  canaries' readings, servers' upstreams, relays' legs, devices,
  `connected/<machine>` and `traffic/<machine>`. The last of these is
  already a difference between two facts: `moved()` subtracts the
  counters of the facts kept from the round before (`aggregate.Kept`) from
  the new ones, starting from zero when Xray restarted.
- **Names.** `app/views.py::history_name` maps keys to a machine page's series
  names (`leg/<group>/<host>`, `traffic`, …). `HistoryView.series` lists them.
- **Pages.** A machine's Overview has sections of cards: Paths, Legs to its
  servers (on a relay), Devices. Each card shows the latest figure, a
  sparkline, the change from the day before and the number of readings. A
  leg's card is marked ⚠ past the slow line. History has a card per series
  family, and each opens a full chart with Range, Show (Latency, Through)
  and the per-series table (`features/machines/History.tsx`).
- **Checks** (`app/checks.py`) are the fleet's security and recovery posture:
  documents, recovery, machines, manager. Alerts (`core/alerts.py`) cover
  paths, CDNs, legs and rows.

## 4. Goals / Non-goals

**Goals**

- See a machine's CPU and memory over time in the manager, next to its
  latency and share through.
- Tell a full CPU from a provider taking CPU (steal) from the page alone.
- Cost nothing new on the machines: no process, no service, no restart.

**Non-goals**

- Minute-by-minute resolution. A reading is the average over the facts
  window, 5 or 15 minutes. That shows sustained saturation, which is what
  decides a resize. A 2-minute spike averages out.
- Load per container (Xray against Caddy). The facts container can't read
  other containers' cgroups, and the host's total decides a resize.
- The host's network rate. The facts container isn't in the host's network
  namespace. The `device-traffic` profile already gives the bytes devices
  moved.
- A computed correlation. Aligned charts answer "was the CPU full when it
  slowed?" by eye. A coefficient over 15-minute windows would need
  explaining and would mislead.

## 5. Design

### 5.1 Facts: `load`

Each facts task appends, before the closing brace:

```json
"load": {"cores": 1,
         "cpu": {"total": 81234567, "idle": 40123456, "si": 1234567, "steal": 456789},
         "mem": {"total": 1003520, "available": 412345}}
```

- **`cpu`:** from `/proc/stat`'s first line (`cpu  user nice system idle
  iowait irq softirq steal guest guest_nice`), in USER_HZ ticks since boot.
  - `total` is the sum of user through steal (fields 2–9). Guest time is
    already inside user.
  - `idle` is idle plus iowait.
  - `si` is softirq, the kernel's packet handling.
  - `steal` is steal.
- **`cores`:** the number of `cpu<N>` lines.
- **`mem`:** `MemTotal` and `MemAvailable` from `/proc/meminfo`, in kB.
- **Inside a container:** both files describe the whole host under Docker,
  since neither is namespaced. A canary under Docker Desktop reports the
  engine's VM.
- **Failure:** if either file is missing or a value isn't a number, `load` is
  left out and one line goes to stderr: `facts: no load this time`. The rest
  of the facts print as before.
- **How:** one `awk` over both files, the same text in all three tasks. The
  bundles ship apart, so no file is shared.

### 5.2 Manager: readings

In `observe.points`, for each joined server, relay and canary whose new facts
and kept facts (`before[m]`) both carry `load`:

```
dt = new.cpu.total - old.cpu.total
if dt > 0:                      # unchanged facts give 0; a reboot gives < 0
    cpu/<m>        = round(100 * (dt - (new.cpu.idle - old.cpu.idle)) / dt)
    cpu/<m>/si     = round(100 * (new.cpu.si - old.cpu.si) / dt)
    cpu/<m>/steal  = round(100 * (new.cpu.steal - old.cpu.steal) / dt)
    mem/<m>        = round(100 * (1 - new.mem.available / new.mem.total))
```

- **Clamping:** each value is clamped to 0–100.
- **When:** only at rounds where the counters moved. Every other round re-reads
  the same facts and records nothing, so one point stands for one facts
  window.
- **Memory:** recorded at those rounds too, so its points line up with the
  CPU's.
- **Downsampling:** hourly figures after 7 days use the existing code.
- **Names:** `history_name` maps the keys to `cpu`, `cpu/si`, `cpu/steal` and
  `mem` on the machine's page. A rename carries them over like every other
  series.

### 5.3 Manager: Overview and History

- **Overview:** a section **Machine**, after Devices (after Paths on a
  canary). It holds two cards, styled like the others:
  - **CPU:** the latest busy %, its sparkline, the change from the day
    before, `steal N %` and the number of readings in the footer.
  - **Memory:** the latest in-use %, the same way.
- **The mark:** the CPU card is marked ⚠ when its latest busy share is 90 % or
  more, or its latest steal 10 % or more. The mark's tooltip says which:
  - busy: `CPU busy 90 % or more: the machine is at its limit. A bigger
    machine, or lighter paths, lowers it.`
  - steal: `Steal 10 % or more: the provider is taking CPU this machine was
    sold.`
- **No readings:** with no points in range, neither card shows, and nothing
  says why.
- **History:** a **Machine** card per family (CPU with its busy, softirq and
  steal series; Memory) opens a full chart like the others. How a full chart
  of another family shows the CPU beside it is row 9 (§5.4).

### 5.4 Alternatives considered

- **A resident sampler, per minute.** It catches short spikes, but needs a
  process in every bundle (the relays' gateway agent lives in
  platform-images, and servers have no agent) and its own state. The 5- and
  15-minute averages show the sustained saturation that decides a resize.
  This becomes worth it only if those windows prove too coarse.
- **node_exporter under the metrics profile.** That is the operator's own
  Prometheus and Grafana. It leaves the manager blind, and the manager is
  where the latency already is.
- **Percentages computed on the machine.** One run of the facts task would
  have to sample twice, with a sleep between. Counters cost one read, and
  the manager already takes differences of facts (`moved()`).
- **Alerts, or a Check.** Checks are security and recovery posture. A full
  CPU during one large download is normal operation, and an alert each time
  would be noise. The card's mark and the chart say it where it's looked
  for.
- **CPU on a second y-axis of the latency chart.** Two scales on one chart
  get read against each other wrongly. Row 9 keeps it as an option with its
  cost.

## 6. Tests

- **P1:**
  - Each bundle's smoke runs `facts` and asserts `.load.cores >= 1`,
    `.load.cpu.total > .load.cpu.idle`, and `.load.mem.total >=
    .load.mem.available > 0`.
  - A task run with an unreadable `/proc/stat` (a stubbed path) still prints
    valid JSON without `load`.
- **P2:**
  - Unit tests for `points`:
    - two facts 300 s apart give the expected four keys;
    - the same facts twice give none;
    - a lower total (reboot) gives none;
    - one side without `load` gives none;
    - values outside 0–100 are clamped.
  - A test for `history_name`'s four names.
  - Web tests:
    - the cards show with readings and hide without;
    - the mark appears at busy 90 and steal 10 and not at 89 and 9;
    - the History chart behaves as row 9 settles.

## 7. Docs

- **P1:** `pages/docs/operate/server.md`'s facts table: server, relay and
  canary report their host's CPU and memory counters (`load`).
- **P2:** `pages/docs/operate/monitoring.md`:
  - History lists the CPU and memory series;
  - one paragraph says a reading is the average over the facts window (5
    minutes on servers and canaries, 15 on relays);
  - what busy, softirq and steal mean, and when to resize.
- **Changelog:** an entry in each phase's PR.

## 8. Out of scope

- **Utilities, clients and the manager itself.** Their bundles have no facts
  task here, or none the manager reads. Cover-app hosts would gain it in
  dotdash-utils, if ever needed.
- **Disk usage.** No failure seen yet. Add it to `load` when one is.
- **Machines list columns.** The page holds the figure. A column is for when
  someone sorts machines by load.

## 9. Risks

- **Averages hide spikes.** A relay at 100% for 4 of 15 minutes reads about
  27%. The docs say a reading is the window's average.
- **The host's figures under Docker Desktop** (a Mac canary) are the VM's,
  not the Mac's. That's said once in the docs.
- **Steal is 0 on hosts that don't report it.** It reads as "no steal", which
  is all the host lets us know.

## 10. Decisions

The graded rows are in [decisions.yaml](decisions.yaml).

## 11. Phasing

- **P1, bundles:** `load` in the three facts tasks, their smoke checks, the
  facts table, a changelog entry. It ships in a dotdash release.
- **P2, manager:** readings, names, Overview cards, History, tests,
  monitoring docs, a changelog entry. It can build alongside P1, since it
  reads `load` only where present, but shows nothing until machines run
  P1's release.
