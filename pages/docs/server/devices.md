# Devices

Each device has its own id, a `<uuid> [name [desktop|mobile]]` line in the
`vless_clients` secret. `init` creates the first; add one per device:

```sh
uuidgen                                          # a new id
sudo EDITOR=nano morzer secret edit vless_clients  # add "<uuid> phone"; Xray restarts on save
```

### Desktops

A device whose line ends in `desktop` gets no CDN link: neither through the
CDNs in front of the server (`cdn_hosts`) nor through a relay's (its `cdn=`
and `origin=`), and nothing through a relay that offers CDN links alone.
CDNs are for restricted mobile networks, and some are paid by the gigabyte,
where a desktop moves the most. Its other links stay. `mobile`, or no word,
gets every link.

```text
0593b52c-b345-41cb-96b8-134724f6ca65 phone
1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b laptop desktop
```

A changed kind reaches the device with its next subscription fetch. It
picks links, it doesn't lock any: a CDN link the device already holds, handed
over by hand, still works. A kind needs a name before it.

## Links and the Xray config

```sh
sudo morzer task run client-config --output             # every device
sudo morzer task run client-config --output -- phone    # one
```

Per device it prints:

- an XHTTP link and a REALITY link, `s1 · xhttp` and `s1 · reality`,
  for each server; `s1 · xhttp+reality` with
  [XHTTP with REALITY](xhttp-reality.md) on; `s1 · kcp` with
  [mKCP](mkcp.md) on; `s1 · hy2` with [Hysteria2](hysteria2.md) on; and
  `r1 · reality` for each [relay](../relay/index.md), with
  `r1 · xhttp` before it through each relay's site,
  `r1 · cdn` after that through each
  [CDN in front of it](cdn.md#in-front-of-a-relay), `r1 · hy2`
  after it through a relay with Hysteria2, and `r1 · kcp`
  through a relay with mKCP; `s1 · cdn` through each CDN in front of the
  server. XHTTP comes first everywhere: an app tends to
  try the first link, and REALITY over raw TCP is the transport blocked most
  often. A link is named `<route> · <transport>`, without the device's name:
  its subscription is its own, and the app shows the protocol beside it.
  The route is the server group's [`name`](parameters.md) (`s1`), or `server`
  while it has none, and a relay's name (`r1`), which every `relay/1` line
  carries. Where there are several, each is numbered, `s1 2 · xhttp`,
  `r1 · cdn 2`: a server by its place in `servers`, a CDN by its place in
  `cdn_hosts` (or in its relay's `cdn=`), the same on every device, so an
  app shows no host name. A CDN host [`cdn_names`](cdn.md#names-in-devices-links)
  names goes by that name instead, `r1 · edge a`;
- an Xray config for v2rayN or v2rayNG (as a custom config) that uses
  whichever link answers fastest, drops a dead one within about 30 s, and
  falls back to the [DNS tunnel](dns-tunnel.md) when it is on, or to a
  `standby` relay's links, unchecked until then, when there is one.

!!! warning "The output is a password"
    Anyone holding a device's links can use the server as that device.

`--relay <name>` prints only what goes through that relay: its subscription
URL, and with `--full` its links, for a device to take by hand. The device's
subscription still carries every relay it gets:

```sh
sudo morzer task run client-config --output -- --relay r1 phone
```

A relay every path of which is off in `relay_flags`, a burnt one or a spare
the [manager](../manager/blocking.md#burnt-relays) holds back, gives no link and no
subscription URL.

As QR codes in the terminal, with `qrencode`:

```sh
sudo morzer task run client-config --output -- phone | grep '^vless://' |
  while read -r link; do qrencode -t ansiutf8 "$link"; done
```

How each app handles DNS: [DNS on devices](device-dns.md).

### A device in two server groups

A device is in one group. A phone that uses two, say `a` and `b`, is a
device in each: a line in each group's `vless_clients`, with an id of its own
in each, since a relay serving both drops an id two groups list. Each
group's `client-config` prints the device's links to that group alone, and
with subscriptions on, a URL of that group's, so the app holds two
subscriptions. Happ and Hiddify show each one's name, its exit. The links
through a relay that serves both carry its name in each, `r1 · reality`,
and take the device to the group of the subscription they came in.

### Apps that look for a VPN

Some apps on a phone look for a VPN, and refuse to run or report it. One way
they look is to try the local proxy ports an app like v2rayNG opens: with no
password there, they get through, and see the exit's address.

- **v2rayNG with links or a subscription:** in its settings, set a "Local
  proxy username" and "password" (any you like); v2rayNG then puts them on its
  own local proxy. Keep such apps off the proxy with its per-app settings.
- **v2rayNG with the Xray config:** print the config with `--local-auth`:

    ```sh
    sudo morzer task run client-config --output -- --local-auth phone
    ```

    Its local SOCKS takes the user `dotdash` and a password printed with it,
    the same on every run. Enter both in v2rayNG's settings, or the device
    gets nowhere. It has no HTTP proxy on 10809, which only v2rayN's system
    proxy uses: give v2rayN the plain config.
- An app kept off the proxy can still tell that a VPN is on from the phone's
  network interfaces. Only putting it in a separate work profile or user
  hides that.

## Subscriptions

With subscriptions on, each device gets one URL instead, and fetches its
links from it:

```sh
sudo morzer config set subscription=true
sudo morzer task run client-config --output -- phone           # its URL only
sudo morzer task run client-config --output -- --full phone    # plus links and the Xray config
```

- Add the URL as a subscription in the app (v2rayN, v2rayNG, Hiddify, Happ,
  Streisand) and refresh every few hours: revocations, key rotations and new
  relays then reach devices with nothing to resend. The URL asks for a fetch
  every `subscription_refresh` hours, 1 to 24, 6 by default
  (`Profile-Update-Interval`), which the apps that read it (Happ, Hiddify)
  follow on their own; in the others, turn on automatic updates. A shorter
  one gets a change to devices sooner, for a fetch more often from each; the
  [manager](../manager/index.md) sets it on every server from Settings, General:

    ```sh
    sudo morzer config set subscription_refresh=2
    ```
- **Happ's routing:** `happ_routing` takes a routing profile in Happ's own
  JSON, and every subscription then carries it. Happ adds it, turns it on, and
  takes it again with each refresh, so the sites and addresses it lists as
  direct go around the tunnel on every Happ device: quicker, and they never
  see the server's exit. Other apps ignore it. For example, with a geosite
  list of your country's sites (any `geosite.dat` with one, by URL):

    ```sh
    sudo morzer config set --set-file happ_routing=- <<'END'
    {"Name": "dotdash", "GlobalProxy": "true",
     "Geositeurl": "https://example.net/geosite.dat", "Geoipurl": "https://example.net/geoip.dat",
     "DirectSites": ["geosite:<your-list>"], "DirectIp": ["geoip:private", "geoip:<your-list>"],
     "DomainStrategy": "IPIfNonMatch"}
    END
    ```

    Happ fetches the geo files itself, at most weekly. `none` stops sending
    it; a device keeps the profile it has until it is removed in the app.
- An app on Apple's network stack (its User-Agent names CFNetwork, Darwin, iOS
  or macOS, as Shadowrocket's, Streisand's and Happ's on iOS do) gets the links
  with Safari's TLS hello (`fp=safari`), as its own platform sends; every other
  app, Chrome's. A Chrome hello from an iPhone fits neither its network stack
  nor its browser.
- The apps that show a subscription's name show the server's exit, as the
  sites the device visits see it, its country's flag and IPv4 address, in
  place of the server's domain. Happ gets it as plain UTF-8; every other app
  base64-encoded after `base64:`, as those apps read it, since the ones on
  Apple's network stack read a plain name as Latin-1 and show the flag as
  `ð±ð»`. The server asks for it
  through the upstreams every ten minutes (`exit_ipv4_url`, `exit_info_url`),
  so after a line fails over, the next refresh shows the new exit. With
  `upstream_mode=balance` the exit changes between connections, and the name
  shows one of them.
- Hiddify reads XHTTP links with its own core, which takes `mode=auto` as
  `packet-up` and ignores a `mode` in the link: long uploads through them can
  hang there. In Hiddify, use the REALITY or Hysteria2 link: not a Hysteria2
  link pinned to [its own certificate](hysteria2.md#its-own-certificate),
  which Hiddify can't check.
- The same URL, asked with `Accept: application/json`, serves the device's
  Xray config: the [client bundle](../client/index.md) runs Xray on it on a
  Linux machine for you. On its REALITY links, the device's UDP flows share
  a few connections (XUDP Mux) rather than opening one each. On every TCP
  link, a connection whose sent data goes unacknowledged for 15 seconds is
  given up and redialled: a connection the network has frozen, which XHTTP
  would otherwise keep sending requests down for a minute.
- A URL is as secret as the links. `sudo morzer secret rotate subscription_key`
  moves every URL; any other path gets the site's 404.
- A [relay](../relay/install.md#8-devices) serves the
  same subscription inside the restricted network: `client-config` adds a
  `through the relay …` URL under the servers'. Each server of the group
  serves it too, and `client-config` prints each one's. An app takes one URL,
  so give a device inside the restricted network a relay's, and have it
  [refresh through the tunnel](#refreshing-through-the-tunnel); a
  [client machine](../client/index.md) takes them all, and tries each in turn.
- Never give a device its subscription through a [CDN](cdn.md): the CDN
  would read every link.

The official sing-box apps, Karing and NekoBox can't connect to dotdash: they
lack VLESS Encryption and the key share Xray's REALITY requires.

### Refreshing through the tunnel

A direct refresh shows the subscription's host to the network, and through a
relay hands the token to anyone passing for the relay with its certificate
(or, on a device that trusts a root certificate the network holds, to the
network). Through the tunnel it shows nothing new, unless the link is
Hysteria2, which that certificate opens too.

| App | Setting | Source |
| --- | --- | --- |
| dotdash-client | none needed: [through dotdash](../client/index.md#the-subscription), directly when that fails | this repository |
| v2rayN | **Subscription Group** → **Update subscriptions with proxy**; its automatic updates take the proxy too | [7.25.6](https://github.com/2dust/v2rayN/blob/7.25.6/v2rayN/ServiceLib/Handler/SubscriptionHandler.cs) |
| v2rayNG | none needed: through its local proxy while connected, directly otherwise; keep **Settings** → **Core Settings** → **Enable local proxy** on, as it is by default | [2.3.15](https://github.com/2dust/v2rayNG/blob/2.3.15/V2rayNG/app/src/main/java/com/v2ray/ang/handler/AngConfigManager.kt) |
| Hiddify | none: through the tunnel in the **VPN** service mode, directly in the proxy ones | [5.9.15](https://github.com/hiddify/hiddify-core/blob/v5.9.15/v2/hcore/fetch_url.go), read from source, not tested |
| Happ | not confirmed: its developer docs imply refreshes go through the VPN while it is on, and name no setting | [docs](https://www.happ.su/main/dev-docs/app-management) |
| Streisand, Shadowrocket, v2RayTun, V2Box, FoXray | not confirmed | – |
| Karing | **Download Channel** on a profile's edit page, but it can't connect to dotdash | [1.2.26](https://github.com/KaringX/karing/blob/v1.2.26.2934/lib/screens/my_profiles_edit_screen.dart) |

- dotdash-client, v2rayN and v2rayNG fall back to a direct fetch when the
  one through the tunnel fails, as while the tunnel is down.
- Through the tunnel, a refresh still follows the app's rules: one that sends
  the host directly, such as a rule for your country's addresses, which a
  relay is among, takes it around the tunnel. dotdash-client sends its
  refresh to dotdash whatever its rules say.
- **The first fetch** can't go through a tunnel that isn't up yet: it goes
  directly, or through a relay's URL. To keep even that one inside, hand the
  device its links first (`--full`, as [QR codes](#links-and-the-xray-config)),
  connect, then add the subscription, refresh it through the tunnel, and
  delete the links added by hand.

## Pools

Every device gets every [relay](../relay/index.md) and [CDN](cdn.md) host, so
one leaked device gives away all of them. Pools split them: a device in a
pool gets its pool's relays and CDN hosts, and those in no pool. One line per
pool in the `pools` parameter: the pool's name, then its devices (their names
as written in `vless_clients`), relay hosts (as in `relays`) and CDN hosts,
a relay's own (its `cdn=` names) included:

```sh
sudo morzer config edit pools
```

```text
family  mom dad relay1.example.net cdn1.example.net
friends anna boris relay2.example.net
```

- A device in no pool, or without a name, gets every relay and CDN host, as
  before. A relay or CDN host in no pool goes to every device.
- A relay's CDN hosts go only to devices that get the relay.
- A device, relay or CDN host may be in several pools.
- `client-config` and the subscriptions follow the change. A device that
  fetched its links before keeps them until it refreshes, and a device's
  links work through any relay, so pools hide entry points rather than lock
  devices out of them.
- `client-config` names a member that matches no device, relay or CDN host:
  a typo would otherwise leave a device in no pool, and so give it everything.

Replacing a pool's relay then means new links only for that pool's devices.

## Keeping the servers out of devices' links

Pools hide relays and CDN hosts, but every device still gets the servers'
own links, so one leaked device gives away every server. With `direct=false`
nothing the servers hand devices holds a server's address:

```sh
sudo morzer config set direct=false
```

- Links and the Xray config go through relays and CDN hosts only.
- The subscription URL is printed only through relays, never on the
  server's domain; a relay before 0.29 on a borrowed site serves none.
- The DNS tunnel goes: its zone is delegated to a server, so a lookup of it
  names the address.
- Subscriptions are still named after the exit, which any site that shows a
  visitor's IP shows the device anyway. A
  [`direct` line](upstreams.md#no-upstream-this-servers-own-address) in
  `upstreams` makes the exit the server's own address: only an exit
  elsewhere keeps it from devices.
- A device that gets no relay and no CDN host gets no links, and one with no
  relay that serves subscriptions no subscription URL. `client-config` names each.

Set it on every server alike: they print the same links. Relays then take
the risk, and a burnt one is replaced the way a pool's is, while the servers
keep their addresses. As with pools, a device that knew a server's address
still reaches it: `direct=false` hides the servers, it does not lock devices
out. To hide them from such a device too, rotate the shared keys as for
[revoking](#revoking-a-device) one.

## Revoking a device

Delete its line from `vless_clients`. A revoked device still knows the
shared keys; to hide the server from it too, rotate them and resend links
(subscriptions pick them up):

```sh
sudo morzer secret rotate reality_key
sudo morzer secret rotate vless_seed
```

With [several servers](several-servers.md), delete it on each.
[Relays](../relay/index.md) follow within a minute; one it is still connected
through restarts its Xray to cut it off.
