# CDNs

A CDN in front of this server, or of a relay, carries XHTTP for it. It serves
one of two ends:

- [A local CDN](#a-local-cdn-for-restricted-networks), whose edges a
  restricted network still lets through.
- [A CDN against address blocking](#a-cdn-against-address-blocking), which
  hides this server's address from devices.

## A local CDN, for restricted networks

Devices reach the CDN's edge, and the CDN fetches from this server or a relay.
Give devices the CDN link before restrictions start, as with a
[relay](../get-started/relay.md).

!!! warning "Fragile"
    CDNs like these break without notice, and providers act on proxy use.
    Expect the account to be closed. Keep a CDN as one way in among several.

### In front of this server

1. At the CDN, create a resource:
    - Origin: `https://example.com`. If the CDN's certificate check fails, set
      the origin's Host to `example.com`.
    - No caching. HTTP/2 towards devices, if offered.
    - A name devices use: the CDN's own, or a domain of yours with the
      certificate the CDN asks for.
2. Here, list the names devices use, comma-separated:

    ```sh
    sudo morzer config set cdn_hosts=cdn.example.net
    ```

3. Devices get an [`s1 · cdn`](devices.md#links-and-the-xray-config) link and
   outbound. Subscriptions pick it up.

### In front of a relay

Front a [relay](../get-started/relay.md#1-point-a-domain-at-it) rather than this
server where you can. The CDN's account then names a relay that is cheap to
replace.

1. At the CDN, as above, with the origin `https://relay.example.net`.
2. On the relay, list the names devices use, then print [its
   line](../get-started/relay.md#3-on-the-relay-its-line) again. It now ends in
   `cdn=cdn.example.net cdnpath=…`.

    ```sh
    sudo morzer config set cdn_hosts=cdn.example.net
    sudo morzer task run relay-entry --output -- <address>
    ```

3. Here, replace the relay's line in `relays`
   (`sudo morzer secret edit relays`). Devices get an `r1 · cdn` link, and
   [pools](devices.md#pools) take the relay's CDN names as members.

With the [manager](manager-cdns.md), add the CDN there. **Publish** sets
the relay's `cdn_hosts` and its line on the servers.

#### The CDN's origin only

A relay behind a CDN still gives devices REALITY, XHTTP and mKCP links to its
own address. To give devices its CDN links alone, set `cdn_only` and replace
the relay's line here again:

```sh
sudo morzer config set cdn_only=true
sudo morzer task run relay-entry --output -- <address>   # now ends in cdn-only
```

- The relay then gives devices no link or subscription URL of its own.
- The [manager](blocked.md#burnt-relays) judges it by its CDNs
  alone, which its canaries [check](../operate/canary-checks.md#a-relays-cdns).
- One or two such origin relays serve a whole network. Relays that devices
  reach directly need no CDN.
- If the origin relay is lost, point the CDN at another relay and move
  `cdn_hosts` and `cdn_only` to it. Devices keep the same name.

#### A CDN that fetches in plain HTTP

Some CDNs for restricted networks end TLS at their edge and fetch the origin
in plain HTTP, from gateway addresses they list. A relay's `http-origin`
profile opens a port for them. It answers those addresses alone, on the CDNs'
path alone.

1. On the relay, turn the profile on with the CDN's gateways, then print its
   line:

    ```sh
    sudo morzer config set installation.profile=http-origin \
      http_origin_from=198.51.100.10,198.51.100.11
    sudo morzer task run relay-entry --output -- <address>
    ```

    `relay-entry` also prints the port (`http_origin_port`, 8880 by default)
    and the `xhttpSettings` for the CDN. Open the port in the provider's
    firewall.

2. At the CDN, give the relay's address, the port and those settings. It gives
   back the name devices use.
3. On the relay, set that name and print the line again. It now ends in
   `cdnpath=… origin=abc123.cdn.example.net`.

    ```sh
    sudo morzer config set http_origin_host=abc123.cdn.example.net
    sudo morzer task run relay-entry --output -- <address>
    ```

    List spare names too, comma-separated:
    `http_origin_host=abc123.cdn.example.net,alt.cdn.example.net`.

4. Here, replace the relay's line. Devices get an `r1 · cdn` link through
   each name, numbered when there are several. These links upload 4 KiB at a
   time.

- Use a relay inside the restricted network. The plain-HTTP leg from the
  gateways then stays inside it.
- `http_origin_from` takes IP addresses and CIDR ranges, `any` or `none`.
- `any` suits a CDN whose edges fetch directly and publish no list. The path
  and devices' ids then keep others out.
- A relay the [manager](manager-cdns.md) runs takes `http_origin_from` from
  its door CDNs' **Edge addresses**.

Some CDNs give a shared name with their own path and XHTTP settings, in front
of a gateway that maps them back. Set the name with its path on the relay, and
the settings here in `cdn_extra`:

```sh
# on the relay
sudo morzer config set http_origin_host=abc123.cdn.example.net,edge.example.net/e/k3y/s/
# here
sudo morzer config set --set-file cdn_extra=- <<'END'
edge.example.net {
  "mode": "packet-up",
  "uplinkHTTPMethod": "GET",
  "uplinkDataPlacement": "header",
  "uplinkChunkSize": 4096,
  "scMaxEachPostBytes": 4096,
  "xPaddingObfsMode": true
}
END
```

- Links through `edge.example.net` then use that path and those settings.
- `cdn_extra` takes one block per name in `cdn_hosts`, or in a relay's `cdn=`
  or `origin=`.
- The settings must suit the inbound behind the name, unless a gateway maps
  them back.
- A CDN that fetches the relay directly, with no gateway, needs
  `http_origin_from=any`.

### Names in devices' links

Links through a CDN are numbered, such as `s1 · cdn 2`. To name a host's links
instead, add a `<host> <name>` line to `cdn_names`:

```sh
sudo morzer config set --set-file cdn_names=- <<'END'
cdn.example.net edge a
abc123.cdn.example.net edge b
END
```

Devices get `s1 · edge a` and `r1 · edge b` at their next subscription
refresh.

- The host is in `cdn_hosts`, or in a relay's `cdn=` or `origin=`, without a
  door name's path.
- A name is 1 to 32 letters, digits, spaces, dots, underscores and dashes.
- One name on several hosts of a route numbers the later ones:
  `r1 · edge b 2`.
- Unnamed hosts keep their numbers. Outbound tags don't change, so `cdn=skip`
  still works.
- Every app shows the name. Pick one that says nothing about the provider or
  the account.
- The [manager](../get-started/manager.md) sets `cdn_names` from its CDNs' names.

### What devices get

- XHTTP `packet-up` links that upload in `GET` requests, data in headers, at
  most 8 KiB each.
- A path of the CDNs' own, the `cdn_xhttp_path` secret, never the direct path.
- No protocol marker by name. The CDN still sees the traffic's shape, small
  requests beside one long download.
- VLESS Encryption hides the content. The CDN reads paths and headers, and
  keeps logs.
- [dotdash-client](../reference/client.md) with `cdn=skip` leaves CDN links
  out while it has others.
- `off=cdn:<name>` in a relay's [`relay_flags`](../reference/server-parameters.md) line drops that
  CDN's links, as its canaries [find](../operate/canary-checks.md#a-relays-cdns).

### Subscriptions stay off CDNs

A subscription holds every link and key. The server and
[relays](../get-started/relay.md#8-devices) answer a subscription request a CDN
passed on with the site. They spot it by the headers a CDN adds, such as
`X-Forwarded-For`, `Via` or `Forwarded`.

- If your CDN can add headers to origin requests, add a plain `CDN-Loop`, such
  as `CDN-Loop: edge`. The CDN's account shows the value.
- In front of a relay, have the CDN send any name but the relay's as `Host`.
  The relay serves subscriptions under its own domain alone.
- If the CDN's certificate check then fails, give devices a name under the
  relay's [wildcard](certificates.md), in its `cdn_hosts`, and send that.

### Checking CDNs

```sh
sudo morzer task run cdn-check --output
```

`cdn-check` tests every CDN name in front of this server and its relays. It
says whether each refused a decoy subscription, and whether its data path
reaches Xray. It exits 1 on a failure. Run it on demand only, since an hourly
fetch of every CDN is a pattern of its own.

A [canary](../operate/canary-checks.md#a-servers-cdns) checks each CDN in front of
this server every `cdn_interval`. The [manager](../get-started/manager.md) adds them
to the canary's `targets`. A CDN with a `cdn_extra` isn't checked.

### Keeping losses cheap

- Spread devices over several CDNs and accounts. [Pools](devices.md#pools)
  give each group its own CDN hosts.
- Serve a real site at the origin ([cover site](cover-site.md)). Accounts with
  a live site behind them reportedly last longer.

### Troubleshooting

- `cdn-check` says `SERVES SUBSCRIPTIONS`: add `CDN-Loop`. Keep that CDN's
  name out of devices' subscriptions.
- The data path ends at the site's 404: the relay's line here is stale, or the
  door refused the CDN's address.
- The data path gets a 5xx or no answer: the CDN doesn't reach its origin.
- Door links fail after a while: the CDN's gateways changed. Set
  `http_origin_from` again.
- Caddy refuses to start and `config apply` undoes the change: a word in
  `cdn_hosts` or `http_origin_from` isn't valid.
- An app imports a CDN link but never connects: use the Xray config, which
  works in v2rayN and v2rayNG.
- A `cdn_extra` link fails in one app: its Xray is older than the settings
  need.
- A `cdn_extra` setting is dropped with a warning: Xray refuses it.
- `relay-entry` refuses `cdn_only`: set `cdn_hosts` first.
- A managed relay refuses `config set` on `cdn_hosts` or `http_origin_from`:
  the manager owns them. Change them there.

## A CDN against address blocking

Put the name of a CDN that proxies HTTP/2 to `https://example.com` in the
XHTTP link's address. Many CDNs forbid proxies in their terms.

### ECH

With a CDN that offers ECH, the handshake shows the CDN's public ECH name
instead of `example.com`. Add it to the XHTTP link, before the `#` (v2rayN ≥
7.17, v2rayNG ≥ 2.0). The DNS-over-HTTPS URL after it is where the app finds
the keys:

```text
&ech=ech.example.net%2Bhttps%3A%2F%2F1.1.1.1%2Fdns-query
```

In the Xray config, add it to that outbound's `tlsSettings`:

```json
"echConfigList": "ech.example.net+https://1.1.1.1/dns-query"
```

With ECH set, the connection fails rather than fall back to plain SNI.
