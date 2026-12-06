# Certificates

`cert_issuer=acme-dns` gives each server and relay a wildcard certificate
over its domain's parent, which keeps the machine's own name out of the
public certificate logs. The default, `acme`, takes a certificate in the
machine's name.

Every certificate a public CA issues goes into the Certificate Transparency
logs, and scanners read them for new names to probe. Under `acme`, each
machine shows up there the day it starts. With the servers kept out of
devices' links
([`direct=false`](devices.md#keeping-the-servers-out-of-devices-links)), the
logs are the main place a server's name still appears. A wildcard names only
the parent: `*.s.example.net` for `x7k2.s.example.net`.

The machine completes TLS for its own name and its CDN names (`cdn_hosts`)
alone. A handshake under any other name, or under none, is refused before
any certificate, so a scan with a name from the logs finds no machine.
[Hysteria2](hysteria2.md) is the exception: under the wildcard it answers
every name under the parent, unless it has
[a certificate of its own](hysteria2.md#its-own-certificate).

## What you need

- **An [acme-dns](https://github.com/acme-dns/acme-dns) server of your
  own** ([below](#an-acme-dns-server)). dotdash hands it the wildcard's
  DNS-01 check through one CNAME, so it works wherever your DNS is hosted.
  Each machine's credential can answer only that check.
- **Separate parents for servers and relays**, such as `*.s.example.net` and
  `*.r.example.net`, or two domains, each with its own registration. A
  relay's credential then takes certificates under the relays' parent only,
  never one valid for a server, and a relay seen tells nothing about where
  the servers are.

## Setting it up

1. Name each machine one label under its parent, a label nobody would
   guess, such as `x7k2.s.example.net`. Point it at the machine with an `A`
   record.
2. On the acme-dns server, register the parent, once per parent, with
   `registration` on for the while
   ([registering a parent](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/#registering-a-parent)):

    ```sh
    sudo morzer config set registration=true
    sudo morzer task run register --output -- s.example.net
    sudo morzer config set registration=false
    ```

    `register` prints the CNAME for step 3 and the `acme_dns` secret for
    step 4. With registration off, it says so and does nothing. Keep the
    secret as you keep the servers' keys: every machine under the parent
    shares it.

3. At your DNS host, add the CNAME as `register` printed it, once per parent:

    ```text
    _acme-challenge.s.example.net.  CNAME  <uuid>.auth.example.org.
    ```

4. On each machine under the parent, server or relay, set the secret, then
   the issuer:

    ```sh
    sudo morzer secret set acme_dns       # the line register printed, then Ctrl-D
    sudo morzer config set cert_issuer=acme-dns
    ```

On a new machine, give `init` `--set cert_issuer=acme-dns` and set the secret
before the first `apply`: a single `apply` under `acme` puts the machine's
name in the logs.

## An acme-dns server

Run your own: whoever runs an acme-dns server can answer your domains'
checks, and the public one is for testing only.
[dotdash-utils](https://morzecrew.github.io/dotdash-utils/) publishes one as
a morzer bundle, `ghcr.io/morzecrew/dotdash-utils/acme-dns`;
[its page](https://morzecrew.github.io/dotdash-utils/latest/utils/acme-dns/)
covers the machine, the DNS records, the install and registering a parent.

- Give it a machine of its own, not a dotdash server or relay, nor the
  manager's machine: the NS record that delegates its zone makes its address
  public.
- Put its zone under a domain apart from the servers' and the relays', such
  as `auth.example.org`. Every domain it serves points a public CNAME into
  that zone, so one under the servers' domain would name it from the
  relays'.

## Limits and troubleshooting

- A domain with two labels, such as `example.net`, has no parent to take a
  wildcard over. Caddy takes a certificate in its own name, over DNS-01.
- A name already in the logs stays there. To keep a machine out, move it to
  a new name under the wildcard.
- Port 80 stays open, for the redirect to HTTPS.
- With the registration missing or malformed, Caddy doesn't start, and
  `doctor` fails the cover-site check.
- With a wrong CNAME, Caddy starts but gets no certificate. Its log says
  why: `sudo docker compose -p dotdash logs caddy`.
