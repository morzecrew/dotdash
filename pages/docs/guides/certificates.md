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

### Following it from the manager

The manager can follow acme-dns from dotdash-utils 0.4.0 on, as it follows a
server. It then shows it on Machines, offers its updates, and asks it every
round, the way Let's Encrypt and your machines' Caddy do:

- its API's `/health` over HTTPS, and the days its certificate has left;
- its zone's SOA over UDP at its address. Behind the manager's proxy this is
  skipped, as UDP doesn't go through one.

A failure fails the **acme-dns answers** check and sends an alert. The
certificates keep about 30 days of slack, so fix it then, not when they
expire.

To follow one installed already, **Take over** on Machines, with the kind
**Acme**, or **Take over instead** in **Add machine**, which carries over the
name and kind typed there. One added with **Add machine** already has **Take
over** under **Actions** on its page, in place of **Install**. For a new one,
**Add machine** with that kind, then **Install** with its zone, address and
nameserver. Machines lists it under **Utilities**.

A takeover keeps the `register_token` acme-dns holds, so its first document
changes nothing, and the manager registers parents with it. With none, or one
shorter than 32 characters, the first document brings the manager's own. Its
zone, nameserver and address come with its facts, which acme-dns publishes
from dotdash-utils 0.4.0 on. An older release joins too, and the manager
follows it once it is updated. Taking it over again is safe. A network has
one acme-dns.

### Parents from the manager

With acme-dns followed, the manager also keeps each parent's registration and
sends it to every server and relay under the parent as `acme_dns`. It works for
servers and relays of dotdash 0.31 or later. One still under another
`cert_issuer` gets it too, once its CNAME points at it, so you can switch it
with `sudo morzer config set cert_issuer=acme-dns`: its Caddy needs the
registration in place before the switch.

acme-dns's page lists each parent with its machines. For a parent with no
registration:

1. Press **Register**. The manager registers through acme-dns with its token,
   so `registration` stays off. To keep a registration the machines hold
   already, use **Paste…** with the line `register` printed, or with a
   machine's own `acme_dns`.
2. Add the CNAME the dialog shows at your DNS host.

The manager resolves each parent's CNAME every round. The parent's machines
get the registration in their next document once its CNAME points at it.
Until then a machine keeps the `acme_dns` it has. The manager holds no DNS
host's credential, so the records stay yours to add.

**Install**'s **Certificate** choice, **Let's Encrypt over DNS, through
acme-dns**, starts a new server or relay under `cert_issuer=acme-dns`. It
shows only while the manager follows acme-dns. Register the domain's parent
and add its CNAME first: the script carries the parent's registration as
`acme_dns`, and the ticket is refused until the CNAME points at it. A
machine taken over keeps its own `cert_issuer`: switch it with `config set`,
as above.

A server or relay taken over brings its `acme_dns` in as its parent's
registration, when the manager has none for that parent. Take it and acme-dns
over in either order. It needs the machine's facts in, which name its domain,
but not a dotdash release that publishes `cert_issuer`. A machine sent a
document since its takeover brings its `acme_dns` with **Take over again**,
before or after updating it.

Install shows what a machine's domain resolves to once you leave the field. If
the manager holds a registration for the domain's parent, it also shows
whether the parent's CNAME points at it.

A CNAME that pointed at its registration and no longer does fails the
**Each acme-dns parent's CNAME points at its registration** check, as
renewals fail with it.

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
