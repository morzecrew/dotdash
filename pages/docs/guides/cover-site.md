# Cover site

Anyone who opens `https://example.com`, or probes port 443, gets the cover
site. The bundled page differs between servers only in its title, so one
server seen reveals the others. Give each server a site of its own.

`cover` sets what serves the site after your own files. The default, `pages`,
serves the bundled page. An app's URL serves that app.

## Your own files

Put static files in `/srv/dotdash`, readable by uid 65532. Caddy serves
changes with no restart. A path with no file gets the bundled page, or the
app.

```sh
sudo mkdir -p /srv/dotdash
sudo cp -r ./my-site/. /srv/dotdash/
sudo chmod -R a+rX /srv/dotdash
```

To keep the files elsewhere, make `/srv/dotdash` a symlink.

## An app instead of pages

A live app, with routes, an API and a login wall, looks like a site in use.
Name its URL in `cover`. Caddy passes it every request except subscriptions,
XHTTP and your own files. `cover=pages` goes back to the bundled page.

**A container on Caddy's network** is preferred. Run it on `dotdash_edge`. It
then needs no published port and never meets Xray.

```sh
docker run -d --name cover-app --restart unless-stopped --network dotdash_edge <image>
sudo morzer config set cover=http://cover-app:8080
```

- To attach a running container, use
  `docker network connect dotdash_edge <container>`.
- In the app's own Compose file, list `dotdash_edge` under `networks` as
  `external: true`.

**An app on a host port** is reached as `host.docker.internal`:

```sh
sudo morzer config set cover=http://host.docker.internal:8080
```

- Publish it on all addresses (`-p 8080:8080`) or on Docker's bridge address
  (`-p 172.17.0.1:8080:8080`). `127.0.0.1` alone is unreachable from a
  container.
- All addresses also opens the port to the internet. Close it in the firewall,
  or use the bridge address.

### Picking an app

- Pick a popular open-source app that many people run on their own domains.
- Run it as its project publishes it. A custom or changed app stands out.
- Keep it current, and never leave a first-run page or a default password
  reachable.
- Turn off its calls to the outside.
- Use different apps on different machines.

### What the app gets

- Requests for this domain as `Host`.
- Each visitor's address as `X-Forwarded-For`. Caddy replaces one a visitor
  sends.
- Its own headers, passed as a stock reverse proxy passes them.
- HSTS, `X-Content-Type-Options` and `Referrer-Policy`, added only where the
  app sends none.

## An app installed with morzer

A cover app shipped as a morzer bundle installs as a second installation and
joins `dotdash_edge`.

1. Install this server.
2. Install the app.
3. Once the app reports healthy, point `cover` at it.

With two installations, add `--product` to each command, or open a shell for
one product. The commands on these pages leave `--product` out.

```sh
sudo morzer --product dotdash config set cover=http://<app>:8080
sudo morzer shell dotdash
```

On a relay, the product is `dotdash-relay` and the network
`dotdash-relay_edge`. The app shares that network with Caddy alone, never with
Xray.

An app on a relay may call a site on a relay this one goes through (`via`). To
send those calls through the tunnel, name the site in `tunnel_host`. The app
then calls `http://caddy:8090`, with no TLS, and Caddy sends the calls on as
HTTPS inside the link.

```sh
sudo morzer --product dotdash-relay config set tunnel_host=peer.example.net
```

## In the manager

Servers and relays report their `cover` in their facts. A machine's page has
a **Cover** card that says what visitors see:

- a cover app from dotdash-utils, by its name and the page it shows;
- **Your own app** for any other address;
- **The bundled page**, with **no cover app** in amber: the same page as
  every dotdash site with no app.

The card only reads. Its one button makes the change there is to make:
**Change…**, **Add a cover app…**, **Take over…**, or **Uninstall** after a
swap.

On the Machines page, each app the manager follows is a slim row under its
host, with its health when it isn't healthy and its release. A host whose
site serves the bundled page says **no cover app** beside its name. The
**Cover apps** tab lists the apps alone, each with its host.

