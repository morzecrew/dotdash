#!/usr/bin/env bash
# The own-site profile, deprecated: accepted, and adds nothing, as every
# relay has its own site. The rig installs the relay with it (init-args),
# as a relay of 0.28 under own-site has it, and smoke-update updates one so
# from the published release: dropping it changes nothing the relay
# renders, and setting it again, beside another profile too, is taken. The
# hooks after this one in its wave run without it; the other waves' with it,
# which renders the same.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

rendered() { sudo sha256sum /etc/dotdash-relay/xray.json /etc/dotdash-relay/gateway.json /etc/dotdash-relay/caddy.env; }
before=$(rendered)
sudo morzer config unset installation.profile >/dev/null || die "could not drop the own-site profile the rig installed with"
[ "$(rendered)" = "${before}" ] || die "dropping the own-site profile changed what the relay renders"
sudo morzer config set installation.profile=own-site,device-traffic >/dev/null || die "own-site beside device-traffic was refused"
sudo morzer config set installation.profile=own-site >/dev/null || die "the own-site profile was refused"
[ "$(rendered)" = "${before}" ] || die "the own-site profile changed what the relay renders"
sudo morzer config unset installation.profile >/dev/null || die "could not drop the own-site profile"
echo "${0##*/}: the own-site profile is taken, alone and beside another, and changes nothing the relay renders"
