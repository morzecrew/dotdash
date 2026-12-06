# Cover site

Anyone who opens `https://example.com`, or probes port 443, gets the cover
site. The bundled page differs between servers only in its title, so one
server seen reveals the others: give each server a site of its own.

`cover` says what serves the site after your own files: `pages`, the
default, the bundled page; or an app's URL.

## Your own files

Put static files in `/srv/dotdash`, readable by uid 65532. Caddy serves them
as they change, with no restart. A path with no file gets the bundled page,
or the app. To keep the files elsewhere, make `/srv/dotdash` a symlink.

```sh
sudo mkdir -p /srv/dotdash
sudo cp -r ./my-site/. /srv/dotdash/
sudo chmod -R a+rX /srv/dotdash
```

## An app instead of pages

A live app, with its own routes, API answers and login wall, looks like a
site in use. Name the app's URL in `cover`. Caddy passes it every request except subscriptions,
XHTTP and your own files. `cover=pages` goes back to the bundled page.

- **A container on Caddy's network**, `dotdash_edge`, by its name. Prefer
  this: the app needs no published port, and it never meets Xray.

    ```sh
    docker run -d --name cover-app --restart unless-stopped --network dotdash_edge <image>
    sudo morzer config set cover=http://cover-app:8080
    ```

    Attach a running container with
    `docker network connect dotdash_edge <container>`. In a Compose file of
    its own, list `dotdash_edge` under its `networks` as `external: true`, so
    the attachment survives a re-create.

- **Anything published on a port of the host,** as `host.docker.internal`:

    ```sh
    sudo morzer config set cover=http://host.docker.internal:8080
    ```

    The app must listen on all addresses (`-p 8080:8080`) or on Docker's
    bridge address (`-p 172.17.0.1:8080:8080`), not on `127.0.0.1` alone.
    Publishing on all addresses also opens the port to the internet: close
    it in the firewall, or publish on the bridge address only.

Pick a popular open-source app that many people run on their own domains,
and run it as its project publishes it. It then hides among thousands of
installs. An app of your own, or one changed to look unique, stands alone.
Keep it current, never leave a first-run page or a default password
reachable, and turn off the calls it makes to the outside. Use more than one
such app across your machines, so one face learned blocks fewer of them.

What the app gets:

- Requests for this domain as `Host`, as behind any reverse proxy.
- Each visitor's address as `X-Forwarded-For`, so per-address limits hold.
  Caddy takes it from Xray's PROXY header alone, and replaces one a visitor
  sends.
- Its own headers reach visitors as a stock reverse proxy passes them.
  Caddy adds HSTS, `X-Content-Type-Options` and `Referrer-Policy` only where
  the app sends none, and removes only its own `Server` and the `Via` it
  adds.

## An app installed with morzer

An app shipped as a morzer bundle installs beside this server as a second
installation, updated and rolled back on its own, and joins `dotdash_edge`
as an external network. Install this server, then the app, then point
`cover` at it once the app reports healthy.

With two installations on the machine, each command names its own with
`--product`. The commands on these pages leave it out.

```sh
sudo morzer --product dotdash config set cover=http://<app>:8080
sudo morzer shell dotdash    # a shell where every command means this server
```

On a relay the product is `dotdash-relay` and the network
`dotdash-relay_edge`. On either, the app shares that network with Caddy
alone, never with Xray.

An app on a relay may call a site on a relay this one goes through (`via`).
To send those calls through the tunnel, name that site in `tunnel_host` and
have the app call `http://caddy:8090`, with no TLS. Caddy sends them on as
HTTPS inside the link to that relay, which then sees one TLS client from
this one instead of two.

```sh
sudo morzer --product dotdash-relay config set tunnel_host=peer.example.net
```

## Troubleshooting

- `doctor` asks the app from inside Caddy. Any HTTP answer counts, a 401
  from a login wall included. With no answer, visitors get a 502 and the
  cover-site check fails, and `config set cover=…` is undone.
- A visitor over HTTP/3, through [Hysteria2](hysteria2.md), shows as Xray's
  address. Where Docker relays the port itself, as for IPv6 without its NAT
  or behind a web server of your own on this machine, every visitor shows as
  Docker's bridge address.
- `doctor` names an app on `dotdash-relay_default`: it works there, but
  reaches Xray's inbounds too. Move it to `dotdash-relay_edge`. A cover app
  bundle takes the network as its `network` parameter.
