#!/usr/bin/env bash
# The benchmark's statistics (stats.jq) fed recorded fetch lines, and
# summary.sh on a schema-1 and a schema-2 benchmark: seconds, no rig. The
# benchmark workflow runs it first.
#
#   bash .github/bench/test.sh
set -euo pipefail

cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT
fail=0
# <what> <jq condition> <file>: the condition must hold.
check() { jq -e "$2" "$3" >/dev/null || { echo "FAIL: $1" >&2; fail=1; }; }
# <kind> <bytes>: stdin's fetch lines as records.
records() { jq -cR -L . --arg k "$1" --argjson want "$2" 'include "stats"; record("0/0"; "reality"; $k; $want)'; }
aggregate() { jq -cs -L . 'include "stats"; aggregate'; }

# Each outcome, once: a timeout after the headers (curl keeps their 200) is
# still a timeout.
records request 2 >"${work}/outcomes.jsonl" <<'EOF'
200 0.0061234 0.0069 2 0
200 0.1 0.2 1 0
404 0.1 0.1 9 0
000 0 15.000912 0 28
200 0.3 15.001 1 28
000 0 0.000293 0 7
000 0 0 0 -1
EOF
jq -s '[.[].outcome]' "${work}/outcomes.jsonl" >"${work}/outcomes.json"
check "each outcome" '. == ["ok", "short", "http_error", "timeout", "timeout", "failed", "failed"]' "${work}/outcomes.json"
check "sub-millisecond times kept" '.ttfb_ms == 6.123 and .total_ms == 6.9 and .scenario == "0/0" and .kind == "request"' \
  <(sed -n 1p "${work}/outcomes.jsonl")
aggregate <"${work}/outcomes.jsonl" >"${work}/outcomes-agg.json"
check "counted once" '.of == 7 and .ok == 1 and .short == 1 and .http_error == 1 and .timed_out == 2 and .failed == 2
  and .of == .ok + .short + .http_error + .timed_out + .failed and .success_rate == 0.143' "${work}/outcomes-agg.json"
check "no figure from one ok" '.ttfb_ms == {p50: null, p95: null, p99: null} and .total_ms.p50 == null and (has("mbps_p50") | not)' \
  "${work}/outcomes-agg.json"

# n ok fetches of 1 MiB, the i-th taking i ms to the first byte and 10 i in all.
for n in 4 5 19 20 99 100; do
  seq "$n" | awk '{ printf "200 %.3f %.3f 1048576 0\n", $1 / 1000, $1 / 100 }' | records transfer 1048576 | aggregate >"${work}/ok${n}.json"
done
check "p50 from 5" '.ttfb_ms.p50 == null and .mbps_p50 == null' "${work}/ok4.json"
check "p50 at 5" '.ttfb_ms == {p50: 3, p95: null, p99: null} and .total_ms.p50 == 30 and .mbps_p50 == 279.62' "${work}/ok5.json"
check "p95 from 20" '.ttfb_ms.p95 == null and .ttfb_ms.p50 == 10' "${work}/ok19.json"
check "p95 at 20" '.ttfb_ms == {p50: 10, p95: 19, p99: null}' "${work}/ok20.json"
check "p99 from 100" '.ttfb_ms.p99 == null and .ttfb_ms.p95 == 95' "${work}/ok99.json"
check "p99 at 100" '.ttfb_ms == {p50: 50, p95: 95, p99: 99} and .of == 100 and .ok == 100' "${work}/ok100.json"
# An upload's bytes are what the target says it read: its Mbit/s, as a
# transfer's; a request's figures carry none.
seq 5 | awk '{ printf "200 %.3f %.3f 1048576 0\n", $1 / 100, $1 / 100 }' | records upload 1048576 | aggregate >"${work}/up.json"
check "uploads as transfers" '.ok == 5 and .mbps_p50 == 279.62 and .ttfb_ms.p50 == 30' "${work}/up.json"
echo "200 0.1 0.2 1000 0" | records upload 1048576 | aggregate >"${work}/up-short.json"
check "an upload read short" '.short == 1 and .ok == 0 and .mbps_p50 == null' "${work}/up-short.json"
echo "200 0.1 0.2 2 0" | records under_load 2 | aggregate >"${work}/loaded.json"
check "under load: no Mbit/s" '.ok == 1 and (has("mbps_p50") | not)' "${work}/loaded.json"

