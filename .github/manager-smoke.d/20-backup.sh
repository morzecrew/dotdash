#!/usr/bin/env bash
# The data volume in morzer's backups: `morzer backup` copies it live, the
# service left running, as a restart would lock it; `morzer restore` brings
# it back. The service answers locked while network.sealed is in the volume,
# in setup without it, so a stand-in one, which nothing unlocks, shows what
# the restore put back.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

state() {
  curl --noproxy '*' -fsS --max-time 10 --retry 10 --retry-delay 3 --retry-all-errors \
    http://localhost:8470/api/status | jq -r .state
}
started() { sudo docker inspect -f '{{.State.StartedAt}}' "$(service_container manager)"; }

sudo morzer exec manager -- sh -c 'echo stand-in >/data/network.sealed' || die "could not write to the data volume"
[ "$(state)" = locked ] || die "not locked with network.sealed in the data volume"
before=$(started)
out=$(sudo morzer backup 2>&1) || die "morzer backup failed: ${out}"
[ "$(started)" = "${before}" ] || die "morzer backup restarted the service, which locks it: the data volume isn't copied live"

sudo morzer exec manager -- rm /data/network.sealed || die "could not remove network.sealed"
[ "$(state)" = setup ] || die "not in setup with network.sealed gone"
id=$(sudo morzer --json status | jq -r .data.installation_id)
out=$(sudo morzer restore --force --confirm "${id}" 2>&1) || die "morzer restore failed: ${out}"
[ "$(state)" = locked ] || die "the restore did not bring network.sealed back"
echo "20-backup.sh: morzer backup copied the data volume with the service running, and morzer restore brought it back"
