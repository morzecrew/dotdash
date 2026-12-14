#!/usr/bin/env bash
# The shaping scenarios' benchmarks as one: the workflow runs bench.sh once
# per scenario, each in its own job, rig and runner, and this puts their JSON
# together in the order the workflow listed the scenarios, as one bench.sh
# would have printed it for all of them. Each row carries its runner's cpu,
# and the top-level cpu is null when they differ; the rest is the first
# scenario's. A scenario with no JSON, its job failed, is listed in missing.
# raw.jsonl is every scenario's records, in the same order.
#
#   merge.sh <scenarios.json> <dir> <out dir>
#
# <scenarios.json> is the workflow's matrix, {"include": [{id, delay, loss}]};
# <dir>/benchmark-<id>/ holds that scenario's benchmark.json and raw.jsonl.
set -euo pipefail

: >"$3/raw.jsonl"
jq -c '.include[]' "$1" | while IFS= read -r s; do
  from=$2/benchmark-$(jq -r .id <<<"${s}")
  if [ -s "${from}/benchmark.json" ]; then
    cat "${from}/raw.jsonl" >>"$3/raw.jsonl"
    jq -c . "${from}/benchmark.json"
  else
    jq -c '{missing: .}' <<<"${s}"
  fi
done | jq -s '
  map(select(has("scenarios"))) as $got
  | if $got == [] then error("no scenario has a benchmark") else . end
  | $got[0] + {
      cpu: ($got | map(.cpu) | unique | if length == 1 then .[0] else null end),
      scenarios: [$got[] | .cpu as $cpu | .scenarios[] | . + {cpu: $cpu}],
      missing: [.[].missing // empty | (.delay | split(":")) as [$d, $j]
        | {delay_ms: ($d | tonumber), jitter_ms: ($j // "0" | tonumber), loss_pct: (.loss | tonumber)}]}' \
  >"$3/benchmark.json"