# A failure lowers ok, and with it what may be shown.
{ seq 19 | awk '{ printf "200 %.3f %.3f 2 0\n", $1 / 1000, $1 / 100 }'; echo "000 0 15.0 0 28"; } |
  records request 2 | aggregate >"${work}/one-lost.json"
check "a timeout costs the p95" '.of == 20 and .ok == 19 and .timed_out == 1 and .ttfb_ms.p95 == null and .ttfb_ms.p50 == 10' \
  "${work}/one-lost.json"

# Passes (phase 3): three of one transfer aggregate, one without a p50.
jq -n '[{of: 5, ok: 5, failed: 0, timed_out: 0, http_error: 0, short: 0, success_rate: 1,
    ttfb_ms: {p50: 3, p95: null, p99: null}, total_ms: {p50: 30, p95: null, p99: null}, mbps_p50: 280},
  {of: 5, ok: 4, failed: 0, timed_out: 1, http_error: 0, short: 0, success_rate: 0.8,
    ttfb_ms: {p50: null, p95: null, p99: null}, total_ms: {p50: null, p95: null, p99: null}, mbps_p50: null},
  {of: 5, ok: 5, failed: 0, timed_out: 0, http_error: 0, short: 0, success_rate: 1,
    ttfb_ms: {p50: 5, p95: null, p99: null}, total_ms: {p50: 20, p95: null, p99: null}, mbps_p50: 400.5}]' >"${work}/three.json"
jq -L . 'include "stats"; combine' "${work}/three.json" >"${work}/combined.json"
check "passes: counts summed" '.of == 15 and .ok == 14 and .timed_out == 1 and .success_rate == 0.933' "${work}/combined.json"
check "passes: median and spread of those with a p50" '.ttfb_ms == {p50: 3, p95: null, p99: null, p50_spread: 2}
  and .total_ms.p50 == 20 and .mbps_p50 == 280 and .mbps_p50_spread == 120.5' "${work}/combined.json"
jq -L . 'include "stats"; .[:1] | combine' "${work}/three.json" >"${work}/one.json"
check "one pass as it is" 'has("mbps_p50_spread") | not' "${work}/one.json"
# summary.sh: schema 1, as main's last benchmark may be, and schema 2.
cat >"${work}/schema1.json" <<'EOF'
{"xray": "Xray 1.0.0", "release": "0.0.0", "kernel": "6.0.0", "requests": 20, "transfers": 3,
 "netem": "on the client container's egress (client to server)",
 "reconnect_after_restart_s": {"reality": 0.22, "xhttp": 60.01},
 "scenarios": [
  {"delay_ms": 0, "jitter_ms": 0, "loss_pct": 0, "transport": "reality",
   "requests": {"of": 20, "ok": 20, "success_rate": 1.000, "ttfb_ms": {"p50": 3, "p95": 12}, "total_ms": {"p50": 3, "p95": 12}},
   "transfers": {"of": 3, "ok": 3, "success_rate": 1.000, "ttfb_ms": {"p50": 2, "p95": 4}, "total_ms": {"p50": 6, "p95": 10}, "mbps_p50": 1376.54}},
  {"delay_ms": 0, "jitter_ms": 0, "loss_pct": 0, "transport": "xhttp",
   "requests": {"of": 20, "ok": 0, "success_rate": 0.000},
   "transfers": {"of": 3, "ok": 0, "success_rate": 0.000}}]}
