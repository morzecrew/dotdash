#!/usr/bin/env bash
# Subscriptions (the subscription parameter). With it on, client-config prints
# each device's URL alone, which serves exactly the links --full prints, base64,
# once the subscription service reports healthy, and with .json the Xray config
# --full prints, as JSON; a guessed URL gets the site's
# own 404; a device whose line is deleted loses its URL, and a device added
# gets one, each as soon as the secret is set; rotating subscription_key moves
# every URL; and with it off, none answers. A request a CDN marks as passed on
# gets the site's 404. Each answer names the subscription after the exit, its
# country's flag and IPv4 (Profile-Title), asked of the rig's stand-ins, as
# does the facts' exit score, and asks for a refresh every
# subscription_refresh hours (Profile-Update-Interval). The facts mark the
# exit direct while a direct line is in the group carrying IPv4, or while it
# was found before the lines last changed.
# After 45-revocation.sh, so the links served are those of its rotated keys.
# No URL or link is printed: a failure names the step, not the credentials.
# shellcheck source=/dev/null
. /rig/smoke-lib.sh
set -euo pipefail

# The relays secret by a document, as a manager's comes: applied, checked for
# health and rolled back as one operation, where secret set only restarts.
set_relays() { jq -Rs '{secrets: {relays: .}}' | sudo morzer config apply; }

domain=$(sudo docker exec "$(service_container caddy)" printenv DOMAIN)
fetch() { # <url> [curl options...]: the body, or nothing for anything but 200
  curl -fsS --max-time 10 --retry 5 --retry-delay 1 --retry-all-errors --cacert /rig/clients/root.pem \
    --resolve "${domain}:443:127.0.0.1" "${@:2}" "$1" 2>/dev/null || true
}
headers() { # <url> [curl options...]: the status line and headers, Date aside, sorted
  curl -s -o /dev/null -D - --max-time 10 --cacert /rig/clients/root.pem \
    --resolve "${domain}:443:127.0.0.1" "${@:2}" "$1" | tr -d '\r' | grep -vi '^date:' | sort || true
}
status() { # <url>: the status code alone
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 --cacert /rig/clients/root.pem \
    --resolve "${domain}:443:127.0.0.1" "$1" || true
}
url_of() { # [client]: the subscription URL client-config prints for it
  sudo morzer task run client-config --output ${1:+-- "$1"} | grep -m1 -E "^https://${domain}/[0-9a-f]{32}\$" || true
}
links_of() { # [client]: its vless:// links, which --full prints
  sudo morzer task run client-config --output -- --full ${1:+"$1"} | grep '^vless://' || true
}
health() { # the subscription service's health
  sudo docker inspect -f '{{.State.Health.Status}}' "$(service_container subscription)" 2>/dev/null || true
}
restore() {
  set_relays <<<"# none" >/dev/null 2>&1 || true
  [ -z "${lines:-}" ] || printf '%s\n' "${lines}" | sudo morzer secret set upstreams >/dev/null 2>&1 || true
  [ -z "${before:-}" ] || printf '%s\n' "${before}" | sudo morzer secret set vless_clients >/dev/null 2>&1 || true
  sudo morzer config unset subscription >/dev/null 2>&1 || true
  sudo morzer config unset exit_ipv4_url exit_info_url exit_score_url >/dev/null 2>&1 || true
  sudo morzer config unset happ_routing subscription_refresh >/dev/null 2>&1 || true
  sudo morzer config unset direct >/dev/null 2>&1 || true
  sudo morzer secret remove subscription_signing_key >/dev/null 2>&1 || true
}
trap restore EXIT

[ -z "$(url_of)" ] || die "client-config prints a subscription URL with the parameter off"
sudo morzer config set subscription=true >/dev/null || die "could not turn subscriptions on"
url=$(url_of)
[ -n "${url}" ] || die "client-config prints no subscription URL with the parameter on"
! grep -q '^vless://' <<<"$(sudo morzer task run client-config --output)" \
  || die "client-config prints links beside the subscription URL without --full"
