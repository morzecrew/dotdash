#!/usr/bin/env bash
# The facts task, which an authority reads before every fleet publish: a
# reading per target, by its key, of what the canary was given and whether
# each transport gets through, and beside them, with control_url set, whether
# the canary's own network answers without dotdash. The probe service takes
# the readings, round after round, and facts gives the latest in a moment,
# each with when it began (lib/facts.sh). A freeze_url that stops after 20 KB
# fails every transport with the bytes it got; stopping the stand-in server
# (pre-apply/10-server.sh) fails them outright. A path that is up has its
# fetch's milliseconds, and control_url its own, from the first of its sites
# that answered; each target the milliseconds of a plain TCP connect to it
# (hop_ms), gone with the server. rig@s1's Hysteria2 pin is the stand-in's,
# rig@s2's none. Beside them, the host's CPU and memory counters (load).
# The freeze stand-ins are sites only that server reaches (lib/sites.sh): a
# freeze check that left around dotdash would get no byte and read nothing.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
# shellcheck source=lib/sites.sh
. "${0%/*}/lib/sites.sh"
# shellcheck source=lib/facts.sh
. "${0%/*}/lib/facts.sh"
set -euo pipefail

pin=$(cat /rig/hy2-pin)
three='{reality: X, mkcp: X, hysteria2: X}'
each() { sed "s/X/$1/g" <<<"${three}"; } # rig@s1's transports, each $1

