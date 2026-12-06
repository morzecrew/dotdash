# Certificates

`cert_issuer=acme-dns` gives each server and relay a wildcard certificate over
its domain's parent. The machine's own name then stays out of the public
certificate logs. The default, `acme`, takes a certificate in the machine's
name.

Scanners read the Certificate Transparency logs for new names to probe. Under
`acme`, each machine appears there the day it starts. With
[`direct=false`](devices.md#keeping-the-servers-out-of-devices-links), the
logs are the main place a server's name still shows. A wildcard names only the
parent: `*.s.example.net` for `x7k2.s.example.net`.

The machine completes TLS only for its own name and its `cdn_hosts`. It
refuses any other name before showing a certificate. [Hysteria2](transports/hysteria2.md)
is the exception, unless it has [a certificate of its
own](transports/hysteria2.md#its-own-certificate).

## What you need

- An [acme-dns](https://github.com/acme-dns/acme-dns) server of your own
  ([below](#an-acme-dns-server)). One CNAME hands it the DNS-01 check,
  wherever your DNS is hosted.
- Separate parents for servers and relays, such as `*.s.example.net` and
  `*.r.example.net`. Each gets its own registration. A relay's credential then
  can't take a certificate valid for a server.

## Setting it up

1. Name each machine with one label under its parent that nobody would guess,
   such as `x7k2.s.example.net`. Point an `A` record at the machine.
2. On the acme-dns server, register the parent, once per parent. Turn
   `registration` off again afterwards ([registering a
   parent](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/#registering-a-parent)).

    ```sh
    sudo morzer config set registration=true
    sudo morzer task run register --output -- s.example.net
    sudo morzer config set registration=false
    ```

    `register` prints the CNAME and the `acme_dns` secret. Every machine under
    the parent shares the secret, so keep it as you keep the servers' keys.

3. At your DNS host, add the CNAME as printed, once per parent:

    ```text
    _acme-challenge.s.example.net.  CNAME  <uuid>.auth.example.org.
    ```

4. On each machine under the parent, set the secret, then the issuer:

    ```sh
    sudo morzer secret set acme_dns       # the line register printed, then Ctrl-D
    sudo morzer config set cert_issuer=acme-dns
    ```

On a new machine, give `init` `--set cert_issuer=acme-dns` and set the secret
before the first `apply`. One `apply` under `acme` puts the name in the logs.

## An acme-dns server

Run your own. Whoever runs an acme-dns server can answer your domains' checks,
and the public one is for testing only.
[dotdash-utils](https://morzecrew.github.io/dotdash-utils/) publishes one as a
morzer bundle, `ghcr.io/morzecrew/dotdash-utils/acme-dns`. [Its
page](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/) covers
the machine, the DNS records, the install and registration.

- Give it a machine of its own. Its NS record makes its address public, so not
  a dotdash server, relay or manager.
- Put its zone under a domain apart from the servers' and the relays', such as
  `auth.example.org`.

## Limits and troubleshooting

- A two-label domain, such as `example.net`, has no parent. Caddy takes a
  certificate in its own name over DNS-01.
- A name already in the logs stays there. Move the machine to a new name under
  the wildcard.
- Port 80 stays open, for the redirect to HTTPS.
- Caddy doesn't start and `doctor` fails the cover-site check: the
  registration is missing or malformed.
- Caddy starts but has no certificate: the CNAME is wrong. Check
  `sudo docker compose -p dotdash logs caddy`.
- `register` does nothing: turn `registration` on first.
