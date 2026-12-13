#!/usr/bin/env bash
# Markdown for a benchmark's JSON (bench.sh), one row per scenario and
# transport; with a baseline, each figure carries its change from it. Either
# may be schema 1, from before failures were counted.
#
#   summary.sh <bench.json> [baseline.json]
set -euo pipefail

jq -r --slurpfile base "${2:-/dev/null}" '
  ($base[0].scenarios // []) as $b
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
  "### dotdash benchmark",
  "",
  "\(.xray), release \(.release // "?"), kernel \(.kernel); \(.requests) fetches and \(.transfers) × 1 MiB per row; netem \(.netem)."
  + (if .schema then " A p50 needs 5 ok fetches and a p95 20; n= is how many there were." else "" end),
  "",
  "| delay | loss | transport | fetches ok | TTFB p50 | TTFB p95 | 1 MiB done | Mbit/s p50 |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
  (.scenarios[] as $s | was($s) as $w | $s.requests.ok as $n |
    "| \($s.delay_ms) ms ± \($s.jitter_ms) | \($s.loss_pct)% | \($s.transport) "
    + "| \($s.requests.success_rate | pct)\(delta($s.requests.success_rate; $w.requests.success_rate; " pt"; 100))\($s.requests | lost) "
    + "| \($s.requests.ttfb_ms.p50 | ms($n))\(delta($s.requests.ttfb_ms.p50; $w.requests.ttfb_ms.p50; " ms"; 1)) "
    + "| \($s.requests.ttfb_ms.p95 | ms($n))\(delta($s.requests.ttfb_ms.p95; $w.requests.ttfb_ms.p95; " ms"; 1)) "
    + "| \($s.transfers.ok)/\($s.transfers.of)\($s.transfers | lost) "
    + "| \($s.transfers.mbps_p50 // "n=\($s.transfers.ok)")\(delta($s.transfers.mbps_p50; $w.transfers.mbps_p50; ""; 1)) |"),
  "",
  "Back through after `morzer restart xray`: \(.reconnect_after_restart_s | to_entries
    | map("\(.key) \(if .value == null then "not within 60 s" else "\(.value) s" end)") | join(", "))."
  + (if ($base | length) > 0 then " Changes in brackets are against the last benchmark of `main`." else "" end)
' "$1"
