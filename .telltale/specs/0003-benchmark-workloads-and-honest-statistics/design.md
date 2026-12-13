# Spec 0003 — Benchmark workloads and honest statistics

- **Status:** ✅ Complete. P1 (honest accounting) shipped 2026-12-13 in #612, P2 (workloads) in #629, and P3 (downlink impairment) in #642.
- **Scope:** The informational CI benchmark (`.github/bench/bench.sh`,
  `.github/bench/summary.sh`, `.github/workflows/benchmark.yml`): count
  failures instead of dropping them, stop printing percentiles that too few
  samples cannot carry, keep raw per-fetch results and the versions that
  produced them, then add an upload workload, short requests under a bulk
  download, and impairment of the server-to-client direction. It stays
  informational: no performance gate. Not in scope: new transports or
  defaults, a second benchmarking framework, or experiments, which are
  dotdash-lab's (spec 0008).
- **Related:** [bench.sh](../../../.github/bench/bench.sh),
  [summary.sh](../../../.github/bench/summary.sh),
  [benchmark.yml](../../../.github/workflows/benchmark.yml),
  [the rig hook](../../../.github/smoke.d/pre-apply/10-rig.sh), spec 0008

---

## 1. Summary

The benchmark keeps its rig and its 3×3 delay/loss matrix, and becomes
honest about what it measured: failures and timeouts are counted, a
percentile appears only with enough samples behind it, each fetch is kept in
a raw file, and the run records its commit and image digests. Then it gains
three workloads it lacks: uploads, interactive requests during a bulk
download, and loss and delay on the downlink.

## 2. Motivation

The benchmark is the project's only repeatable performance evidence, and
today it can mislead:

- **Failures vanish.** Only `200` fetches enter the percentiles; a timeout
  (`000`) shows only as `ok` falling below `of`. A transport that times out on
  half its fetches can show a better p95 than one that succeeds slowly.
- **Thin percentiles.** p95 is the 19th of at most 20 samples (nearest rank),
  fewer when fetches fail; throughput is the median of 3 transfers.
- **Downloads are not impaired.** netem shapes the client container's
  `eth0` egress only, so the server-to-client direction that carries every
  download has no added delay or loss: the added RTT is one-way.
- **No upload, no concurrency.** Every fetch is a sequential download.
- **No raw data, thin provenance.** The artifact holds aggregates only; the
  image digest is computed and not emitted; commit, bundle-ci ref and
  congestion control are not recorded.
- **A capped reconnect looks like a slow one:** hitting the 60 s cap records
  about 60.

## 3. Current state