### Install a cover app

A server or relay whose site serves the bundled page offers **Add a cover
app** on its **Cover** card:

1. Pick the app in **Cover of** the machine. Each one lists what visitors see and how many of your sites
   serve it already. The one fewest sites serve is picked first, so the
   sites vary.
2. Select **Install**, and run the command it gives on the machine. It
   installs the app with names and passwords of its own: a status page's
   title, an account's email, a registry's image. Nobody needs the
   passwords, and the manager keeps none of them.
3. Once the app runs, the same command points the site's `cover` at it. If
   the app doesn't answer, dotdash refuses the change, and the site keeps
   serving the bundled page.
4. Publish. The app's first document names its release alone.

The host has to be joined, and its facts have to name the domain its site
serves. The card offers nothing in place of an app of your own.

### Swap or uninstall a cover app

A site that serves a followed app alone offers **Change…** on its **Cover**
card, and **Change cover** under **Actions** on the app's page. **Cover of**
the machine lists the app it serves, the other apps to swap to, and the
bundled page:

- **Swap to** installs another app beside the first, as **Add a cover app**
  does, and the site serves the new one once it runs. It never serves the
  bundled page in between. Then **Uninstall** the old one, which the card
  now offers.
- **The bundled page** uninstalls the app: a command that takes it off the
  machine with its data there; its backups on the bucket stay. The command
  first sets the site back to the bundled page. The app then leaves the
  draft, and Publish stops its document. **Uninstall** under **Actions** on
  the app's page does the same.

**Checks** warns about a site that serves the bundled page, the same on every
site without an app. With three sites or more, it warns too when one app
serves most of them.

### Follow a cover app

A dotdash-utils cover app you installed by hand can follow the manager, as its
host does:

1. Open the server's or relay's page. Its **Cover** card names the app as
   **not followed**.
2. Select **Take over** and the app's name, and run the command it gives on the
   machine.
3. Publish. The app's first document names its release alone: nothing else
   changes on it.

The app then sits on its host's **Cover** card and under its host on the
Machines page. Select it to open its page: **Overview** says what visitors
see and names its host, and **Document & sync** holds its document, release
and sync.

- **Updates:** the app takes dotdash-utils' releases on its own channel, at
  06:30 UTC, after the canaries. A newer one shows in **Next**, on the
  Overview's **Updates** and under Settings, **Updates**, whose **Lines**
  lists dotdash-utils' release apart from dotdash's. Its **Cover apps** line
  sets Nightly, Through the manager or Stay for all of them;
  [Update now](../operate/publish.md#update-now) sends one through their
  documents, and **Edit** on its **Sync** card sets its own.
  An app whose morzer is older than 0.21, or that has no fleet row yet, takes
  no release from its document; neither does one that needs you
  (uptime-kuma, beszel, gotify and memos roll back by hand). Update now and
  **Update to** on its page say so and give its update ticket instead.
- **Its folder and credential:** it uses its host's, under the host's folder
  on the bucket.
- **Alerts:** a down app alerts as `cover app vaultwarden on r1: services
  down: its site answers visitors with 502`.
- **Released or removed with its host:** releasing the host releases its
  apps in the same command. Removing the host removes them from the draft.

## Troubleshooting

- Visitors get a 502 and `doctor` fails the cover-site check: the app doesn't
  answer. Any HTTP answer counts, a 401 included.
- `config set cover=…` is undone: the app it names doesn't answer.
- Visitors over HTTP/3 ([Hysteria2](transports/hysteria2.md)) show as Xray's address.
  This is expected.
- Every visitor shows as Docker's bridge address: Docker relays the port
  itself, as for IPv6 without its NAT or behind your own web server.
- `doctor` names an app on `dotdash-relay_default`: it reaches Xray's inbounds
  there. Move it to `dotdash-relay_edge`, the `network` parameter of a cover
  app bundle.
