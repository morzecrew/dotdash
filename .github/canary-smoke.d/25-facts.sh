#!/usr/bin/env bash
# The facts task, which an authority reads before every fleet publish: a
# reading per target, by its key, of what the canary was given and whether
# each transport gets through, and beside them, with control_url set, whether
# the canary's own network answers without dotdash. A freeze_url that stops
# after 20 KB fails every transport with the bytes it got; stopping the
# stand-in server (pre-apply/10-server.sh) fails them outright. A path that
# is up has its fetch's milliseconds, and control_url its own, from the
# first of its sites that answered. rig@s1's Hysteria2 pin is the stand-in's,
# rig@s2's none.
# The freeze stand-ins are sites only that server reaches (lib/sites.sh): a
# freeze check that left around dotdash would get no byte and read nothing.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
# shellcheck source=lib/sites.sh
. "${0%/*}/lib/sites.sh"
set -euo pipefail

facts() {
  local out
  out=$(sudo morzer task run facts --output 2>&1) || die "facts failed: ${out}"
  grep -m1 '^{' <<<"${out}"
}
pin=$(cat /rig/hy2-pin)
three='{reality: X, mkcp: X, hysteria2: X}'
each() { sed "s/X/$1/g" <<<"${three}"; } # rig@s1's transports, each $1

got=$(facts)
jq -e --arg pin "${pin}" "(.targets | keys) == [\"rig@s1\", \"rig@s2\"] and (.checked_at | type == \"number\")
  and .internet == null and .direct_ms == null
  and ([.targets[] | .server == \"www.gstatic.com\" and (.address | length > 0) and (.public_key | length > 0)
    and .reality_split == true and .blocked_by == null and .burst == false and .ipv6 == {} and .cdn == {}
    and .stalled == {} and .stalled_up == [] and ((.latency_ms | keys) == (.paths | keys)) and (.latency_ms | all(. > 0))]
    | all)
  and .targets[\"rig@s1\"].paths == $(each true) and .targets[\"rig@s1\"].udp == $(each true)
  and .targets[\"rig@s1\"].hysteria2_pin == \$pin
  and .targets[\"rig@s2\"].paths == {reality: true} and .targets[\"rig@s2\"].hysteria2_pin == \"none\"" <<<"${got}" >/dev/null ||
  die "facts with the server up: ${got}"

# A list, of which the first does not answer: internet is true, by the second.
sudo morzer config set control_url=http://192.0.2.1/,https://www.gstatic.com/generate_204 >/dev/null || die "could not set control_url"
got=$(facts)
jq -e '.internet == true and .direct_ms > 0' <<<"${got}" >/dev/null || die "facts with control_url set: ${got}"
echo "25-facts.sh: ${got}"

# A freeze as the canary meets one: the bytes stop partway. The stand-in
# answers each of facts' two tries with 20 KB of a 64 KB body and then
# closes: cut, which counts as stalled does.
start_sites
sudo morzer config set "freeze_url=${sites}/cgi-bin/cut" >/dev/null || die "could not set freeze_url"
got=$(facts) || true
sudo morzer config unset freeze_url >/dev/null || die "could not unset freeze_url"
jq -e ".internet == true and .targets[\"rig@s1\"].paths == $(each false) and .targets[\"rig@s2\"].paths == {reality: false}
  and ([.targets[] | .blocked_by == \"freeze\" and .latency_ms == {} and (.stalled | length > 0 and all(. > 0 and . < 65536))] | all)
  and (.targets[\"rig@s1\"].stalled | keys) == [\"hysteria2\", \"mkcp\", \"reality\"]" \
  <<<"${got}" >/dev/null || die "facts with freeze_url stopping after 20 KB: ${got}"
echo "25-facts.sh: freeze_url stopped after 20 KB: every transport reads down, $(jq -c '.targets | map_values(.stalled)' <<<"${got}")"
got=$(facts)
jq -e ".targets[\"rig@s1\"].paths == $(each true) and ([.targets[] | .stalled == {} and .stalled_up == []] | all)" <<<"${got}" >/dev/null ||
  die "facts after the freeze: ${got}"

# The other way: the stand-in for freeze_up_url takes each of facts' two
# uploads and never answers, as a freeze on what the device sends looks.
sudo morzer config set "freeze_up_url=${sites}/cgi-bin/silent" >/dev/null || die "could not set freeze_up_url"
got=$(facts) || true
sudo morzer config unset freeze_up_url >/dev/null || die "could not unset freeze_up_url"
jq -e '.targets["rig@s2"].paths == {reality: false} and .targets["rig@s2"].stalled_up == ["reality"]
  and (.targets["rig@s1"].stalled_up | sort) == ["hysteria2", "mkcp", "reality"]
  and ([.targets[] | .blocked_by == "freeze" and .stalled == {}] | all)' \
  <<<"${got}" >/dev/null || die "facts with freeze_up_url never answering: ${got}"
echo "25-facts.sh: freeze_up_url never answered: every transport reads down, stalled_up"
sudo docker rm -f canary-rig-sites >/dev/null

sudo docker stop canary-rig-server >/dev/null
got=$(facts) || true
sudo docker start canary-rig-server >/dev/null
jq -e ".internet == true and .targets[\"rig@s1\"].paths == $(each false) and .targets[\"rig@s1\"].udp == $(each false)
  and ([.targets[] | .reality_split == false and .blocked_by == \"ip\" and .burst == null] | all)" <<<"${got}" >/dev/null ||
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
