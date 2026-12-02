#!/usr/bin/env bash
# The canary's promise: `doctor` fails when the way out through dotdash breaks,
# on the canary's own check, naming each target that gets nothing through,
# and passes again once it is back. Stopping the stand-in server
# (pre-apply/10-server.sh), both targets' server, breaks it. One target that
# gets nothing through while another does is what a canary watches for, not a
# failure of its own: doctor passes, naming it. With no target at all it
# fails too: a canary with nothing to check.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

healthy() { # doctor passes within a minute
  for _ in $(seq 12); do
    out=$(sudo morzer doctor 2>&1) && return 0
    sleep 5
  done
  return 1
}

out=$(sudo morzer doctor 2>&1) || die "doctor fails while the server answers: ${out}"
sudo docker stop canary-rig-server >/dev/null
if out=$(sudo morzer doctor 2>&1); then
  sudo docker start canary-rig-server >/dev/null
  die "doctor passes with the server stopped"
fi
sudo docker start canary-rig-server >/dev/null
# doctor wraps long lines.
tr -s '[:space:]' ' ' <<<"${out}" | grep -qF 'rig@s1, rig@s2 cannot reach the internet through dotdash' ||
  die "doctor failed, but not naming both targets on the canary's check: ${out}"
healthy || die "doctor still fails after the server came back: ${out}"
echo "10-alert.sh: doctor fails naming both targets while the server is down and passes once it is back"

# A third target at an address nothing answers on (TEST-NET-1): blocked, as a
# relay a network turned away is, while both others get through. rig@s2's
# line, REALITY alone: Xray refuses its whole config for rig@s1's mKCP there,
# VLESS without encryption to an address not private.
{ cat /rig/targets; awk 'NR == 2 { $2 = "blocked@rig"; $4 = "192.0.2.1"; print }' /rig/targets; } |
  sudo morzer secret set targets >/dev/null || die "could not add a blocked target"
out=$(sudo morzer doctor 2>&1) || { sudo morzer secret set targets </rig/targets >/dev/null; die "doctor fails with one target of three blocked: ${out}"; }
sudo morzer secret set targets </rig/targets >/dev/null || die "could not put the targets back"
healthy || die "doctor fails with the targets back: ${out}"
echo "10-alert.sh: one target blocked of three, doctor passes"

printf '# none yet\n' | sudo morzer secret set targets >/dev/null 2>&1 || true
out=$(sudo morzer doctor 2>&1) && { sudo morzer secret set targets </rig/targets >/dev/null; die "doctor passes with no target"; }
sudo morzer secret set targets </rig/targets >/dev/null || die "could not put the targets back"
tr -s '[:space:]' ' ' <<<"${out}" | grep -qF 'no targets yet' || die "doctor failed with no target, but not saying so: ${out}"
healthy || die "doctor still fails with the targets back: ${out}"
echo "10-alert.sh: with no target, doctor fails saying so"