# A round begun now, with each target's burst in, and rig@s1's transports
# with their UDP, and rig@s2's REALITY, through. Each crosses the runner's
# internet: the stand-in's REALITY dials www.gstatic.com, whose handshake it
# borrows, for every connection, and the UDP checks ask udp_target, 1.1.1.1.
# A round can read a path down for the moment the internet dropped, as a
# real canary would, and the next one reads it again; one that never comes
# within the 10 minutes is a path broken.
through=".targets[\"rig@s1\"].paths == $(each true) and .targets[\"rig@s1\"].udp == $(each true)
  and .targets[\"rig@s2\"].paths == {reality: true}"
got=$(fresh "$(date +%s)" "([.targets[].burst] | all(. != null)) and ${through}")
jq -e --arg pin "${pin}" ". as \$f | (.targets | keys) == [\"rig@s1\", \"rig@s2\"] and (.checked_at | type == \"number\")
  and .internet == null and .direct_ms == null
  and ([.targets[] | .server == \"www.gstatic.com\" and (.address | length > 0) and (.public_key | length > 0)
    and .measured_at <= \$f.checked_at
    and .reality_split == true and .blocked_by == null and .burst == false and .ipv6 == {} and .cdn == {}
    and .stalled == {} and .stalled_up == [] and ((.latency_ms | keys) == (.paths | keys)) and (.latency_ms | all(. >= 0))
    and ((.first_ms | keys) == (.paths | keys)) and (.first_ms | all(. >= 0))
    and (.hop_ms | type == \"number\" and . >= 0 and . == floor)]
    | all)
  and .targets[\"rig@s1\"].paths == $(each true) and .targets[\"rig@s1\"].udp == $(each true)
  and .targets[\"rig@s1\"].hysteria2_pin == \$pin
  and .targets[\"rig@s2\"].paths == {reality: true} and .targets[\"rig@s2\"].hysteria2_pin == \"none\"" <<<"${got}" >/dev/null ||
  die "facts with the server up: ${got}"
# The host's CPU and memory counters (load), in the shape the manager reads.
jq -e '(.load | keys) == ["cores", "cpu", "mem"] and (.load.cpu | keys) == ["idle", "si", "steal", "total"]
  and (.load.mem | keys) == ["available", "total"] and ([.load.cores, .load.cpu[], .load.mem[]] | all(type == "number" and . == floor))
  and .load.cores >= 1 and .load.cpu.total > .load.cpu.idle and .load.mem.total >= .load.mem.available and .load.mem.available > 0' \
  <<<"${got}" >/dev/null || die "the facts carry no load in its shape: $(jq -c .load <<<"${got}")"
echo "${0##*/}: facts carry the host's CPU and memory counters (load)"

# With the readings in, facts reads them and checks nothing: a few seconds,
# where checking took half a minute and more.
start=$(date +%s)
facts >/dev/null
took=$(($(date +%s) - start))
[ "${took}" -le 10 ] || die "facts took ${took} s with the probe's readings in"
echo "25-facts.sh: facts answered in ${took} s"

# A list, of which the first does not answer: internet is true, by the second.
since=$(date +%s)
sudo morzer config set control_url=http://192.0.2.1/,https://www.gstatic.com/generate_204 >/dev/null || die "could not set control_url"
got=$(fresh "${since}")
jq -e '.internet == true and .direct_ms > 0' <<<"${got}" >/dev/null || die "facts with control_url set: ${got}"
echo "25-facts.sh: ${got}"

# A freeze as the canary meets one: the bytes stop partway. The stand-in
# answers each of the probe's two tries with 20 KB of a 64 KB body and then
# closes: cut, which counts as stalled does. The probe restarts on the
# change, so its first round runs the freeze checks.
start_sites
since=$(date +%s)
sudo morzer config set "freeze_url=${sites}/cgi-bin/cut" >/dev/null || die "could not set freeze_url"
got=$(fresh "${since}")
since=$(date +%s)
sudo morzer config unset freeze_url >/dev/null || die "could not unset freeze_url"
jq -e ".internet == true and .targets[\"rig@s1\"].paths == $(each false) and .targets[\"rig@s2\"].paths == {reality: false}
  and ([.targets[] | .blocked_by == \"freeze\" and .latency_ms == {} and .first_ms == {} and (.stalled | length > 0 and all(. > 0 and . < 65536))] | all)
  and (.targets[\"rig@s1\"].stalled | keys) == [\"hysteria2\", \"mkcp\", \"reality\"]" \
  <<<"${got}" >/dev/null || die "facts with freeze_url stopping after 20 KB: ${got}"
echo "25-facts.sh: freeze_url stopped after 20 KB: every transport reads down, $(jq -c '.targets | map_values(.stalled)' <<<"${got}")"
got=$(fresh "${since}")
jq -e ".targets[\"rig@s1\"].paths == $(each true) and ([.targets[] | .stalled == {} and .stalled_up == []] | all)" <<<"${got}" >/dev/null ||
  die "facts after the freeze: ${got}"

# The other way: the stand-in for freeze_up_url takes each of the probe's two
# uploads and never answers, as a freeze on what the device sends looks.
since=$(date +%s)
sudo morzer config set "freeze_up_url=${sites}/cgi-bin/silent" >/dev/null || die "could not set freeze_up_url"
got=$(fresh "${since}")
sudo morzer config unset freeze_up_url >/dev/null || die "could not unset freeze_up_url"
jq -e '.targets["rig@s2"].paths == {reality: false} and .targets["rig@s2"].stalled_up == ["reality"]
  and (.targets["rig@s1"].stalled_up | sort) == ["hysteria2", "mkcp", "reality"]
  and ([.targets[] | .blocked_by == "freeze" and .stalled == {}] | all)' \
  <<<"${got}" >/dev/null || die "facts with freeze_up_url never answering: ${got}"
echo "25-facts.sh: freeze_up_url never answered: every transport reads down, stalled_up"
sudo docker rm -f canary-rig-sites >/dev/null

# The probe goes on through it: a round begun once the server is down.
sudo docker stop canary-rig-server >/dev/null
since=$(($(date +%s) + 1))
got=$(fresh "${since}")
sudo docker start canary-rig-server >/dev/null
jq -e ".internet == true and .targets[\"rig@s1\"].paths == $(each false) and .targets[\"rig@s1\"].udp == $(each false)
  and ([.targets[] | .reality_split == false and .blocked_by == \"ip\" and .burst == null and (has(\"hop_ms\") | not)] | all)" <<<"${got}" >/dev/null ||
  die "facts with the server stopped: ${got}"
sudo morzer config unset control_url >/dev/null || die "could not unset control_url"
for _ in $(seq 12); do
  if out=$(sudo morzer doctor 2>&1); then
    echo "25-facts.sh: with the server stopped, no transport gets through and the network still answers"
    exit 0
  fi
  sleep 5
done
die "doctor still fails after the server came back: ${out}"
