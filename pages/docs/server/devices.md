# Devices

Each device is a line in the `vless_clients` secret. This page covers adding
devices, handing them links or a subscription, limiting what each one gets,
and revoking one.

## Add a device

A line is `<uuid> [name [desktop|mobile]]`. `init` creates the first. Add one
per device:

```sh
uuidgen                                            # a new id
sudo EDITOR=nano morzer secret edit vless_clients  # add "<uuid> phone"; Xray restarts on save
```

### Desktops

A line ending in `desktop` gets no CDN link, through the server's CDNs
(`cdn_hosts`) or a relay's (`cdn=`, `origin=`), and nothing through a relay
that offers CDN links alone. CDNs are for restricted mobile networks, and
some charge by the gigabyte. `mobile`, or no word, gets every link. A kind
needs a name before it.

```text
0593b52c-b345-41cb-96b8-134724f6ca65 phone
1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b laptop desktop
```

A changed kind reaches the device with its next subscription fetch. It only
picks links: a CDN link the device already holds still works.

## Links and the Xray config

```sh
sudo morzer task run client-config --output             # every device
sudo morzer task run client-config --output -- phone    # one
```

For each device it prints its links and an Xray config.

!!! warning "The output is a password"
    Anyone holding a device's links can use the server as that device.

A link is named `<route> · <transport>`. The route is the server group's
[`name`](parameters.md) (`s1`), or `server` while it has none, or a relay's
name (`r1`). XHTTP links come first.