for _ in $(seq 30); do [ "$(health)" = healthy ] && break; sleep 1; done
[ "$(health)" = healthy ] || die "the subscription service is not healthy: $(health)"
served=$(fetch "${url}" | base64 -d 2>/dev/null || true)
[ -n "${served}" ] || die "the subscription URL serves nothing"
[ "${served}" = "$(links_of)" ] || die "the subscription does not serve the links client-config prints"
echo "${0##*/}: client-config prints a device's URL alone, and it serves exactly its links"

# Restarted, the service writes every file again, each renamed over the old
# one, never deleted first: a live URL keeps answering throughout.
codes=$(mktemp)
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
(while :; do status "${url}" >>"${codes}"; echo >>"${codes}"; done) &
poll=$!
sudo docker restart "$(service_container subscription)" >/dev/null
for _ in $(seq 60); do
  grep -q '^subscription: ' <(sudo docker logs --since "${since}" "$(service_container subscription)" 2>&1) && break
  sleep 1
done
kill "${poll}"
wait "${poll}" 2>/dev/null || true
grep -q '^subscription: ' <(sudo docker logs --since "${since}" "$(service_container subscription)" 2>&1) ||
  die "the subscription service did not write the files again after a restart"
[ -s "${codes}" ] || die "the live URL was never asked while the service wrote the files again"
! grep -qvx 200 "${codes}" ||
  die "a live URL answered other than 200 while the service wrote the files again: $(sort "${codes}" | uniq -c | tr '\n' ' ')"
rm -f "${codes}"
echo "${0##*/}: a live URL keeps answering while the service writes the files again"

sudo morzer config set exit_ipv4_url=http://11.99.0.10:8000/ip4 exit_info_url=http://11.99.0.10:8000/info \
  exit_score_url=http://11.99.0.10:8000/score >/dev/null || die "could not point the title at the rig's stand-ins"
# The stand-in's exit, 203.0.113.7 in ZZ, whose flag is Z's regional indicator twice.
want="$(printf '\360\237\207\277\360\237\207\277') 203.0.113.7"
happ=(-A 'Happ/3.2.1')
title=
for _ in $(seq 30); do
  title=$(headers "${url}" "${happ[@]}" | sed -n 's/^profile-title: //Ip')
  [ "${title}" = "${want}" ] && break
  sleep 2
done
[ "${title}" = "${want}" ] || die "Happ does not get the subscription named after its exit: $(headers "${url}" "${happ[@]}" | grep -i '^profile-title' || echo none)"
echo "${0##*/}: Happ gets the subscription named after the exit, its country's flag and IPv4"
exit_fact=$(sudo morzer task run facts --output | jq -r '[.exit.flag, .exit.ipv4] | map(select(.)) | join(" ")') ||
  die "the facts task failed"
[ "${exit_fact}" = "${want}" ] || die "the facts carry not the exit the title shows: ${exit_fact:-none}"
echo "${0##*/}: the facts carry the exit as the title shows it, for the manager's topology"
# Whether the exit may be this server's own address, which the manager never
# looks up: not beside a direct line for IPv6 alone, once exit-title found the
# exit through the new lines; so with a direct line in the upstream group,
# which carries IPv4, behind the rig's (tags before a | with no spaces, and
# CRLF line ends, as the gate takes them); and an exit found before the lines
# last changed, through the old ones, whatever the new ones are.
direct_fact() { sudo morzer task run facts --output | jq -c .exit.direct; }
# exit-title asks again at start: then, a minute after the lines changed, the
# exit it finds is the new lines', dated by its ask.
fresh_exit() {
  local changed left container
  changed=$(sudo stat -c %Y /run/dotdash/secrets/upstreams)
  left=$((changed + 61 - $(date +%s)))
  [ "${left}" -le 0 ] || sleep "${left}"
  sudo docker restart "$(service_container exit-title)" >/dev/null || die "could not restart exit-title"
  container=$(service_container exit-title)
  for _ in $(seq 30); do
    [ "$(sudo docker exec "${container}" stat -c %Y /exit/title)" -ge $((changed + 60)) ] && return 0
    sleep 2
  done
  die "exit-title found no exit through the new lines"
}
lines=$(sudo cat /run/dotdash/secrets/upstreams)
printf '%s\nname=home6 group=ipv6 | direct\n' "${lines}" | sudo morzer secret set upstreams >/dev/null ||
  die "could not add a direct line for IPv6"
