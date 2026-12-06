# Install

Run the manager on your own machine with Docker Compose, or on a server or VM
of yours with morzer. Either way it answers on that machine alone, unless the bundle
[serves it under a name](#serving-it-under-a-name).

## On a laptop, with Docker Compose

From a checkout of this repository at the tag your machines run:

```sh
docker compose -f bundles/manager/compose/compose.yaml up -d
docker compose -p dotdash-manager logs manager      # its one-time setup code
```

Then browse to <http://localhost:8470>: `localhost`, not `127.0.0.1`, which
passkeys refuse and the service answers with 421.

- **The image** is `ghcr.io/morzecrew/dotdash/images/manager`, released with
  dotdash: `:stable` by default, or a release's own tag with
  `DOTDASH_MANAGER_IMAGE_MANAGER=ghcr.io/morzecrew/dotdash/images/manager:<version>`
  before `up`. It carries the morzer and age it needs. Run the release your
  machines run, or a later one: an older manager may not render what a newer
  machine takes.
- **The host's network.** It runs on it, bound to 127.0.0.1, so nothing beyond
  the machine reaches it, which no published port can promise. Docker Desktop
  on macOS and Windows runs containers in a VM, whose loopback isn't yours:
  there, run it with uv, below.
- **Its data** is the `dotdash-manager_data` volume: `manager.key`,
  `network.sealed`, [`history.db`](monitoring.md#history) and `backups/`, sealed under the passphrase. Nothing outside
  them names a server, relay, bucket or device.
- **To update**, `docker compose -f bundles/manager/compose/compose.yaml pull`,
  then `up -d` again. It starts locked, as every start does.
- **Hardened** as the bundles are: an unprivileged user, a read-only root,
  every capability dropped, no core dumps, and 1 GiB of memory, which
  unlocking needs (Argon2id at 256 MiB).

## On a server or VM, with morzer

The bundle `ghcr.io/morzecrew/dotdash/manager` runs the same compose file,
on a machine of its own: never one it manages. With Docker, sops, age and
morzer on it ([`bootstrap.sh`](../index.md#what-every-machine-needs)), and the
public half of a recovery key kept off it, as a
[server's](../server/install.md):

```sh
sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/manager:stable \
  --recovery-recipient age1…
sudo morzer apply
sudo morzer logs manager      # its one-time setup code
```

From your own machine, forward your `localhost:8470` to it over SSH, then
browse to <http://localhost:8470> there. Tickets' one-liners run there too,
through the same tunnel:

```sh
ssh -N -L 8470:127.0.0.1:8470 <the VM>
```

- **The image** is the release's own, pinned by digest: the bundle's `X.Y.Z`
  runs `images/manager:X.Y.Z`.
- **To update**, `sudo morzer update --stage`, then
  `sudo morzer update --to <version>`. It starts locked, as every start does,
  so unlock it afterwards. Unattended updates
  (`update.channel=oci://ghcr.io/morzecrew/dotdash/manager:stable`) would
  leave it locked, renewing nothing, until you do.
- **Backups**: `sudo morzer backup`, which every update takes first, copies
  its data volume while it runs; `sudo morzer backup target add` keeps them
  off the machine. `sudo morzer restore --force --confirm <installation id>`
  puts one back, locked, under the passphrase as it was then. Its own
  [snapshots and recovery kit](access.md#backups-and-the-recovery-kit) work as on a
  laptop.
- **`sudo morzer doctor`** passes while the service answers, locked or not.

## Serving it under a name

The bundle can serve the manager at `https://<name>` too, through a Caddy
front of its own on the same machine, so a browser reaches it without the
tunnel. Point the name's `A` (and `AAAA`) record at the machine, then:

```sh
sudo morzer secret set acme_dns          # under acme-dns: the registration, then Ctrl-D
sudo morzer config set domain=x7.m.example.net cert_issuer=acme-dns
sudo morzer config set --set-file allow=allow.txt     # optional, below
sudo morzer apply
```

| Parameter | Default | |
|---|---|---|
| `domain` | empty | the name; empty runs no front, and nothing listens beyond loopback |
| `front` | `caddy` | `caddy`, the bundle's own, or `external`, a front of yours on the same machine ([below](#behind-a-front-of-yours)) |
| `cert_issuer` | `acme` | `acme` (Let's Encrypt, which needs port 80 reachable while it checks), `acme-dns` (a wildcard over the name's parent, the `acme_dns` secret) or `internal` (Caddy's own CA, for a machine the internet can't reach) |
| `allow` | empty | the addresses the front answers, one IPv4 or IPv6 address or CIDR range per line, `#` starting a comment; empty answers every address |
| `https_port` | `443` | the port the front listens on, when 443 is taken; the address is then `https://<name>:<port>` |

A change of `domain` takes `sudo morzer apply`, which starts Caddy, or removes
it once `domain` is empty again, and restarts the service, so unlock it
afterwards. `allow` and `cert_issuer` restart Caddy alone, `https_port` the
service too.

- **Its own parent, never the fleet's.** Under `acme-dns` the certificate is
  a wildcard over the name's parent, `*.m.example.net` for
  `x7.m.example.net`, as for [servers and relays](../server/certificates.md),
  with a registration of its own. Any machine that holds the key of the
  wildcard over a parent can pass for every name under it, so with the
  manager under the fleet's parent a server or relay could stand in for it
  and relay your passkey sign-in to the real one. Set the secret and
  `cert_issuer` before the `apply` that sets `domain`: one `apply` under
  `acme` puts the name in the logs for good.
- **The name is not a secret.** The wildcard keeps it out of the Certificate
  Transparency logs, where `acme` puts it, but every visit still sends it in
  the clear, in the DNS lookup and in the TLS SNI. Anyone who learns it finds
  the manager's sign-in, which is what the passphrase, the login factor and
  the per-address sign-in limits are for.
- **`allow` is the strongest gate, and costs nothing.** Any other address gets
  no answer at all: the connection is closed before the manager sees the
  request. Your own servers' exit addresses make a good list, with your
  browser going out through your own network. A home or mobile address that
  changes locks you out until you edit `allow` over SSH. Tickets' one-liners
  then fetch from the name, so run them from an allowed address too.
- **Passkeys are bound to the name** they were enrolled at: one enrolled at
  `localhost:8470` doesn't sign in at the name. Sign in there with TOTP and
  the passphrase, which work at both (set TOTP up over the tunnel first if
  you have none), then enrol a passkey at the name too.
- **The tunnel still works**: the service still answers `localhost:8470`, the
  way in when the front doesn't.
- **The front** sets `X-Forwarded-For` to the address the connection came
  from and drops any a client sends, which the per-address limits rely on;
  it caps request bodies at 32 MiB, cuts off a client that sends slowly, and
  speaks HTTP/1.1 and HTTP/2 alone. Under `acme` port 80 opens only while the
  CA checks; under `acme-dns` and `internal`, never.

### Behind a front of yours

Where a TLS front of yours already holds the machine's 443, such as a Caddy
serving other names, `front=external` has the manager answer the name and
runs no front of the bundle's: yours passes requests on to it.

```sh
sudo morzer config set domain=x7.m.example.net front=external
sudo morzer apply
```

```caddy
x7.m.example.net {
	request_body {
		max_size 32MiB
	}
	reverse_proxy 127.0.0.1:8470
}
```

- **On the same machine:** the service listens on its loopback alone, so
  yours runs there too, as a process or a container on the host's network.
- **As Caddy does by default:** the browser's `Host` passed on, and
  `X-Forwarded-For` set to the connection's address, replacing any the
  client sent (no `trusted_proxies`). The manager trusts that header from
  `127.0.0.1` alone and limits sign-in failures by it; a front that passes
  a client's own lets anyone pick the address they're limited as.
- **The certificate, `allow` and the rest are yours:** `cert_issuer` and
  `allow` do nothing here. The same advice holds: a name under a parent of
  its own, never under a wildcard the fleet's machines hold.
- **Another port:** `https_port` names the one yours serves the name on, when
  it isn't 443.
- **Without the bundle,** with uv, serve it with `--origin https://<name>`
  (or `DOTDASH_MANAGER_ORIGIN`) behind such a front.

## For development

From `images/manager/`, with morzer and age on your `PATH`:

```sh
(cd web && npm ci && npm run build)             # the web UI, which the service serves at /
uv run dotdash-manager serve --data ./data      # http://localhost:8470
```

`npm run dev` in `web/` serves the UI with live reload on a port of its own,
passing `/api` on to the service.

## Through a proxy

Every request the manager makes, to the bucket, to Telegram, to acme-dns and
to the registry it reads each kind's newest release from,
can leave through a proxy instead of its own address, so the bucket's log
names the proxy's: `http://`, `socks5://` or `socks5h://`, with a login
before `@` or none. Nothing then goes directly, and its own loopback stays
its own.

```sh
# on a server or VM, the bundle (morzer 0.20 or later)
sudo morzer secret set proxy <<'END'
socks5h://user:pass@203.0.113.9:1080
END
# on a laptop, Compose: an env file of your own, beside compose.yaml
echo 'DOTDASH_MANAGER_PROXY=socks5h://user:pass@203.0.113.9:1080' > proxy.env
printf 'services:\n  manager:\n    env_file: %s/proxy.env\n' "$PWD" > proxy.yaml
docker compose -f bundles/manager/compose/compose.yaml -f proxy.yaml up -d
# for development
uv run dotdash-manager serve --data ./data --proxy socks5h://…
```

A proxy that doesn't answer fails the manager's reads and publishes, which
Apply and the machines' page then say, rather than sending them directly.
The value reaches the service as a variable, which `docker inspect` shows to
root on that machine.
