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