EOF
cat >"${work}/schema2.json" <<'EOF'
{"schema": 2, "commit": "0000000000000000000000000000000000000000", "xray_image": "ghcr.io/morzecrew/xray@sha256:00",
 "bundle_ci": "1111111111111111111111111111111111111111", "xray": "Xray 1.0.0", "release": "0.0.0", "kernel": "6.0.0",
 "tcp_congestion": "bbr", "cpu": "Example CPU", "requests": 20, "transfers": 5,
 "netem": "on the client container's egress (client to server)",
 "reconnect_after_restart_s": {"reality": 0.25, "xhttp": null}, "reconnect_timed_out": ["xhttp"],
 "scenarios": [
  {"delay_ms": 0, "jitter_ms": 0, "loss_pct": 0, "transport": "reality",
   "requests": {"of": 20, "ok": 20, "failed": 0, "timed_out": 0, "http_error": 0, "short": 0, "success_rate": 1,
     "ttfb_ms": {"p50": 4, "p95": 10, "p99": null}, "total_ms": {"p50": 4, "p95": 10, "p99": null}},
   "transfers": {"of": 5, "ok": 5, "failed": 0, "timed_out": 0, "http_error": 0, "short": 0, "success_rate": 1,
     "ttfb_ms": {"p50": 2, "p95": null, "p99": null}, "total_ms": {"p50": 7, "p95": null, "p99": null}, "mbps_p50": 1200.5}},
  {"delay_ms": 0, "jitter_ms": 0, "loss_pct": 0, "transport": "xhttp",
   "requests": {"of": 20, "ok": 17, "failed": 2, "timed_out": 1, "http_error": 0, "short": 0, "success_rate": 0.85,
     "ttfb_ms": {"p50": 5, "p95": null, "p99": null}, "total_ms": {"p50": 5, "p95": null, "p99": null}},
   "transfers": {"of": 5, "ok": 3, "failed": 0, "timed_out": 2, "http_error": 0, "short": 0, "success_rate": 0.6,
     "ttfb_ms": {"p50": null, "p95": null, "p99": null}, "total_ms": {"p50": null, "p95": null, "p99": null}, "mbps_p50": null}}]}
EOF
# Rows of two passes, two transports: one row each, in the first pass's order.
jq -c '.scenarios[] | {pass: 1} + .' "${work}/schema2.json" >"${work}/rows.jsonl"
jq -c '.scenarios[] | {pass: 2} + . | .requests.ttfb_ms.p50 += 2' "${work}/schema2.json" >>"${work}/rows.jsonl"
jq -s -L . 'include "stats"; passes' "${work}/rows.jsonl" >"${work}/passes.json"
check "passes: one row a scenario" 'map(.transport) == ["reality", "xhttp"] and (map(has("pass")) | any | not)
  and .[0].requests.of == 40 and .[0].requests.ttfb_ms.p50 == 4 and .[0].requests.ttfb_ms.p50_spread == 2' "${work}/passes.json"

summary() { # <name> <bench.json> [baseline.json]: its markdown, which must have <expected>
  local name=$1 out
  shift
  if ! out=$(bash summary.sh "$@"); then echo "FAIL: summary.sh ${name} exited non-zero" >&2; fail=1; fi
  printf '%s\n' "${out}"
}
contains() { grep -qF -- "$2" <<<"$3" || { echo "FAIL: $1: no '$2'" >&2; fail=1; }; }
s1=$(summary "schema 1" "${work}/schema1.json")
contains "schema 1" "| 0 ms ± 0 | 0% | xhttp | 0% | n=0 | n=0 | 0/3 | n=0 |" "${s1}"
contains "schema 1" "reality 0.22 s, xhttp 60.01 s." "${s1}"
s2=$(summary "schema 2" "${work}/schema2.json")
contains "schema 2" "| 0 ms ± 0 | 0% | xhttp | 85% · 1 timed out, 2 failed | 5 ms | n=17 | 3/5 · 2 timed out | n=3 |" "${s2}"
contains "schema 2" "xhttp not within 60 s." "${s2}"
contains "schema 2" "A p50 needs 5 ok fetches" "${s2}"
contains "schema 2 without uploads" "| 0 ms ± 0 | 0% | xhttp | 85% · 1 timed out, 2 failed |" "${s2}"
grep -qF "up Mbit/s" <<<"${s2}" && { echo "FAIL: schema 2 without uploads: an uploads table" >&2; fail=1; }
s21=$(summary "schema 2 against schema 1" "${work}/schema2.json" "${work}/schema1.json")
contains "schema 2 against schema 1" "| 0 ms ± 0 | 0% | reality | 100% | 4 ms (+1 ms) | 10 ms (-2 ms) | 5/5 | 1200.5 (-176) |" "${s21}"
contains "schema 2 against schema 1" "| 0 ms ± 0 | 0% | xhttp | 85% (+85 pt) · 1 timed out, 2 failed | 5 ms | n=17 |" "${s21}"
summary "schema 1 against schema 2" "${work}/schema1.json" "${work}/schema2.json" >/dev/null
# With uploads and fetches under load (phase 2), against a baseline with and
# without them.
jq '.scenarios[0] += {
    uploads: {of: 5, ok: 5, failed: 0, timed_out: 0, http_error: 0, short: 0, success_rate: 1,
      ttfb_ms: {p50: 9, p95: null, p99: null}, total_ms: {p50: 9, p95: null, p99: null}, mbps_p50: 900.25},
    under_load: {of: 10, ok: 10, failed: 0, timed_out: 0, http_error: 0, short: 0, success_rate: 1,
      ttfb_ms: {p50: 7, p95: null, p99: null}, total_ms: {p50: 7, p95: null, p99: null}}}
  | .scenarios[1] += {
    uploads: {of: 5, ok: 3, failed: 0, timed_out: 2, http_error: 0, short: 0, success_rate: 0.6,
      ttfb_ms: {p50: null, p95: null, p99: null}, total_ms: {p50: null, p95: null, p99: null}, mbps_p50: null},
    under_load: {of: 10, ok: 4, failed: 6, timed_out: 0, http_error: 0, short: 0, success_rate: 0.4,
      ttfb_ms: {p50: null, p95: null, p99: null}, total_ms: {p50: null, p95: null, p99: null}}}' \
  "${work}/schema2.json" >"${work}/loads.json"
