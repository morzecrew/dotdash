#!/usr/bin/env bash
# Markdown for a benchmark's JSON (bench.sh), one row per scenario and
# transport; with a baseline, each figure carries its change from it. Either
# may be schema 1, from before failures were counted. A baseline shaped in
# other directions gives no changes: none of its figures compare. A merged
# benchmark (merge.sh) also names its runners' CPUs when they differ, and the
# scenarios whose jobs gave no results.
#
#   summary.sh <bench.json> [baseline.json]
set -euo pipefail

jq -r --slurpfile base "${2:-/dev/null}" '
  (($base | length) > 0 and ($base[0].netem_directions // "") != (.netem_directions // "")) as $older
  | (if $older then [] else $base[0].scenarios // [] end) as $b
  | def key: "\(.delay_ms)/\(.jitter_ms)/\(.loss_pct)/\(.transport)";
    def was($s): $b | map(select(key == ($s | key))) | first;
    def pct: if . == null then "–" else "\(. * 100 | floor)%" end;
    # A figure too few ok fetches would carry is null: their count instead.
    def ms($n): if . == null then "n=\($n)" else "\(.) ms" end;
    def delta($now; $then; $unit; $scale):
      if $now == null or $then == null then ""
      else (($now - $then) * $scale | round) as $d
        | if $d == 0 then "" elif $d > 0 then " (+\($d)\($unit))" else " (\($d)\($unit))" end end;
    # The fetches that were not ok, by outcome; schema 1 has no counts.
    def lost: [("timed_out", "failed", "http_error", "short") as $k
      | select((.[$k] // 0) > 0) | "\(.[$k]) \($k | sub("_"; " "))"]
      | if . == [] then "" else " · " + join(", ") end;
    def where: "| \(.delay_ms) ms ± \(.jitter_ms) | \(.loss_pct)% | \(.transport) ";
    def at: "\(.delay_ms) ms ± \(.jitter_ms) at \(.loss_pct)% loss";
    # How far apart the passes were, beside a figure that is their median.
    def spread($v; $unit): if $v == null then "" else " (spread \($v)\($unit))" end;
  "### dotdash benchmark",
  "",
  "\(.xray), release \(.release // "?"), kernel \(.kernel); \(.requests) fetches and \(.transfers) × 1 MiB per row; netem \(.netem)."
  + (if (.passes // 1) > 1 then
      " Counts are over all \(.passes) passes and each figure is the median of those that have one, with its spread"
      + " (the largest less the smallest); a p50 needs 5 ok fetches in a pass and a p95 20, and n= counts them over all passes."
    elif .schema then " A p50 needs 5 ok fetches and a p95 20; n= is how many there were." else "" end)
  # Each scenario has its own runner (merge.sh).
  + (.scenarios | group_by(.cpu) | if length > 1 then
      " The scenarios ran on different CPUs: "
      + (map("\(.[0].cpu) for \(unique_by([.delay_ms, .jitter_ms, .loss_pct]) | map(at) | join(", "))") | join("; ")) + "."
    else "" end),
  (if (.missing // []) != [] then
    "", "No results from \(.missing | map(at) | join(", ")): \(if (.missing | length) > 1 then "their jobs" else "its job" end) failed."
  else empty end),
  "",
  "| delay | loss | transport | fetches ok | TTFB p50 | TTFB p95 | 1 MiB done | Mbit/s p50 |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
  (.scenarios[] as $s | was($s) as $w | $s.requests.ok as $n |
    ($s | where)
    + "| \($s.requests.success_rate | pct)\(delta($s.requests.success_rate; $w.requests.success_rate; " pt"; 100))\($s.requests | lost) "
    + "| \($s.requests.ttfb_ms.p50 | ms($n))\(delta($s.requests.ttfb_ms.p50; $w.requests.ttfb_ms.p50; " ms"; 1))\(spread($s.requests.ttfb_ms.p50_spread; " ms")) "
    + "| \($s.requests.ttfb_ms.p95 | ms($n))\(delta($s.requests.ttfb_ms.p95; $w.requests.ttfb_ms.p95; " ms"; 1)) "
    + "| \($s.transfers.ok)/\($s.transfers.of)\($s.transfers | lost) "
    + "| \($s.transfers.mbps_p50 // "n=\($s.transfers.ok)")\(delta($s.transfers.mbps_p50; $w.transfers.mbps_p50; ""; 1))\(spread($s.transfers.mbps_p50_spread; "")) |"),
  # Uploads and fetches under load, from benchmarks that have them.
  (if any(.scenarios[]; has("uploads")) then
    "",
    "\(.transfers) × 1 MiB up per row, and 10 fetches during 8 MiB downloads.",
    "",
    "| delay | loss | transport | 1 MiB up done | up Mbit/s p50 | fetches ok under load | TTFB p50 under load |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    (.scenarios[] as $s | was($s) as $w | $s.uploads as $u | $s.under_load as $l |
      ($s | where)
      + "| \($u.ok)/\($u.of)\($u | lost) "
      + "| \($u.mbps_p50 // "n=\($u.ok)")\(delta($u.mbps_p50; $w.uploads.mbps_p50; ""; 1))\(spread($u.mbps_p50_spread; "")) "
      + "| \($l.success_rate | pct)\(delta($l.success_rate; $w.under_load.success_rate; " pt"; 100))\($l | lost) "
      + "| \($l.ttfb_ms.p50 | ms($l.ok))\(delta($l.ttfb_ms.p50; $w.under_load.ttfb_ms.p50; " ms"; 1))\(spread($l.ttfb_ms.p50_spread; " ms")) |")
  else empty end),
  "",
  "Back through after `morzer restart xray`: \(.reconnect_after_restart_s | to_entries
    | map("\(.key) \(if .value == null then "not within 60 s" else "\(.value) s" end)") | join(", "))."
  + (if $older then " The last benchmark of `main` predates shaping both directions, so no changes are shown."
    elif ($base | length) > 0 then " Changes in brackets are against the last benchmark of `main`." else "" end)
' "$1"
