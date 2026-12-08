# shellcheck shell=bash
# Sourced by the hooks that read facts. The facts task checks nothing: it
# gives the probe service's latest reading of each target, which the probe
# takes round after round, and starts over whenever it restarts (a parameter
# or targets changed). A hook that changed what the canary meets reads a
# round begun after the change.
#
#   facts                    the facts task's JSON, once
#   fresh <since> [filter]   the facts task's JSON once every target's
#                            measured_at is <since> (date +%s) or later, and
#                            jq's [filter] holds of the whole, within 10
#                            minutes: a round with the stand-in server stopped
#                            takes two or three. A facts that fails meanwhile
#                            (the canary restarting) is tried again.

facts() {
  local out
  out=$(sudo morzer task run facts --output 2>&1) || die "facts failed: ${out}"
  grep -m1 '^{' <<<"${out}"
}

fresh() {
  local since=$1 filter=${2:-true} out= got=
  # The CDNs checked every round too: at the default hour, a CDN stopped
  # would read through for the rest of the smoke.
  if [ "$(sudo morzer config get cdn_interval 2>/dev/null)" != 60 ]; then
    sudo morzer config set check_interval=60 freeze_interval=600 cdn_interval=60 >/dev/null ||
      die "could not set the probe's intervals"
  fi
  for _ in $(seq 120); do
    if out=$(sudo morzer task run facts --output 2>&1) && got=$(grep -m1 '^{' <<<"${out}") &&
      jq -e --argjson since "${since}" "([.targets[] | .measured_at // 0 | . >= \$since] | all) and (${filter})" \
        <<<"${got}" >/dev/null; then
      printf '%s\n' "${got}"
      return 0
    fi
    sleep 5
  done
  die "no round of the probe's checks began since ${since}${2:+ with ${filter}} within 10 minutes; the last facts: ${out}"
}