jq '.scenarios[0].uploads.mbps_p50 = 1000 | .scenarios[0].under_load.ttfb_ms.p50 = 4' "${work}/loads.json" >"${work}/loads-base.json"
l=$(summary "workloads" "${work}/loads.json")
contains "workloads" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 | 100% | 7 ms |" "${l}"
contains "workloads" "| 0 ms ± 0 | 0% | xhttp | 3/5 · 2 timed out | n=3 | 40% · 6 failed | n=4 |" "${l}"
l=$(summary "workloads against workloads" "${work}/loads.json" "${work}/loads-base.json")
contains "workloads against workloads" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 (-100) | 100% | 7 ms (+3 ms) |" "${l}"
l=$(summary "workloads against none" "${work}/loads.json" "${work}/schema2.json")
contains "workloads against none" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 | 100% | 7 ms |" "${l}"
# Both directions shaped (phase 3): no changes against a baseline that shaped
# one; spreads beside the medians of several passes.
jq '.netem_directions = "both"' "${work}/loads.json" >"${work}/both.json"
l=$(summary "both against one direction" "${work}/both.json" "${work}/loads-base.json")
contains "both against one direction" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 | 100% | 7 ms |" "${l}"
contains "both against one direction" "predates shaping both directions, so no changes are shown." "${l}"
jq '.netem_directions = "both"' "${work}/loads-base.json" >"${work}/both-base.json"
l=$(summary "both against both" "${work}/both.json" "${work}/both-base.json")
contains "both against both" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 (-100) | 100% | 7 ms (+3 ms) |" "${l}"
jq '.passes = 3 | .scenarios[0].requests.ttfb_ms.p50_spread = 2 | .scenarios[0].transfers.mbps_p50_spread = 150.5
  | .scenarios[0].uploads.mbps_p50_spread = 10 | .scenarios[0].under_load.ttfb_ms.p50_spread = 1' "${work}/both.json" >"${work}/spread.json"
l=$(summary "passes" "${work}/spread.json")
contains "passes" "| 0 ms ± 0 | 0% | reality | 100% | 4 ms (spread 2 ms) | 10 ms | 5/5 | 1200.5 (spread 150.5) |" "${l}"
contains "passes" "| 0 ms ± 0 | 0% | reality | 5/5 | 900.25 (spread 10) | 100% | 7 ms (spread 1 ms) |" "${l}"
contains "passes" "Counts are over all 3 passes and each figure is the median of those that have one" "${l}"
l=$(summary "both against schema 1" "${work}/both.json" "${work}/schema1.json")
contains "both against schema 1" "| 0 ms ± 0 | 0% | reality | 100% | 4 ms | 10 ms | 5/5 | 1200.5 |" "${l}"
contains "both against schema 1" "predates shaping both directions, so no changes are shown." "${l}"

# One job per shaping scenario (merge.sh): two passes of two scenarios, each
# scenario's rows through bench.sh's passes in its own job on its own CPU,
# merge into what one job makes of all the rows, with each row's cpu beside;
# a third scenario's job gave nothing, and shows as missing.
for p in 1 2; do
  jq -c --argjson p "$p" '.scenarios[] | {pass: $p} + . | .requests.ttfb_ms.p50 += $p' "${work}/both.json"
  jq -c --argjson p "$p" '.scenarios[] | {pass: $p} + . | .delay_ms = 100 | .jitter_ms = 30 | .loss_pct = 2
    | .requests.ttfb_ms.p50 += 10 * $p' "${work}/both.json"