- **Triggers** (benchmark.yml): weekly `23 4 * * 1`; `workflow_dispatch` with
  `requests`, `transfers`, `delays`, `losses`; `pull_request` on
  `bundles/server/manifest.yaml`, `bundles/server/templates/**`,
  `.github/bench/**` and the workflow. Runner `ubuntu-26.04` (netem needs the
  host's `sch_netem`), 75 min timeout. The only failing check is
  `jq -e '.scenarios | length > 0'`.
- **Rig:** bundle-ci's `rehearse.sh --from ghcr.io/morzecrew/dotdash/server:main
  --keep`, then `smoke.sh update` with this tree's bundle; `--profile xdns`,
  `cert_issuer=internal`. One client container per transport (`bench-<t>`)
  on the server's Xray image; curl through `--socks5-hostname
  127.0.0.1:1080` inside each client's namespace (`nsenter -n`), a new curl
  per fetch. Target: Caddy `dotdash-rig-target` at `11.99.0.10:8000`, `/`
  answering `ok`, `/blob` 1 MiB of random bytes; an IP literal, so no DNS.
  Upstream: an Xray HTTP proxy at docker0:18080. No relay.
- **Matrix:** delays `0 100:30 250:50` (ms:jitter) × losses `0 2 5` %;
  transports `reality`, `xhttp`, plus `xhttp-reality` and `mkcp` when the
  manifest offers them; no Hysteria2. netem: `tc qdisc ... root netem` on
  each client's `eth0`.
- **Workload per scenario and transport:** 20 GETs of `/` (15 s cap each),
  then 3 GETs of `/blob` (90 s cap each), all sequential; a warm-up of up to
  30 tries; a reconnect test after `morzer restart xray`, polling every 0.2 s,
  capped at 60 s.
- **Statistics** (bench.sh `stats`): nearest rank `i=int((k*p+99)/100)` over
  `200` lines only; Mbit/s = `size*8/time_total/1e6` with connect time
  included, p50 only.
- **Output:** `{xray, release, kernel, requests, transfers, netem,
  reconnect_after_restart_s, scenarios: [{delay_ms, jitter_ms, loss_pct,
  transport, requests: {of, ok, success_rate, ttfb_ms: {p50, p95}, total_ms:
  {p50, p95}}, transfers: {… , mbps_p50}}]}`; `ttfb_ms`/`total_ms` absent when
  `ok` is 0. Summary deltas (PRs only, against the last scheduled main
  artifact): success rate, TTFB p50/p95, Mbit/s p50.

## 4. Goals / Non-goals

**Goals**

- Every fetch counted: success, HTTP failure, timeout, size mismatch.
- No percentile without the samples to carry it.
- Raw results and provenance kept, so a run can be redone and re-analysed.
- Upload, under-load and downlink-impaired numbers.

**Non-goals**

- A performance gate. Deltas stay informational until a noise study shows a
  check that is repeatable; a functional failure still fails the job.
- Tuning anything. Results inform; changes to defaults are separate specs.
- Real networks or credentials: the rig stays local.

## 5. Design

### 5.1 Accounting (schema 2)

Each per-fetch line becomes a raw record, kept in `raw.jsonl` beside
`benchmark.json` in the `benchmark` artifact:

```json
{"scenario": "100:30/2", "transport": "reality", "kind": "request",
 "code": 200, "bytes": 2, "ttfb_ms": 212, "total_ms": 214, "outcome": "ok"}
```

`outcome` is one of `ok`, `http_error` (a code other than 200),
`timeout` (curl's code `000` at its `--max-time`), `failed` (`000` before it)
and `short` (a 200 with the wrong size). Each aggregate object gains
`failed`, `timed_out`, `http_error`, `short` counts beside `of` and `ok`;
latency and throughput are computed over `ok` records only, as now, and the
counts make that visible. `benchmark.json` gains `"schema": 2`.

### 5.2 Sample thresholds

A percentile key is emitted only when `ok` reaches its threshold, otherwise
it is `null`: p50 from 5 samples, p95 from 20, p99 from 100. The summary
prints `n=<ok>` in place of a `null`. Defaults stay 20 requests and 3
transfers, so p99 appears only on dispatch runs asked for more.

### 5.3 Provenance

Recorded at the top level: `commit` (`GITHUB_SHA`), `xray_image` (the digest
bench.sh already resolves), `bundle_ci` (the workflow's pinned ref),
`tcp_congestion` (read from the server's gate container), `cpu` (the
runner's model from `/proc/cpuinfo`), and the existing `xray`, `release`,
`kernel`.

### 5.4 Reconnect

`reconnect_after_restart_s` keeps a number for a success; a run that hits
the 60 s cap records `null` and `reconnect_timed_out: [<transport>…]`.

### 5.5 Workloads

- **Upload:** the target gains `POST /upload`, answering the byte count it
  read; 3 uploads of 1 MiB per scenario and transport, aggregated as
  `uploads` with the fields of `transfers`.
- **Under load:** while one 8 MiB download of `/blob8` runs, 10 sequential
  GETs of `/` on the same transport; aggregated as `under_load` (TTFB and
  total), beside the unloaded `requests`.

### 5.6 Downlink impairment

The same netem parameters are applied to the server-to-client direction, on
the host-side peer of each client's veth (found through the container's
`eth0` `iflink`), so each scenario's delay and loss affect both directions.
The added round trip doubles: a `100:30` scenario adds about 200 ms RTT.
`benchmark.json` records `"netem_directions": "both"`. Scenario keys stay
the same, so the first run after this change is not compared against older
artifacts: the summary says the baseline predates it.

## 6. Tests

- bench.sh's statistics as a pure function, fed recorded lines: thresholds,
  each outcome counted once, `null` keys.
- summary.sh against a schema-1 and a schema-2 artifact: no crash, the
  pre-change notice shown.
- A dispatch run with a deliberately broken transport (wrong port): its
  failures appear as `failed`, not as missing latency.

## 7. Out of scope

- **Hysteria2 and relays in the matrix:** worth having, but they need client
  configs and a relay in the rig; row 10 leaves the choice open.
- **Burst loss, reordering, bandwidth caps:** netem can do them; added once
  both directions are shaped and the noise is known.
- **Gating:** after a noise study, as a separate change.

## 8. Risks

- Shaping both directions changes every number at once: older baselines are
  not comparable, and the summary must say so rather than show deltas.
- An 8 MiB download at 5 % loss may hit its cap; its timeout is counted,
  which is the point, but under-load figures may be thin there.

## 9. Decisions

The decision rows are in [decisions.yaml](decisions.yaml).

## 10. Phasing

- **P1 — Honest accounting.** §5.1–§5.4: outcomes, thresholds, raw records,
  provenance, reconnect cap. No new workload; summary compatible with
  schema 1 artifacts.
- **P2 — Workloads.** §5.5: upload and under-load.
- **P3 — Downlink impairment.** §5.6, and row 11's repeat passes for the
  scheduled run.
