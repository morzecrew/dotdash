# Run the manager

`dotdash-manager` runs a whole network from a local web UI: server groups,
devices, servers, relays and canaries. It makes each group's keys and writes
every machine's devices, relays and servers. It takes a relay its canaries
find blocked out of devices' links.

## How it reaches the machines

The manager never logs in to a machine, and no machine connects to it. Each
machine follows it through morzer's
[desired state](https://morzecrew.github.io/morzer/latest/operating/managing-from-elsewhere/).
It pulls a signed, encrypted document from a bucket every 2 minutes (5 for a
canary). It publishes its [facts](../operate/server.md#managed-from-elsewhere)
there every 3 minutes (5 for a canary, acme-dns or a cover app).

```text
the browser ──▶ dotdash-manager ──▶ one document per machine ──▶ the bucket ──▶ each machine
http://localhost:8470     ▲                                          │
                          └──────── servers' and relays' facts ◀─────┘
```

Run it on your own Linux machine with Docker Compose, or on a server or VM
with morzer. Never run it on a machine it manages. Run the release your
machines run, or a later one.

It answers on `localhost:8470` only, unless you
[serve it under a name](#serving-it-under-a-name). It runs as an unprivileged
user in a read-only container. Everything it keeps is sealed under a
passphrase, which it stretches with Argon2id at 256 MiB.

## On a laptop, with Docker Compose

1. From a checkout of this repository at the tag your machines run, start it
   and read its one-time setup code:

    ```sh
    docker compose -f bundles/manager/compose/compose.yaml up -d
    docker compose -p dotdash-manager logs manager
    ```

2. Browse to <http://localhost:8470>, not `127.0.0.1`, and go on with
   [Set it up](first-run.md).

To update, pull and start it again, then unlock it. Every start leaves it
locked.

```sh
docker compose -f bundles/manager/compose/compose.yaml pull
docker compose -f bundles/manager/compose/compose.yaml up -d
```

- **Image**: `ghcr.io/morzecrew/dotdash/images/manager:stable`. To pin a
  release, set
  `DOTDASH_MANAGER_IMAGE_MANAGER=ghcr.io/morzecrew/dotdash/images/manager:<version>`.
- **Network**: the host's, bound to 127.0.0.1. On macOS and Windows, Docker
  Desktop's loopback isn't yours: run it with uv ([For development](#for-development)).
- **Data**: the `dotdash-manager_data` volume, sealed under the passphrase. It
  holds `manager.key`, `network.sealed`, [`history.db`](../operate/monitoring.md#history)
  and `backups/`.
- **Memory**: unlocking needs the 1 GiB it is given.

## On a server or VM, with morzer

The bundle `ghcr.io/morzecrew/dotdash/manager` runs the same compose file.
Use a machine of its own, never one it manages. It needs Docker, sops, age and
morzer ([`bootstrap.sh`](index.md#what-every-machine-needs)), and a
recovery key kept off it, as a [server](server.md) does.

1. Install it and read its setup code:

    ```sh
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/manager:stable \
      --recovery-recipient age1…
    sudo morzer apply
    sudo morzer logs manager
    ```

2. Forward `localhost:8470` from your own machine, then browse to
   <http://localhost:8470>. Run tickets' one-liners through the same tunnel.

    ```sh
    ssh -N -L 8470:127.0.0.1:8470 <the VM>
    ```

| Task | Command |
|---|---|
| Update | `sudo morzer update --stage`, then `sudo morzer update --to <version>`. Unlock it afterwards. |
| Back up | `sudo morzer backup`. `sudo morzer backup target add` keeps backups off the machine. |
| Restore | `sudo morzer restore --force --confirm <installation id>`. It comes back locked, under the passphrase it had then. |
| Check | `sudo morzer doctor` passes while the service answers, locked or not. |

Unattended updates
(`update.channel=oci://ghcr.io/morzecrew/dotdash/manager:stable`) leave it
locked, renewing nothing, until you unlock it.

## Serving it under a name

The bundle can serve the manager at `https://<name>` through a Caddy front of
its own.

!!! warning
    Set `acme_dns` and `cert_issuer` before the `apply` that sets `domain`.
    One `apply` under `acme` puts the name in the Certificate Transparency
    logs for good.

1. Point the name's `A` (and `AAAA`) record at the machine.
2. Set the registration, the name and, optionally, `allow`:

    ```sh
    sudo morzer secret set acme_dns          # under acme-dns: the registration, then Ctrl-D
    sudo morzer config set domain=x7.m.example.net cert_issuer=acme-dns
    sudo morzer config set --set-file allow=allow.txt     # optional, below
    sudo morzer apply
    ```

3. Unlock the manager. Changing `domain` or `https_port` restarts it.

| Parameter | Default | |
|---|---|---|
| `domain` | empty | the name; empty runs no front |
| `front` | `caddy` | `caddy`, or `external` for a front of yours ([below](#behind-a-front-of-yours)) |
| `cert_issuer` | `acme` | `acme` (needs port 80 while it checks), `acme-dns` (a wildcard over the name's parent, the `acme_dns` secret) or `internal` (Caddy's own CA, for a machine the internet can't reach) |
| `allow` | empty | addresses or CIDR ranges the front answers, one per line, `#` for comments; empty answers all |
| `https_port` | `443` | the front's port; the address becomes `https://<name>:<port>` |

- **Use a parent of its own**, never the fleet's, with its own acme-dns
  registration. Any machine holding the parent's wildcard could pass for the
  manager.
- **`allow` is the strongest gate.** Your servers' exit addresses make a good
  list. A changing home address locks you out until you edit `allow` over
  SSH. Run tickets' one-liners from an allowed address.
- **Passkeys are bound to the name.** Sign in at the name with TOTP and the
  passphrase, then enrol a passkey there. Set TOTP up over the tunnel first if
  you have none.
- **The tunnel still works** when the front doesn't.

### Behind a front of yours

Where your own TLS front holds 443 on the same machine, set `front=external`
and point yours at the manager:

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

- Pass the browser's `Host` on.
- Set `X-Forwarded-For` to the connection's address, replacing any the client
  sent, as Caddy does by default. Sign-in limits rely on it.
- `cert_issuer` and `allow` do nothing here. Set `https_port` if yours isn't
  on 443.
- Without the bundle, serve it with `--origin https://<name>` (or
  `DOTDASH_MANAGER_ORIGIN`).

## Through a proxy

The manager can send every request it makes through an `http://`,
`socks5://` or `socks5h://` proxy. The bucket's log then names the proxy.
Nothing goes directly.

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

`docker inspect` shows the value to root on that machine.

## For development

From `images/manager/`, with morzer and age on your `PATH`:

```sh
(cd web && npm ci && npm run build)             # the web UI, which the service serves at /
uv run dotdash-manager serve --data ./data      # http://localhost:8470
```

`npm run dev` in `web/` serves the UI with live reload.

## What it leaves alone

Upstreams, ports, profiles and domains stay yours, set on each machine.
**Install** turns on the `warm` and `openvpn` profiles its upstreams need;
the rest stay yours. So do a relay's own keys, `name` and `nonce`. While sync is on, `config set` refuses
a value the manager sets. `--force` changes it until the next document.

Give every server of a group the same profiles and transport ports. The
manager says when they differ.

To change a relay's transports, change its profiles and ports on the relay.
The manager puts its new line on the servers, and devices get it at their
next refresh. See [what changes the line](../reference/relay.md#what-changes-the-relays-line).
The line's `cdn=`, `origin=` and `cdn-only` words come from the relay's
[CDNs](../guides/manager-cdns.md) in the manager.

## Troubleshooting

- **The browser gets 421, or a passkey fails**: use `localhost:8470`, not
  `127.0.0.1`.
- **Pages render wrong after a machine update**: update the manager to that
  release or later.
- **Reads and publishes fail with a proxy set**: the proxy doesn't answer.
  **Apply** and **Machines** say so.
- **You're locked out by `allow`**: edit `allow` over SSH, or use the tunnel.
