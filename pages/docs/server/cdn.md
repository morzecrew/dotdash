# CDN

A CDN in front of this server, or of a relay, carries XHTTP for it. Use one
for either of two ends:

- [**A local CDN**](#a-local-cdn-for-restricted-networks), for networks
  that let only some addresses through, the CDN's edges among them.
- [**A CDN against address blocking**](#a-cdn-against-address-blocking):
  devices see only the CDN's addresses, never this server's.

## A local CDN, for restricted networks

Devices connect to the CDN's edge, which gets through where this server does
not, and the CDN fetches from `https://example.com`. Give devices the CDN
link before restrictions start, as with a [relay](../relay/index.md).

!!! warning "Fragile"
    CDNs like these break without notice, and providers act on proxy and VPN
    use: some refuse requests with a body, some forbid proxies in their
    terms, some block traffic that looks like a VPN, and an edge can stop
    getting through from one week to the next. Read the provider's terms,
    test from the networks your devices use, keep a CDN as one way among
    several, and expect the account to be closed.

### In front of this server

1. **At the CDN**, create a resource with this server as its origin:
    - origin `https://example.com`. The `Host` header can stay at the CDN's
      default: this server answers under any name. As SNI, though, it takes
      `example.com` or a name in `cdn_hosts` alone. If the CDN checks the
      origin's certificate against a name of its own and fails, have it send
      `example.com` as the `Host`, or as the origin's name;
    - no caching, and HTTP/2 towards devices if it is offered;
    - a name devices use: the provider's own name for the resource, or a
      domain of yours pointed at it, with the certificate it asks for.
2. **Here**, list the names devices use, comma-separated:

    ```sh
    sudo morzer config set cdn_hosts=cdn.example.net
    ```

3. **Devices** get an [`s1 · cdn`](devices.md#links-and-the-xray-config)
   link from `client-config`, and an outbound through it in the Xray config.
   Subscriptions pick it up.

### In front of a relay

A CDN can front a [relay](../relay/install.md#1-point-a-domain-at-it)
instead of this server. The CDN's account then names the relay, which is
cheap to replace, rather than this server and its upstream.

1. **At the CDN**, as above, with the relay's domain as the origin:
   `https://relay.example.net`. The relay too answers under any name.
2. **On the relay**, list the names devices use, then print
   [its line](../relay/install.md#3-on-the-relay-its-line) again. It now ends
   in `cdn=cdn.example.net cdnpath=…`:

    ```sh
    sudo morzer config set cdn_hosts=cdn.example.net
    sudo morzer task run relay-entry --output -- <address>
    ```

3. **Here**, replace the relay's line in `relays`
   (`sudo morzer secret edit relays`). Devices get an `r1 · cdn` link and an
   outbound, and [pools](devices.md#pools) take the relay's CDN names as
   members.

With the [manager](../manager/cdns.md), add the CDN there too: it names
it, pauses it and puts it in pools. The manager's **Publish** sets the
relay's `cdn_hosts` to its HTTPS CDNs' hosts (step 2), a host the relay
doesn't list yet goes out from the manager alone, and its next round does
step 3. On the relay, `config set cdn_hosts=` then refuses, naming the
authority; `--force` changes it until the manager's next document sets it
back
([morzer](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/#changing-a-managed-value-on-the-machine)).

On a word in `cdn_hosts` that is no host name, Caddy refuses to start,
saying so in its log, and `config apply` undoes the change.

#### The CDN's origin only

Devices behind a CDN connect to the CDN's addresses, never the relay's, but
the relay's line still gives them REALITY, XHTTP and mKCP links to its own
address. With `cdn_only=true`, devices get its CDN links alone:

```sh
sudo morzer config set cdn_only=true
sudo morzer task run relay-entry --output -- <address>   # now ends in cdn-only
```

Replace the relay's line here again. The relay then gives devices no link or
subscription URL of its own, and the
[manager](../manager/blocking.md#burnt-relays) judges it by its CDNs alone,
which its canaries [check](../canary/checks.md#a-relays-cdns), not by its
own address. `relay-entry` refuses `cdn_only` without `cdn_hosts`: devices
would get nothing through the relay.

A network then needs one or two CDNs in all, not one per relay. Each CDN
fronts one origin relay with `cdn_only=true`, and the relays devices reach
directly need no CDN. If that relay is lost, point the CDN at another relay
and move `cdn_hosts` and `cdn_only` to it. The name devices use stays the
same.

#### A CDN that fetches in plain HTTP

Some CDNs rented for restricted networks end TLS at their own edge and fetch
the origin in plain HTTP, from gateway addresses they list. A relay's
`http-origin` profile lets them in: a plain-HTTP port that answers those
addresses alone, on the CDNs' path alone. Everyone else gets a 404 there.

1. **On the relay**, turn the profile on and name the CDN's gateways, then
   print its line:

    ```sh
    sudo morzer config set installation.profile=http-origin \
      http_origin_from=198.51.100.10,198.51.100.11
    sudo morzer task run relay-entry --output -- <address>
    ```

    Below the line, `relay-entry` prints the port the CDN fetches
    (`http_origin_port`, 8880 by default) and the `xhttpSettings` to give the
    CDN where it asks for the node's. Open that port in the provider's
    firewall.

2. **At the CDN**, give the relay's address, the port and those settings. It
   gives back the name devices use.
3. **On the relay**, set that name and print the line again. It now ends in
   `cdnpath=… origin=abc123.cdn.example.net`:

    ```sh
    sudo morzer config set http_origin_host=abc123.cdn.example.net
    sudo morzer task run relay-entry --output -- <address>
    ```

    Where the CDN gives more than one name, such as a spare for when one is
    blocked, set them all, comma-separated:
    `http_origin_host=abc123.cdn.example.net,alt.cdn.example.net`.

4. **Here**, replace the relay's line. Devices get an `r1 · cdn` link and
   outbound through each name, uploading 4 KiB at a time, which such CDNs
   pass where 8 KiB fail. With several names, the links are numbered:
   `r1 · cdn 1`, `r1 · cdn 2`.

Some CDNs also give a name with a path and XHTTP settings of their own:
often a name shared by every customer, in front of a gateway that turns your
path and settings back into the relay's on the way. Set the name with its
path on the relay, and the settings here in `cdn_extra`, as the CDN gives
them:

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

Links and outbounds through `edge.example.net` then take that path and those
settings in place of dotdash's. `cdn_extra` takes one such block for each
name that needs one: a name in `cdn_hosts`, or in a relay's `cdn=` or
`origin=`. The settings must suit the inbound behind the name, unless the
CDN's gateway turns them back. Settings Xray refuses are left out, and the
warning says so. An app whose Xray is older than the settings need fails
this link alone. A CDN that fetches the relay directly, with no gateway,
needs `http_origin_from=any`.

- **The gateways' addresses change.** When the CDN lists new ones, set
  `http_origin_from` again. Until then the door answers no one, and these
  links alone fail.
- `http_origin_from` takes `any`, `none` or IP addresses and CIDR ranges,
  comma-separated. `any` answers every address, for a CDN whose edges fetch
  directly and publish no list: the path and the devices' ids are then all
  that keep anyone else out. On any other word Caddy refuses to start,
  saying so in its log, and `config apply` undoes the change.
- A relay the [manager](../manager/cdns.md) runs takes `http_origin_from`
  from its door CDNs' **Edge addresses** there, where one has them, and step
  1 sets the profile alone. `config set http_origin_from=` on the relay then
  needs `--force`, until the next document sets it back.
- The CDN and its gateways read every request in the clear. Use a relay
  inside the restricted network: the plain-HTTP leg from the gateways then
  stays inside it.

### Names in devices' links

Devices' links through a CDN are numbered, `s1 · cdn 2` or `r1 · cdn 3`, so
an app shows no host. `cdn_names` titles a host's links by a name instead,
one `<host> <name>` line each, for a name in `cdn_hosts` or in a relay's
`cdn=` or `origin=`, a door name's path left off:

```sh
sudo morzer config set --set-file cdn_names=- <<'END'
cdn.example.net edge a
abc123.cdn.example.net edge b
END
```

Devices then get `s1 · edge a` and `r1 · edge b` at their next subscription
refresh.

- One name on several hosts of a route, such as a CDN's spare names,
  numbers the second and later in link order: `r1 · edge b`,
  `r1 · edge b 2`.
- A host it doesn't name keeps its number. The outbounds in the Xray config
  keep their tags, so a client's `cdn=skip` still finds them.
- A name is 1 to 32 letters, digits, spaces, dots, underscores and dashes. A
  line that isn't one is left out, and the warning says so.
- Every device's app shows the name: pick one that says nothing about the
  CDN's provider or the account.
- The [manager](../manager/index.md) sets `cdn_names` from its CDNs' names.

### What devices get

- **Uploads in headers.** CDN links upload in small `GET` requests with the
  data in headers (XHTTP `packet-up`), at most 8 KiB each, which CDNs that
  pass no request body still pass. The server needs nothing changed for it.
  An app that imports the link but never connects may read its `extra`
  settings differently; the Xray config works in v2rayN and v2rayNG.
- **A path of the CDNs' own,** the `cdn_xhttp_path` secret, made at the
  first apply, never the path devices reach this server or a relay by
  directly. The links are disguised: one path, with the session, sequence
  and padding in cookies, and no marker of the protocol by name. Devices on
  a subscription take these links at their next refresh.
- **Skipping CDN links.** A [dotdash-client](../client/reference.md) with
  `cdn=skip` leaves CDN links out while it has any other. `off=cdn:<name>`
  in the relay's line in [`relay_flags`](parameters.md) takes that one CDN's
  links out of devices' and keeps the relay's others, for a CDN that gets
  nothing through, as its canaries [find](../canary/checks.md#a-relays-cdns).

A CDN reads every request's path and headers, and keeps logs. VLESS
Encryption keeps what the requests carry from it, but not their shape: one
visitor sending a stream of small requests beside one long download.

### Subscriptions stay off CDNs

A subscription read in the clear gives away every link, the device's keys
and every relay and CDN name. The server and
[relays](../relay/install.md#8-devices) answer a subscription request a CDN
passed on with the site, as any other path: its 404, or your app's answer.
They recognise one by the headers a CDN adds to say so (`X-Forwarded-For`,
`Via`, `Forwarded` and the like), which a device asking directly never
sends.

A CDN that adds none of them would still get one. If yours lets you add
headers to its requests to the origin, add `CDN-Loop`, which is made for
this, with any plain value, such as `CDN-Loop: edge`. The CDN's account
shows the value.

Some CDNs strip such headers, even ones you add. A relay serves
subscriptions under its own domain alone, the name devices ask by, so in
front of a relay have the CDN send any other name as `Host`: its own name,
or its default. A CDN that checks the origin's certificate against that name
then can't reach the relay. With a [wildcard](certificates.md) on the
relay, have devices reach the CDN by a name under it, in the relay's
`cdn_hosts`, and send that.

### Checking CDNs

```sh
sudo morzer task run cdn-check --output
```

For each CDN name in front of this server and of its relays, a relay's
`origin=` names included, `cdn-check` fetches a decoy subscription, with no
links in it, and asks the path the name's links take. It says whether the
CDN refused subscriptions, as it should, or `SERVES SUBSCRIPTIONS`, and
whether the data path reaches Xray, with the likely cause where it doesn't:
a stale relay line here, a [door](#a-cdn-that-fetches-in-plain-http) that
refused the CDN's address, or a CDN that doesn't reach its origin. It exits
1 if a CDN serves subscriptions or a path doesn't reach Xray.

- Keep a CDN that serves subscriptions away from devices' subscriptions: a
  relay serves them inside the restricted network with nothing in between.
- Run it on demand: it fetches through the upstreams, and a fetch of every
  CDN each hour would be a pattern of its own.

A [canary](../canary/checks.md#a-servers-cdns) checks each CDN in front of
this server as it checks a relay's: through the CDN, as devices' CDN links
go, every `cdn_interval`. The [manager](../manager/index.md) adds this
server's CDNs to its line in the canary's `targets`, with the CDN path this
server's facts carry. A CDN with a `cdn_extra` isn't checked: the canary
doesn't carry those settings.

### Keeping losses cheap

- **Spread over CDNs and accounts.** `cdn_hosts` takes several names, and
  the Xray config passes over one that stops answering. Don't put every
  device behind one account: [pools](devices.md#pools) give each group of
  devices its own CDN hosts.
- **Front a relay** you can replace, not this server, and keep CDN links a
  fallback.
- **Serve a real site at the origin** ([cover site](cover-site.md)). It is
  what the CDN fetches and what a provider's reviewer sees. Operators report
  that accounts with a live, visited site behind them last longer than those
  fronting the bundled page.

## A CDN against address blocking

The XHTTP link works through a CDN that proxies HTTP/2 to
`https://example.com`: put the CDN's name in the link's address. Check its
terms first: many CDNs forbid proxies.

### ECH

With a CDN that offers ECH, the TLS handshake shows the CDN's public ECH name
instead of `example.com`. Add that name to the XHTTP link, before the `#`
(v2rayN ≥ 7.17, v2rayNG ≥ 2.0). `ech.example.net` stands for it here, and the
DNS-over-HTTPS URL after it is where the app looks up its keys:

```text
&ech=ech.example.net%2Bhttps%3A%2F%2F1.1.1.1%2Fdns-query
```

In the Xray config, add the same to that outbound's `tlsSettings`:

```json
"echConfigList": "ech.example.net+https://1.1.1.1/dns-query"
```

With ECH set, the connection fails rather than falling back to plain SNI.