fresh_exit
[ "$(direct_fact)" = false ] || die "a direct line for IPv6 alone marks the IPv4 exit direct: $(direct_fact)"
printf '%s\nname=home group=upstream,ipv6|direct\n' "${lines}" | sed 's/$/\r/' | sudo morzer secret set upstreams >/dev/null ||
  die "could not add a direct line behind the rig's"
fresh_exit
[ "$(direct_fact)" = true ] || die "a direct line in the upstream group, CRLF, leaves the exit unmarked: $(direct_fact)"
printf '%s\n' "${lines}" | sudo morzer secret set upstreams >/dev/null || die "could not put the rig's line back"
lines=
[ "$(direct_fact)" = true ] || die "an exit found through the lines before, a direct one's, is not marked: $(direct_fact)"
echo "${0##*/}: the facts mark the exit direct while a line in the upstream group is, or it was found before the lines changed"
# The exit's score, the fields the manager reads from the stand-in's
# proxycheck.io v3 answer; exit_score_url=none drops it, and Xray's forward.
score_fact() { sudo morzer task run facts --output | jq -cS '.exit.score // empty'; }
want_score='{"hosting":true,"proxy":false,"risk":66,"type":"Hosting","vpn":true}'
score=
for _ in $(seq 30); do
  score=$(score_fact) || die "the facts task failed"
  [ "${score}" = "${want_score}" ] && break
  sleep 2
done
[ "${score}" = "${want_score}" ] || die "the facts carry not the exit's score as the stand-in gives it: ${score:-none}"
echo "${0##*/}: the facts carry the exit's score, its risk, network type and proxy, vpn and hosting flags"
sudo morzer config set exit_score_url=none >/dev/null || die "could not turn the exit's score off"
for _ in $(seq 30); do
  score=$(score_fact) || die "the facts task failed"
  [ -z "${score}" ] && break
  sleep 2
done
[ -z "${score}" ] || die "exit_score_url=none leaves the exit's score in the facts: ${score}"
! sudo grep -q '"title-score"' /etc/dotdash/application.yaml || die "exit_score_url=none leaves Xray's title-score forward"
echo "${0##*/}: exit_score_url=none asks nothing, and the facts carry no score"
# Any other app gets it base64-encoded after "base64:": apps on Apple's
# network stack read a header's plain bytes as Latin-1.
title=$(headers "${url}" -A 'Anywhere/1.0 CFNetwork/3826 Darwin/25.0.0' | sed -n 's/^profile-title: //Ip')
[ "${title}" = "base64:$(printf '%s' "${want}" | base64 -w0)" ] || die "another app does not get the exit base64-encoded: ${title:-none}"
echo "${0##*/}: any other app gets the exit base64-encoded, its flag intact"

config=$(sudo morzer task run client-config --output -- --full | sed -n '/^{$/,/^}$/p')
[ -n "${config}" ] || die "client-config --full prints no Xray config"
[ "$(fetch "${url}.json")" = "${config}" ] || die "<url>.json does not serve the Xray config client-config prints"
grep -qix 'content-type: application/json' <<<"$(headers "${url}.json")" || die "<url>.json is not served as JSON"
grep -qix 'cache-control: no-store' <<<"$(headers "${url}.json")" || die "<url>.json is served without Cache-Control: no-store"
[ "$(status "${url}.txt")" = 404 ] || die "a subscription URL with another extension is served"
[ "$(fetch "${url}" -H 'Accept: application/json')" = "${config}" ] ||
  die "the URL asked for as JSON does not serve the Xray config"
grep -qix 'content-type: application/json' <<<"$(curl -s -o /dev/null -D - --max-time 10 --cacert /rig/clients/root.pem \
  --resolve "${domain}:443:127.0.0.1" -H 'Accept: application/json' "${url}" | tr -d '\r')" ||
  die "the URL asked for as JSON is not served as JSON"
[ "$(fetch "${url}" -H 'Accept: */*' | base64 -d 2>/dev/null)" = "$(links_of)" ] ||
  die "the URL asked for as anything does not serve the links"
echo "${0##*/}: the URL asked for as JSON serves the Xray config, and asked otherwise the links"
echo "${0##*/}: <url>.json serves the device's Xray config, as JSON and no-store"

