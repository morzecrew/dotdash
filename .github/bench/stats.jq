# The benchmark's statistics, pure: bench.sh includes this module
# (jq -L <this directory> 'include "stats"; ...'), and test.sh feeds it
# recorded lines.

# A number rounded to $places decimals; null stays null.
def places($places): if . == null then . else pow(10; $places) as $s | . * $s | round / $s end;

# A fetch line from bench.sh, "<code> <ttfb s> <total s> <bytes> <curl exit>",
# as a raw record. A fetch that hit curl's --max-time (exit 28) timed out
# whatever code it had: once the headers are in, curl keeps their 200. Any
# other 000 failed before an answer; a 200 must carry $want bytes.
def record($scenario; $transport; $kind; $want):
  split(" ") | map(tonumber) as [$code, $ttfb, $total, $bytes, $exit]
  | {scenario: $scenario, transport: $transport, kind: $kind, code: $code, bytes: $bytes,
     ttfb_ms: ($ttfb * 1000 | places(3)), total_ms: ($total * 1000 | places(3)),
     outcome: (if $exit == 28 then "timeout" elif $code == 0 then "failed" elif $code != 200 then "http_error"
       elif $bytes != $want then "short" else "ok" end)};

# Nearest rank over an array of numbers, or null below $min of them.
def pct($p; $min): if length >= $min then sort[(length * $p / 100 | ceil) - 1] else null end;
def pcts: {p50: pct(50; 5), p95: pct(95; 20), p99: pct(99; 100)} | map_values(places(0));

# One scenario's records of one transport and kind: every fetch in one count,
# the figures from the ok ones alone. An upload's bytes are those the target
# read, so its Mbit/s is the upload's.
def aggregate:
  def count($o): map(select(.outcome == $o)) | length;
  map(select(.outcome == "ok")) as $ok
  | {of: length, ok: ($ok | length), failed: count("failed"), timed_out: count("timeout"),
     http_error: count("http_error"), short: count("short"),
     success_rate: (if length > 0 then ($ok | length) / length else 0 end | places(3)),
     ttfb_ms: ($ok | map(.ttfb_ms) | pcts), total_ms: ($ok | map(.total_ms) | pcts)}
  + if any(.[]; .kind == "transfer" or .kind == "upload") then
      {mbps_p50: ($ok | map(if .total_ms > 0 then .bytes * 8 / .total_ms / 1000 else 0 end) | pct(50; 5) | places(2))}
    else {} end;

# Several passes' aggregates of one kind as one: the counts summed, each
# figure the median of the passes that have it (null when none), and beside
# each p50 its spread, the largest less the smallest. One pass stays as it is.
def combine:
  if length == 1 then .[0] else
    . as $p
    | def sum($k): $p | map(.[$k]) | add;
      def mid(f): [$p[] | f | select(. != null)] | pct(50; 1);
      def spread(f): [$p[] | f | select(. != null)] | if length > 1 then max - min | places(2) else null end;
      def figures($k): {p50: mid(.[$k].p50), p95: mid(.[$k].p95), p99: mid(.[$k].p99), p50_spread: spread(.[$k].p50)};
    {of: sum("of"), ok: sum("ok"), failed: sum("failed"), timed_out: sum("timed_out"),
     http_error: sum("http_error"), short: sum("short")}
    | .success_rate = (if .of > 0 then .ok / .of else 0 end | places(3))
    | .ttfb_ms = figures("ttfb_ms") | .total_ms = figures("total_ms")
    | if $p[0] | has("mbps_p50") then .mbps_p50 = mid(.mbps_p50) | .mbps_p50_spread = spread(.mbps_p50) else . end
  end;

# bench.sh's scenario rows of every pass as one row per scenario and
# transport, in the first pass's order, each workload combined.
def passes:
  . as $rows
  | map(select(.pass == 1) | del(.pass)
    | . as $r
    | [$rows[] | select([.delay_ms, .jitter_ms, .loss_pct, .transport] == [$r.delay_ms, $r.jitter_ms, $r.loss_pct, $r.transport])] as $same
    | reduce (to_entries[] | select(.value | type == "object") | .key) as $k (.; .[$k] = ($same | map(.[$k]) | combine)));
