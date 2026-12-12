#!/usr/bin/env bash
# The links task shows the stand-in's dotdash-1-reality up once probed.
# link pins one link: every rule that went to the dotdash balancer names
# dotdash-1-reality instead, and the proxy port gets out through it. A link
# the subscription lacks fails the health check, so `config set` is refused
# and the pin before it stays. Unset, the balancer again.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

fetch() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 8 --proxy http://127.0.0.1:7890 \
    https://www.gstatic.com/generate_204 || true
}
to() { # where the rules that once took the balancer send to
  sudo jq -c '[.routing.rules[] | select(.balancerTag == "dotdash" or (.outboundTag // "" | startswith("dotdash-")))
    | .balancerTag // .outboundTag] | unique' /etc/dotdash-client/config.json
}

# The links task lists the stand-in's link once it has been probed.
for _ in $(seq 40); do
  out=$(sudo morzer task run links --output 2>&1) && grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" && break
  sleep 3
done
grep -Eq '^dotdash-1-reality +up +[0-9]+ ms' <<<"${out}" || die "the links task does not show dotdash-1-reality up: ${out}"

sudo morzer config set link=dotdash-1-reality >/dev/null || die "link=dotdash-1-reality was refused"
[ "$(to)" = '["dotdash-1-reality"]' ] || die "link=dotdash-1-reality: the rules send to $(to)"
for _ in $(seq 30); do [ "$(fetch)" = 204 ] && break; sleep 2; done
[ "$(fetch)" = 204 ] || die "link=dotdash-1-reality: the proxy port does not get out through it"

rc=0
sudo timeout 300 morzer config set link=dotdash-none >/dev/null 2>&1 || rc=$?
[ "${rc}" != 124 ] || die "link=dotdash-none was neither taken nor refused within 5 minutes"
[ "${rc}" != 0 ] || die "link=dotdash-none, a link the subscription lacks, was taken"
[ "$(to)" = '["dotdash-1-reality"]' ] || die "link=dotdash-none refused, but the rules send to $(to)"

sudo morzer config unset link >/dev/null
[ "$(to)" = '["dotdash"]' ] || die "link unset: the rules send to $(to), not the balancer"
for _ in $(seq 30); do [ "$(fetch)" = 204 ] && break; sleep 2; done
[ "$(fetch)" = 204 ] || die "link unset: the proxy port does not get out"
echo "17-link.sh: the links task lists the links; link sends every rule through one link, refuses one the subscription lacks, and unset hands back to the balancer"
