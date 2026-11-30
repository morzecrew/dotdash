#!/usr/bin/env bash
# The measure task reports each transport of each target as JSON, through the
# rig's stand-in server (pre-apply/10-server.sh): rig@s1's REALITY, mKCP and
# Hysteria2, the last pinned to the stand-in's certificate and logging in
# with its password, and rig@s2's REALITY, each with every fetch counted and
# latencies for the ones that succeeded, and three downloads of download_url
# with the median Mbit/s. download_url is a stand-in site only the stand-in
# server reaches (lib/sites.sh), so a download counted went through dotdash.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
# shellcheck source=lib/sites.sh
. "${0%/*}/lib/sites.sh"
set -euo pipefail

start_sites
sudo morzer config set "download_url=${sites}/down" >/dev/null || die "could not set download_url"
out=$(sudo morzer task run measure --output -- 5 2>&1) || die "measure failed: ${out}"
sudo morzer config unset download_url >/dev/null || die "could not unset download_url"
json=$(sed -n '/^{/,/^}/p' <<<"${out}")
jq -e '
  (.targets | keys) == ["rig@s1", "rig@s2"]
  and (.targets["rig@s1"] | keys) == ["hysteria2", "mkcp", "reality"]
  and (.targets["rig@s2"] | keys) == ["reality"]
  and ([.targets[][]] | all(.requests == 5 and .ok + .timeouts + .errors == 5 and .ok >= 1
    and (.latency_ms | .p50 <= .p95 and .p95 <= .max) and (.download | .of == 3 and .ok >= 1 and .mbps_p50 > 0)))
' <<<"${json}" >/dev/null || die "measure reported something else, or a transport with no fetch or download through it: ${out}"
echo "20-measure.sh: $(jq -c '.targets | map_values(map_values({ok, success_rate, mbps: .download.mbps_p50}))' <<<"${json}")"