| Link | When |
| --- | --- |
| `s1 · xhttp`, `s1 · reality` | for each server |
| `s1 · xhttp+reality`, `s1 · kcp`, `s1 · hy2` | with [XHTTP with REALITY](xhttp-reality.md), [mKCP](mkcp.md) or [Hysteria2](hysteria2.md) on |
| `r1 · xhttp`, `r1 · reality` | for each [relay](../relay/index.md), XHTTP through its site |
| `r1 · cdn` | through each [CDN in front of the relay](cdn.md#in-front-of-a-relay) |
| `r1 · hy2`, `r1 · kcp` | through a relay with Hysteria2 or mKCP |
| `s1 · cdn` | through each CDN in front of the server |

Several of a kind are numbered, `s1 2 · xhttp`, `r1 · cdn 2`: a server by
its place in `servers`, a CDN by its place in `cdn_hosts` or the relay's
`cdn=`, the same on every device. A CDN host in
[`cdn_names`](cdn.md#names-in-devices-links) shows that name instead,
`r1 · edge a`.

The Xray config, for v2rayN or v2rayNG as a custom config, uses whichever
link answers fastest and drops a dead one within about 30 s. It falls back
to the [DNS tunnel](dns-tunnel.md) when that is on, or to a `standby`
relay's links, unchecked until then.

`--relay <name>` prints only that relay's subscription URL, and with
`--full` its links, for a device to take by hand. The device's subscription
still carries every relay it gets:

```sh
sudo morzer task run client-config --output -- --relay r1 phone
```

A relay with every path off in `relay_flags`, such as a burnt one or a spare
the [manager](../manager/blocking.md#burnt-relays) holds back, gives no link
and no subscription URL.

As QR codes in the terminal, with `qrencode`:

```sh
sudo morzer task run client-config --output -- phone | grep '^vless://' |
  while read -r link; do qrencode -t ansiutf8 "$link"; done
```

How each app handles DNS: [DNS on devices](device-dns.md).

### A device in two server groups

A phone that uses groups `a` and `b` is a device in each: a line in each
group's `vless_clients`, with a different id in each, since a relay serving
both drops an id two groups list. Each group's `client-config` prints only
its own links and subscription URL, so the app holds two subscriptions.
Links through a relay that serves both lead to the group of the
subscription they came in.

### Apps that look for a VPN

Some phone apps refuse to run, or report it, when they find a VPN. One way
they look is to try the local proxy ports of an app like v2rayNG: with no
password there, they see the exit's address.

- **v2rayNG with links or a subscription:** set any "Local proxy username"
  and "password" in its settings, and keep such apps off the proxy with its
  per-app settings.
- **v2rayNG with the Xray config:** print it with `--local-auth`. Its local
  SOCKS then takes the user `dotdash` and a password printed with it, the
  same on every run. Enter both in v2rayNG's settings, or the device gets
  nowhere. It has no HTTP proxy on 10809, which v2rayN's system proxy needs,
  so give v2rayN the plain config.

    ```sh
    sudo morzer task run client-config --output -- --local-auth phone
    ```

- An app kept off the proxy can still see a VPN in the phone's network
  interfaces. Only a separate work profile or user hides it.

## Subscriptions

With subscriptions on, each device gets one URL to fetch its links from.
Revocations, key rotations and new relays then reach devices with nothing to
resend.

```sh
sudo morzer config set subscription=true
sudo morzer task run client-config --output -- phone           # its URL only
sudo morzer task run client-config --output -- --full phone    # plus links and the Xray config
```

Add the URL as a subscription in the app (v2rayN, v2rayNG, Hiddify, Happ,
Streisand). It asks for a fetch every `subscription_refresh` hours, 1 to 24,
6 by default. Happ and Hiddify follow that; in other apps, turn on automatic
updates. A shorter interval reaches devices sooner, for more fetches. The
[manager](../manager/index.md) sets it from **Settings**, **General**:

```sh
sudo morzer config set subscription_refresh=2
```

- A URL is as secret as the links. `sudo morzer secret rotate
  subscription_key` moves every URL; any other path gets the site's 404.
- Never hand out a subscription through a [CDN](cdn.md): the CDN would read
  every link.
- A [relay](../relay/install.md#8-devices) serves the same subscription
  inside the restricted network, and so does each server of the group:
  `client-config` prints every URL. An app takes one, so give a device
  inside the restricted network a relay's and have it
  [refresh through the tunnel](#refreshing-through-the-tunnel). A
  [client machine](../client/index.md) takes them all and tries each in turn.
- With `Accept: application/json`, the URL serves the device's Xray config,
  which the [client bundle](../client/index.md) runs.

### Happ's routing

`happ_routing` takes a routing profile in Happ's own JSON, which every
subscription carries. Happ turns it on and refreshes it with the
subscription, so the sites and addresses it lists as direct go around the
tunnel on every Happ device. Other apps ignore it. For example, with a
geosite list of your country's sites (any `geosite.dat` with one, by URL):

```sh
sudo morzer config set --set-file happ_routing=- <<'END'
{"Name": "dotdash", "GlobalProxy": "true",
 "Geositeurl": "https://example.net/geosite.dat", "Geoipurl": "https://example.net/geoip.dat",
 "DirectSites": ["geosite:<your-list>"], "DirectIp": ["geoip:private", "geoip:<your-list>"],
 "DomainStrategy": "IPIfNonMatch"}
END
```

Happ fetches the geo files itself, at most weekly. `none` stops sending the
profile; a device keeps the one it has until it is removed in the app.

### What apps show

- A subscription's name is the server's exit, its country's flag and IPv4
  address. The server looks it up through the upstreams every ten minutes
  (`exit_ipv4_url`, `exit_info_url`), so the next refresh after a failover
  shows the new exit. Under `upstream_mode=balance` it shows one of them.
- Hiddify reads XHTTP links with its own core, which ignores the link's
  `mode`, so long uploads can hang. In Hiddify use the REALITY or Hysteria2
  link, but not a Hysteria2 link pinned to
  [its own certificate](hysteria2.md#its-own-certificate).
- The official sing-box apps, Karing and NekoBox can't connect: they lack
  VLESS Encryption and the key share Xray's REALITY requires.

### Refreshing through the tunnel

A direct refresh shows the subscription's host to the network, and through
a relay can hand the token to whoever passes for the relay with its
certificate. Through the tunnel it shows nothing new, unless the link is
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

- dotdash-client, v2rayN and v2rayNG fetch directly when the tunnel fails.
- The app's rules still apply. A rule that sends the host directly, such as
  one for your country's addresses, which a relay is among, takes the
  refresh around the tunnel. dotdash-client ignores its rules for it.
- **The first fetch** can't use a tunnel that isn't up yet. To keep it
  inside, hand the device its links first (`--full`, as
  [QR codes](#links-and-the-xray-config)), connect, add the subscription,
  refresh it through the tunnel, and delete the hand-added links.

## Pools

Every device gets every [relay](../relay/index.md) and [CDN](cdn.md) host,
so one leaked device gives away all of them. A device in a pool gets only
its pool's relays and CDN hosts, plus those in no pool. Replacing a pool's
relay then means new links for that pool's devices alone.

The `pools` parameter takes one line per pool: its name, then device names
as in `vless_clients`, relay hosts as in `relays`, and CDN hosts, a relay's
`cdn=` names included.

```sh
sudo morzer config edit pools
```

```text
family  mom dad relay1.example.net cdn1.example.net
friends anna boris relay2.example.net
```

- A device in no pool, or without a name, gets every relay and CDN host. A
  relay or CDN host in no pool goes to every device.
- A relay's CDN hosts go only to devices that get the relay.
- A member may be in several pools.
- A device keeps the links it has until it refreshes, and its links work
  through any relay: pools hide entry points, they don't lock devices out.
- `client-config` names a member that matches nothing. A typo would leave a
  device in no pool, with every entry point.

## Keeping the servers out of devices' links

With `direct=false`, nothing the servers hand out holds a server's address.
Set it on every server alike:

```sh
sudo morzer config set direct=false
```

- Links and the Xray config go through relays and CDN hosts only.
- Subscription URLs are printed only through relays.
- The DNS tunnel goes: its zone is delegated to a server, so a lookup names
  the address.
- Subscriptions are still named after the exit. A
  [`direct` line](upstreams.md#no-upstream-this-servers-own-address) in
  `upstreams` makes that the server's own address.
- A device with no relay and no CDN host gets no links, and one with no
  relay that serves subscriptions no URL. `client-config` names each.

A device that already knows a server's address still reaches it. To shut it
out too, rotate the shared keys as for [revoking](#revoking-a-device) a
device.

## Revoking a device

Delete its line from `vless_clients`, on every server of the
[group](several-servers.md). [Relays](../relay/index.md) follow within a
minute; one the device is still connected through restarts its Xray to cut
it off.

A revoked device still knows the shared keys. To hide the server from it
too, rotate them and resend links (subscriptions pick them up):

```sh
sudo morzer secret rotate reality_key
sudo morzer secret rotate vless_seed
```