# subscription_signing_key: each config goes out in an envelope signed for its
# token, carrying the keys whose SHA-256 is the pin client-config prints;
# removed, the bare config again. A client checks the signatures themselves
# (client-smoke.d/15-pin.sh, and the image's own tests).
openssl rand -hex 32 | sudo morzer secret set subscription_signing_key >/dev/null || die "could not set subscription_signing_key"
pin=$(sudo morzer task run client-config --output | sed -n 's/^subscription_pin=//p' | head -1)
[ -n "${pin}" ] || die "client-config prints no subscription_pin with subscription_signing_key set"
[ "$(sudo morzer task run facts --output | jq -r .subscription_pin)" = "${pin}" ] ||
  die "the facts' subscription_pin is not the one client-config prints"
for _ in $(seq 30); do
  envelope=$(fetch "${url}.json")
  jq -e '.dotdash_subscription == 1' <<<"${envelope}" >/dev/null 2>&1 && break
  sleep 2
done
jq -e '.dotdash_subscription == 1 and (.issued | type) == "number" and (.sig | length) > 0' <<<"${envelope}" >/dev/null 2>&1 ||
  die "<url>.json is not a signed envelope with subscription_signing_key set"
[ "$(jq -S .body <<<"${envelope}")" = "$(jq -S . <<<"${config}")" ] ||
  die "the signed <url>.json does not hold the Xray config client-config prints"
[ "$(jq -r .key <<<"${envelope}" | base64 -d | openssl dgst -sha256 -binary | base64 -w0)" = "${pin}" ] ||
  die "the pin client-config prints is not that of the key <url>.json carries"
