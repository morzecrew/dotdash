# Links and subscriptions

Each device is a line in the `vless_clients` secret. This page covers adding,
connecting, limiting and revoking devices.

## Add a device

A line is `<uuid> [name [desktop|mobile]]`. `init` creates the first one.

```sh
uuidgen                                            # a new id
sudo EDITOR=nano morzer secret edit vless_clients  # add "<uuid> phone"; Xray restarts on save
```

### Desktops

End a line in `desktop` to give that device no CDN links. Some CDNs charge by
the gigabyte. It also gets nothing through a relay that offers only CDN
links. `mobile`, or no word, gets every link. A kind needs a name before it.

```text
0593b52c-b345-41cb-96b8-134724f6ca65 phone
1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b laptop desktop
```

The device gets the change with its next subscription fetch. CDN links it
already holds keep working.

## Links and the Xray config

```sh
sudo morzer task run client-config --output             # every device
sudo morzer task run client-config --output -- phone    # one
```

It prints each device's links and an Xray config.

!!! warning "The output is a password"
    Anyone holding a device's links can use the server as that device.

Links are named `<route> · <transport>`. The route is the group's
[`name`](../reference/server-parameters.md), `server` while it has none, or a relay's name. Apps
show it, so pick an opaque name. XHTTP links come first.