done >"${work}/matrix-rows.jsonl"
jq 'del(.scenarios) | .passes = 2' "${work}/both.json" >"${work}/head.json"
jq -s -L . --slurpfile head "${work}/head.json" 'include "stats"; $head[0] + {scenarios: passes}' \
  "${work}/matrix-rows.jsonl" >"${work}/one-job.json"
cat >"${work}/matrix.json" <<'EOF'
{"include": [{"id": "0ms-0pct", "delay": "0", "loss": "0"}, {"id": "100+30ms-2pct", "delay": "100:30", "loss": "2"},
  {"id": "250+50ms-5pct", "delay": "250:50", "loss": "5"}]}
EOF
mkdir -p "${work}/runs/benchmark-0ms-0pct" "${work}/runs/benchmark-100+30ms-2pct" "${work}/merged"
jq -s -L . --slurpfile head "${work}/head.json" 'include "stats"; $head[0] + {scenarios: (map(select(.delay_ms == 0)) | passes)}' \
  "${work}/matrix-rows.jsonl" >"${work}/runs/benchmark-0ms-0pct/benchmark.json"
jq -s -L . --slurpfile head "${work}/head.json" 'include "stats";
  $head[0] + {cpu: "Other CPU", scenarios: (map(select(.delay_ms == 100)) | passes)}' \
  "${work}/matrix-rows.jsonl" >"${work}/runs/benchmark-100+30ms-2pct/benchmark.json"
echo '{"scenario": "0/0"}' >"${work}/runs/benchmark-0ms-0pct/raw.jsonl"
echo '{"scenario": "100:30/2"}' >"${work}/runs/benchmark-100+30ms-2pct/raw.jsonl"
if bash merge.sh "${work}/matrix.json" "${work}/runs" "${work}/merged"; then
  jq -e --slurpfile one "${work}/one-job.json" 'del(.cpu, .missing, .scenarios[].cpu) == ($one[0] | del(.cpu))' \
    "${work}/merged/benchmark.json" >/dev/null || { echo "FAIL: merged: not one job's result" >&2; fail=1; }
  check "merged: each row's cpu" '.cpu == null
    and (.scenarios | map(.cpu)) == ["Example CPU", "Example CPU", "Other CPU", "Other CPU"]' "${work}/merged/benchmark.json"
  check "merged: a scenario missing" '.missing == [{delay_ms: 250, jitter_ms: 50, loss_pct: 5}]' "${work}/merged/benchmark.json"
  check "merged: raw records in order" '[.scenario] == ["0/0"]' <(sed -n 1p "${work}/merged/raw.jsonl")
  check "merged: raw records in order" '[.scenario] == ["100:30/2"]' <(sed -n 2p "${work}/merged/raw.jsonl")
else
  echo "FAIL: merge.sh exited non-zero with a scenario missing" >&2
  fail=1
fi
l=$(summary "merged" "${work}/merged/benchmark.json" "${work}/both-base.json")
contains "merged" "The scenarios ran on different CPUs: Example CPU for 0 ms ± 0 at 0% loss; Other CPU for 100 ms ± 30 at 2% loss." "${l}"
contains "merged" "No results from 250 ms ± 50 at 5% loss: its job failed." "${l}"
contains "merged against one job" "| 0 ms ± 0 | 0% | reality | 10/10 | 900.25 (-100) (spread 0) | 100% | 7 ms (+3 ms) (spread 0 ms) |" "${l}"
contains "merged" "| 100 ms ± 30 | 2% | xhttp | 85% · 2 timed out, 4 failed | 15 ms (spread 10 ms) |" "${l}"
l=$(summary "one job, one CPU" "${work}/one-job.json")
grep -qF "different CPUs" <<<"${l}" && { echo "FAIL: one job, one CPU: a CPU sentence" >&2; fail=1; }
grep -qF "No results" <<<"${l}" && { echo "FAIL: one job: a missing scenario" >&2; fail=1; }
mkdir -p "${work}/none"
bash merge.sh "${work}/matrix.json" "${work}/none" "${work}/none" 2>/dev/null &&
  { echo "FAIL: merge.sh with no scenario at all exited zero" >&2; fail=1; }

[ "${fail}" = 0 ] && echo "bench: all checks passed"
exit "${fail}"