# The Ed25519 half, checked by openssl over the body as served and this URL's
# token, so a body changed after signing, or signed for another token, fails
# here. This openssl has no ML-DSA; the image's own tests check that half.
body=${envelope#*\"body\": }
body=${body%, \"key\": \"*}
work=$(mktemp -d)
jq -r .key <<<"${envelope}" | base64 -d >"${work}/key"
jq -r .sig <<<"${envelope}" | base64 -d >"${work}/sigs"
head -c 64 "${work}/sigs" >"${work}/sig"
{ printf '\x30\x2a\x30\x05\x06\x03\x2b\x65\x70\x03\x21\x00'; head -c 32 "${work}/key"; } >"${work}/pub.der"
printf 'dotdash-subscription-v1\n%s\n%s\n%s' "${url##*/}" "$(jq -r .issued <<<"${envelope}")" "${body}" >"${work}/signed"
openssl pkeyutl -verify -pubin -keyform DER -inkey "${work}/pub.der" -rawin -in "${work}/signed" -sigfile "${work}/sig" >/dev/null 2>&1 ||
  die "<url>.json's Ed25519 signature does not verify for its token"
rm -r "${work}"
# subscription_issued: every config issued at that time, not the service's
# start, so all servers of a group sign alike.
sudo morzer config set subscription_issued=1700000000 >/dev/null || die "could not set subscription_issued"
for _ in $(seq 30); do [ "$(fetch "${url}.json" | jq -r .issued)" = 1700000000 ] && break; sleep 2; done
[ "$(fetch "${url}.json" | jq -r .issued)" = 1700000000 ] || die "<url>.json is not issued at subscription_issued"
sudo morzer config unset subscription_issued >/dev/null || die "could not unset subscription_issued"
sudo morzer secret remove subscription_signing_key >/dev/null || die "could not remove subscription_signing_key"
for _ in $(seq 30); do [ "$(fetch "${url}.json")" = "${config}" ] && break; sleep 2; done
[ "$(fetch "${url}.json")" = "${config}" ] || die "with subscription_signing_key removed, <url>.json is not the bare config again"
! sudo morzer task run client-config --output | grep -q '^subscription_pin=' || die "client-config prints a pin with no signing key"
[ "$(sudo morzer task run facts --output | jq -r .subscription_pin)" = "" ] || die "the facts report a pin with no signing key"
echo "${0##*/}: subscription_signing_key signs <url>.json for its token, at subscription_issued when set, and client-config and the facts give the pin it verifies under"

headers "${url}" | grep -qi '^routing:' && die "a subscription sends Happ's routing header with happ_routing none"
profile='{"Name": "dotdash-smoke", "GlobalProxy": "true", "DirectSites": [], "DirectIp": ["geoip:private"]}'
sudo morzer config set "happ_routing=${profile}" >/dev/null || die "could not set happ_routing"
want="happ://routing/onadd/$(printf '%s' "${profile}" | base64 -w 0)"
for _ in $(seq 30); do
  got=$(headers "${url}" | sed -n 's/^routing: //Ip')
  [ "${got}" = "${want}" ] && break
  sleep 2
done
[ "${got}" = "${want}" ] || die "the subscription's routing header is not happ_routing, base64-encoded: ${got:-none}"
sudo morzer config unset happ_routing >/dev/null || die "could not unset happ_routing"
echo "${0##*/}: happ_routing goes out in Happ's routing header, base64-encoded, and none sends none"

# How often the apps that read it fetch the subscription again, in hours.
refresh() { headers "${url}" | sed -n 's/^profile-update-interval: //Ip'; }
[ "$(refresh)" = 6 ] || die "a subscription asks for a refresh other than every 6 hours by default: $(refresh)"
! sudo morzer config set subscription_refresh=25 >/dev/null 2>&1 || die "subscription_refresh=25 was taken"
sudo morzer config set subscription_refresh=12 >/dev/null || die "could not set subscription_refresh"
for _ in $(seq 30); do
  got=$(refresh)
  [ "${got}" = 12 ] && break
  sleep 2
done
[ "${got}" = 12 ] || die "a subscription's Profile-Update-Interval does not follow subscription_refresh: ${got:-none}"
sudo morzer config unset subscription_refresh >/dev/null || die "could not unset subscription_refresh"
echo "${0##*/}: a subscription asks for a refresh every subscription_refresh hours, 6 by default"

locked() { sudo morzer task run client-config --output -- --local-auth | sed -n '/^{$/,/^}$/p'; }
first=$(locked)
jq -e '.inbounds | length == 1 and .[0].port == 10808 and .[0].settings.auth == "password"
  and (.[0].settings.accounts[0].pass | length) == 32' <<<"${first}" >/dev/null ||
  die "client-config --local-auth prints no Xray config with a password on its one local inbound"
[ "$(locked)" = "${first}" ] || die "client-config --local-auth prints another password on another run"
[ "$(fetch "${url}.json")" = "${config:-$(sudo morzer task run client-config --output -- --full | sed -n '/^{$/,/^}$/p')}" ] ||
  die "--local-auth changed the Xray config a subscription serves"
echo "${0##*/}: --local-auth puts the same password on the one local inbound every run, and leaves the subscription's config alone"

# An app on Apple's network stack, by its User-Agent, gets the links with
# Safari's hello; any other app, Chrome's, as above.
apple=$(fetch "${url}" -A 'Shadowrocket/2.2.60 CFNetwork/1568.100.1 Darwin/24.0.0' | base64 -d 2>/dev/null || true)
[ "${apple}" = "$(links_of | sed 's/&fp=chrome&/\&fp=safari\&/g')" ] ||
  die "an Apple app's subscription is not its links with fp=safari"
grep -q '&fp=safari&' <<<"${apple}" || die "an Apple app's links carry no fp=safari"
! grep -q 'fp=safari' <<<"${served}" || die "an app off Apple's stack got fp=safari"
echo "${0##*/}: an Apple app's subscription carries Safari's hello, any other Chrome's"

grep -qix 'cache-control: no-store' <<<"$(headers "${url}")" || die "a subscription is served without Cache-Control: no-store"
echo "${0##*/}: a subscription is served no-store, so nothing between keeps a copy"

# A request a CDN passed on, which says so in a header, gets the site's 404;
# cdn-check, with no CDN set, says there is none.
marked() { # <header>: the status of the URL asked with it
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 --cacert /rig/clients/root.pem \
    --resolve "${domain}:443:127.0.0.1" -H "$1" "${url}" || true
}
for h in 'X-Forwarded-For: 203.0.113.9' 'Via: 1.1 edge' 'X-Real-IP: 203.0.113.9' 'Forwarded: for=203.0.113.9'; do
  [ "$(marked "$h")" = 404 ] || die "a subscription request marked as passed on (${h%%:*}) is served"
done
[ -n "$(fetch "${url}")" ] || die "the subscription no longer answers a device asking directly"
grep -qx 'no CDN in front of this server or its relays' <<<"$(sudo morzer task run cdn-check --output)" ||
  die "cdn-check does not say there is no CDN"
echo "${0##*/}: a subscription request a CDN marks as passed on gets the site's 404"

# The decoy cdn-check fetches holds the rest of its name's hash, which tells it
# from a site that answers any path, as an app behind it may.
sum=$(printf '%s:cdn-check' "$(sudo cat /run/dotdash/secrets/subscription_key)" | sha256sum)
[ "$(fetch "https://${domain}/$(cut -c1-32 <<<"${sum}")")" = "$(cut -c33-64 <<<"${sum}")" ] ||
  die "the decoy does not hold what cdn-check knows it by"
echo "${0##*/}: the decoy holds what cdn-check knows it by"

# An own-site relay fetches the subscription for devices inside the
# restricted network: client-config adds that URL, the same token, under the
# server's; a relay on a borrowed site, without xhttp=, gets none.
printf '%s\n%s\n' "relay/1 a 0123456789abcdef relay-a.test site-a.test pbkA000000000000000000000000000000000000000 0011223344556677 mlkem768x25519plus.native.0rtt.a" \
  "relay/1 b fedcba9876543210 198.51.100.7 relay-b.test pbkB000000000000000000000000000000000000000 8899aabbccddeeff mlkem768x25519plus.native.0rtt.b xhttp=00112233445566778899aabbccddeeff" | set_relays >/dev/null
text=$(sudo morzer task run client-config --output)
[ "$(grep -m1 '^https://' <<<"${text}")" = "${url}" ] || die "the server's URL is no longer the first a device gets"
grep -qx "through the relay relay-b.test: https://relay-b.test/${url##*/}" <<<"${text}" ||
  die "client-config prints no URL through the own-site relay"
! grep -q 'site-a.test' <<<"${text}" || die "a relay on a borrowed site got a subscription URL"
set_relays <<<"# none" >/dev/null
echo "${0##*/}: an own-site relay adds the same subscription through it; a borrowed site, none"

guess="https://${domain}/$(random | cut -c1-32)"
[ "$(status "${guess}")" = 404 ] || die "a guessed subscription URL is not a 404"
[ "$(headers "${guess}")" = "$(headers "https://${domain}/$(random | cut -c1-12)")" ] \
  || die "a guessed subscription URL answers otherwise than any missing page"
echo "${0##*/}: a guessed URL gets the site's own 404"

before=$(sudo cat /run/dotdash/secrets/vless_clients)
spare=$(cat /proc/sys/kernel/random/uuid)
# A desktop, as the kind after its name says: the image takes the line.
printf '%s\n%s spare desktop\n' "${before}" "${spare}" | sudo morzer secret set vless_clients >/dev/null \
  || die "a line ending in a device's kind was refused"
spare_url=$(url_of spare)
[ -n "${spare_url}" ] && [ "$(fetch "${spare_url}" | base64 -d 2>/dev/null)" = "$(links_of spare)" ] \
  || die "a device added to vless_clients gets no subscription"
printf '%s\n' "${before}" | sudo morzer secret set vless_clients >/dev/null
[ "$(status "${spare_url}")" = 404 ] || die "a deleted device's subscription still answers"
[ "$(status "${spare_url}.json")" = 404 ] || die "a deleted device's Xray config still answers"
[ -n "$(fetch "${url}")" ] || die "deleting one device's line took another's subscription"
echo "${0##*/}: a device added gets a subscription, and a deleted one loses it"

sudo morzer secret rotate subscription_key >/dev/null || die "could not rotate subscription_key"
moved=$(url_of)
[ -n "${moved}" ] && [ "${moved}" != "${url}" ] || die "rotating subscription_key did not move the URL"
[ "$(status "${url}")" = 404 ] || die "the URL from before the rotation still answers"
[ "$(fetch "${moved}" | base64 -d 2>/dev/null)" = "$(links_of)" ] || die "the moved URL does not serve the links"
echo "${0##*/}: rotating subscription_key moves every URL"

sudo morzer config set subscription=false >/dev/null
[ "$(status "${moved}")" = 404 ] || die "a subscription still answers with the parameter off"
echo "${0##*/}: with subscriptions off, none answers"