| Link | When |
| --- | --- |
| `s1 · xhttp`, `s1 · reality` | Each server. |
| `s1 · xhttp+reality`, `s1 · kcp`, `s1 · hy2` | Each server with [XHTTP with REALITY](transports/xhttp-reality.md), [mKCP](transports/mkcp.md) or [Hysteria2](transports/hysteria2.md) on. |
| `r1 · xhttp`, `r1 · reality` | Each [relay](../get-started/relay.md). |
| `r1 · cdn` | Each [CDN in front of a relay](cdn.md#in-front-of-a-relay). |
| `r1 · hy2`, `r1 · kcp` | Each relay with Hysteria2 or mKCP. |
| `s1 · cdn` | Each CDN in front of the server. |

Several of a kind get numbers, such as `s1 2 · xhttp` or `r1 · cdn 2`. A
server's number is its place in `servers`. A CDN's is its place in
`cdn_hosts` or the relay's `cdn=`. [`cdn_names`](cdn.md#names-in-devices-links)
replaces a CDN's number with a name.

Import the Xray config into v2rayN or v2rayNG as a custom config. It uses the
fastest link and drops a dead one within about 30 s. Its unchecked last
resort is the [DNS tunnel](transports/dns-tunnel.md) or a `standby` relay.

To print one relay's subscription URL, or with `--full` its links:

```sh
sudo morzer task run client-config --output -- --relay r1 phone
```

A relay with every path off in `relay_flags` gives no links and no URL, as
the [manager](blocked.md#burnt-relays) sets for burnt relays.

To show the links as QR codes, with `qrencode`:

```sh
sudo morzer task run client-config --output -- phone | grep '^vless://' |
  while read -r link; do qrencode -t ansiutf8 "$link"; done
```

See [DNS on devices](device-dns.md) for each app's DNS.

### A device in two server groups

Give it a line in each group's `vless_clients`, with a different id in each.
A relay that serves both groups drops an id they share. The app then holds
one subscription per group. Links through a shared relay lead to the group
whose subscription they came from.

### Apps that look for a VPN

Some phone apps refuse to run when they find a VPN. One check reads the
exit's address through an open local proxy port.

- **v2rayNG with links or a subscription:** set a "Local proxy username" and
  "password" in its settings.
- **v2rayNG with the Xray config:** print it with `--local-auth`. Enter the
  user `dotdash` and the printed password in v2rayNG.

    ```sh
    sudo morzer task run client-config --output -- --local-auth phone
    ```

- Give v2rayN the plain config, since `--local-auth` drops its HTTP proxy.
- Exclude such apps in v2rayNG's per-app settings. Only a work profile or a
  separate user hides the VPN interface itself.

## Subscriptions

With subscriptions on, each device fetches its links from one URL.
Revocations, key rotations and new relays then reach devices with nothing
to resend.

```sh
sudo morzer config set subscription=true
sudo morzer task run client-config --output -- phone           # its URL only
sudo morzer task run client-config --output -- --full phone    # plus links and the Xray config
```

Add the URL as a subscription in the app (v2rayN, v2rayNG, Hiddify, Happ,
Streisand). Devices fetch it every `subscription_refresh` hours, 6 by
default. Happ and Hiddify follow that. Elsewhere, turn on automatic
updates. The [manager](../get-started/manager.md) sets the interval on
every server.

```sh
sudo morzer config set subscription_refresh=2
```

- A URL is as secret as the links. `sudo morzer secret rotate
  subscription_key` moves every URL.
- Never hand out a subscription through a [CDN](cdn.md). The CDN would read
  every link.
- Each server and [relay](../get-started/relay.md#8-devices) of the group serves
  the same subscription. `client-config` prints every URL.
- Give a device inside the restricted network a relay's URL, and have it
  [refresh through the tunnel](#refreshing-through-the-tunnel).
- A [client machine](../get-started/client.md) takes every URL and tries each in
  turn.
- With `Accept: application/json`, the URL serves the device's Xray config
  for the [client bundle](../get-started/client.md).
- The official sing-box apps, Karing and NekoBox can't connect. They lack
  VLESS Encryption and REALITY's key share.

### Happ's routing

`happ_routing` sends Happ a routing profile with every subscription. Happ
turns it on, and the sites it lists as direct bypass the tunnel. Other apps
ignore it.

```sh
sudo morzer config set --set-file happ_routing=- <<'END'
{"Name": "dotdash", "GlobalProxy": "true",
 "Geositeurl": "https://example.net/geosite.dat", "Geoipurl": "https://example.net/geoip.dat",
 "DirectSites": ["geosite:<your-list>"], "DirectIp": ["geoip:private", "geoip:<your-list>"],
 "DomainStrategy": "IPIfNonMatch"}
END
```

Point it at any `geosite.dat` with a list of your country's sites. Happ
fetches the geo files at most weekly. `none` stops sending the profile.
Devices keep theirs until it is removed in the app.

### What apps show

Apps that show a subscription's name show the exit's flag and IPv4 address.
The server looks the exit up through the upstreams every ten minutes
(`exit_ipv4_url`, `exit_info_url`). Under `upstream_mode=balance` the name
shows one of the exits.

### Signed subscriptions

A [client machine](../get-started/client.md) can take only a subscription
its servers signed for it, so a relay or CDN that serves it can't change
it, hand it another device's, or bring back an older one. The signature
is Ed25519 and ML-DSA-65 together, so it holds against a quantum computer
too.

Update every client machine to this release first. An earlier release
can't read a signed config: it keeps the links it has and takes no update
until it's updated.

1. Make one key and set it on every server of the group:

    ```sh
    openssl rand -hex 32 | sudo morzer secret set subscription_signing_key
    ```

2. Print the pin, which `client-config` adds below the URLs:

    ```sh
    sudo morzer task run client-config --output -- laptop
    ```

3. Set it on each client machine:

    ```sh
    sudo morzer config set subscription_pin=<pin>
    ```

Set the pin only once the servers sign. A pinned client doesn't use the
unsigned copy it kept from before, so it starts with no links until it
fetches a signed config. From then on it refuses an unsigned or older
subscription and keeps the links it has.

To change the key without cutting clients off, give them both pins,
separated by a space, then set the new key on the servers, then drop the old
pin.

Other apps fetch the device's links, which aren't signed. Where a relay
isn't trusted, give them a server's URL rather than the relay's.

Each server signs with the time its subscription service started, and a
client takes no config issued before the one it runs. So a client that
moves to another server of the group refuses that server's configs until it
signs later. To avoid that, set the same `subscription_issued` (Unix
seconds, `date +%s`) on every server of the group, and set a later one
whenever their devices or keys change. Never set a time in the future: a
client would then refuse every config issued before it. On machines a
manager runs, the key, `subscription_issued` and a client's
`subscription_pin` are names it may set, so setting them by hand there
needs `--force`; the manager itself doesn't set them yet. The `facts` task prints each
server's `subscription_pin`, to check that every server holds the same key.

### Refreshing through the tunnel

A direct refresh shows the subscription's host to the network. Through a
relay, it can hand the token to whoever passes for the relay's certificate.
A refresh through the tunnel shows neither, except on a Hysteria2 link.

| App | Setting | Source |
| --- | --- | --- |
| dotdash-client | None needed, it refreshes [through dotdash](../get-started/client.md#the-subscription) first. | this repository |
| v2rayN | **Subscription Group** → **Update subscriptions with proxy**, which automatic updates follow too. | [7.25.6](https://github.com/2dust/v2rayN/blob/7.25.6/v2rayN/ServiceLib/Handler/SubscriptionHandler.cs) |
| v2rayNG | None needed while **Settings** → **Core Settings** → **Enable local proxy** stays on, the default. | [2.3.15](https://github.com/2dust/v2rayNG/blob/2.3.15/V2rayNG/app/src/main/java/com/v2ray/ang/handler/AngConfigManager.kt) |
| Hiddify | None needed in the **VPN** service mode (read from source, not tested). | [5.9.15](https://github.com/hiddify/hiddify-core/blob/v5.9.15/v2/hcore/fetch_url.go) |
| Happ | Not confirmed, though its developer docs imply refreshes use the VPN. | [docs](https://www.happ.su/main/dev-docs/app-management) |
| Streisand, Shadowrocket, v2RayTun, V2Box, FoXray | Not confirmed. | – |
| Karing | **Download Channel** on a profile's edit page, though Karing can't connect to dotdash. | [1.2.26](https://github.com/KaringX/karing/blob/v1.2.26.2934/lib/screens/my_profiles_edit_screen.dart) |

- dotdash-client, v2rayN and v2rayNG fetch directly when the tunnel is down.
- App rules still apply. A rule that sends your country's addresses direct
  also sends a relay's refresh direct. dotdash-client ignores its rules here.
- The first fetch can't use the tunnel. To keep it inside, hand the device
  its links first (`--full`), then add the subscription and delete them.

## Pools

One leaked device gives away every relay and CDN host it got. A device in a
pool gets only its pools' relays and CDN hosts, plus those in no pool.

The `pools` parameter takes one line per pool. Each line is the pool's name,
then device names from `vless_clients`, relay hosts from `relays`, and CDN
hosts, including a relay's `cdn=` names.

```sh
sudo morzer config edit pools
```

```text
family  mom dad relay1.example.net cdn1.example.net
friends anna boris relay2.example.net
```

- A device in no pool, or without a name, gets every relay and CDN host.
- A relay or CDN host in no pool goes to every device.
- A relay's CDN hosts go only to devices that get the relay.
- A member may be in several pools.
- Pools hide entry points but don't lock devices out. Links work through any
  relay.
- Replacing a pool's relay means new links only for that pool's devices.

## Keeping the servers out of devices' links

Set `direct=false` on every server to keep server addresses from devices.

```sh
sudo morzer config set direct=false
```

- Links and the Xray config go through relays and CDN hosts only.
- Subscription URLs go through relays only.
- The DNS tunnel is dropped, since its zone points at a server.
- A [`direct` line](upstreams.md#no-upstream-this-servers-own-address) in
  `upstreams` still shows the server's address as the exit.
- A device that already knows a server's address still reaches it. To shut
  it out, rotate the shared keys as for [revoking](#revoking-a-device).

## Revoking a device

1. Delete its line from `vless_clients` on every server of the
   [group](several-servers.md). [Relays](../get-started/relay.md) follow within a
   minute. A relay the device is connected through restarts its Xray to cut
   it off.
2. Optional: rotate the shared keys, which the device still knows. Then
   resend links, or let subscriptions pick them up.

    ```sh
    sudo morzer secret rotate reality_key
    sudo morzer secret rotate vless_seed
    ```

## Troubleshooting

- **Hiddify hangs on long uploads over XHTTP.** Use its REALITY or Hysteria2
  link.
- **Hiddify can't use a Hysteria2 link under `hysteria2_cert=own`.** Use
  another link.
- **A device gets the cover site instead of connecting.** Its clock may be
  off by more than `reality_max_time_diff`, two minutes by default. Sync it.
- **`client-config` names a pool member that matches nothing.** Fix the
  typo. Until then the device is in no pool and gets every entry point.
- **A device gets no links or URL under `direct=false`.** Give it a relay
  that serves subscriptions, or a CDN host.
