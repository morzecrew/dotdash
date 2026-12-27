#!/usr/bin/env bash
# The client's apps profile (bundles/client/compose/apps.yaml) where Docker loads
# AppArmor, as Debian's and Ubuntu's do and the smoke's rig doesn't: with the
# profile's rights on top of tun's, the pinned Xray finds this user's curl by
# name, and under Docker's own AppArmor profile it doesn't. Needs no install:
# Xray with an HTTP port on loopback and one rule, which blocks curl.
#
# Invoked as: client-apps.sh, on a machine whose Docker loads AppArmor.
set -euo pipefail
cd "$(dirname "$0")/../.."

die() { echo "${0##*/}: $*" >&2; exit 1; }
docker info --format '{{.SecurityOptions}}' | grep -q name=apparmor || die "this Docker loads no AppArmor, so there is nothing to tell"
XRAY=$(sed -n 's/^  xray: //p' bundles/client/manifest.yaml)
[ -n "${XRAY}" ] || die "bundles/client/manifest.yaml pins no xray image"
W=$(mktemp -d)
export XRAY W
files=()
compose() { docker compose -p client-apps "${files[@]}" "$@"; }
restore() {
  [ -z "${web:-}" ] || kill "${web}" 2>/dev/null || true
  [ "${#files[@]}" = 0 ] || compose down -t 1 >/dev/null 2>&1 || true
  rm -rf "${W}"
}
trap restore EXIT

mkdir "${W}/etc" "${W}/www"
echo ok >"${W}/www/index.html"
python3 -m http.server --bind 127.0.0.1 --directory "${W}/www" 18091 >/dev/null 2>&1 &
web=$!
cat >"${W}/etc/config.json" <<'EOF'
{"log": {"loglevel": "info"},
 "inbounds": [{"tag": "proxy", "listen": "127.0.0.1", "port": 18090, "protocol": "http"}],
 "outbounds": [{"tag": "direct", "protocol": "freedom"}, {"tag": "block", "protocol": "freedom", "settings": {"firewall": [{"action": "block", "delay": 0, "logLevel": "none"}]}}],
 "routing": {"rules": [{"type": "field", "ruleTag": "app", "process": ["curl"], "outboundTag": "block"}]}}
EOF
chmod -R a+rX "${W}"
# Xray's service as compose.yaml and tun.yaml have it, less TUN.
cat >"${W}/tun.yaml" <<'EOF'
services:
  xray:
    image: ${XRAY}
    user: "0:65531"
    read_only: true
    cap_drop: [ALL]
    cap_add: [NET_ADMIN, DAC_OVERRIDE, NET_BIND_SERVICE]
    security_opt: ["no-new-privileges:true"]
    network_mode: host
    tmpfs: ["/run/xray:mode=0700,uid=65532,gid=65532"]
    volumes: ["${W}/etc:/etc/xray:ro"]
EOF
cat >"${W}/docker-apparmor.yaml" <<'EOF'
services:
  xray:
    security_opt: !override ["no-new-privileges:true"]
EOF

curl_gets() { curl -s -o /dev/null -w '%{http_code}' --noproxy '' --max-time 5 -x http://127.0.0.1:18090 http://127.0.0.1:18091/ || true; }
python_gets() {
  python3 -c 'import urllib.request as r
print(r.build_opener(r.ProxyHandler({"http": "http://127.0.0.1:18090"})).open("http://127.0.0.1:18091/", timeout=5).status)' 2>/dev/null || true
}
up() { # Xray under the files, answering a program no rule names
  compose up -d >/dev/null 2>&1 || die "Xray did not start: $(compose logs 2>&1 | tail -5)"
  for _ in $(seq 20); do [ "$(python_gets)" = 200 ] && return 0; sleep 1; done
  die "Python did not get through Xray: $(compose logs 2>&1 | tail -5)"
}

files=(-f "${W}/tun.yaml" -f bundles/client/compose/apps.yaml)
up
[ "$(curl_gets)" != 200 ] || die "under the apps profile, the rule did not find curl: $(compose logs 2>&1 | grep -i process | tail -3)"
grep -qF 'Hit route rule: [app]' <<<"$(compose logs 2>&1)" || die "curl got nothing, but not by the rule: $(compose logs 2>&1 | tail -5)"
compose down -t 1 >/dev/null 2>&1

files+=(-f "${W}/docker-apparmor.yaml")
up
[ "$(curl_gets)" = 200 ] || die "under Docker's own AppArmor profile, curl was found: apps.yaml no longer needs apparmor=unconfined"
echo "${0##*/}: with the apps profile's rights a rule finds a program under AppArmor, and not without apparmor=unconfined"
