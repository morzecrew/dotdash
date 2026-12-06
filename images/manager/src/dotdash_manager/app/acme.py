"""acme-dns, as the manager follows it.

Its own look, each round: whether its API answers
/health over HTTPS, as the servers' and relays' Caddy reach it, with the days
its certificate has left; and whether its zone answers an SOA at its address
over UDP, as Let's Encrypt asks it. The API goes through the manager's proxy
where it has one (api.app.outbound), as the sync hint's updates do; DNS over
UDP can't, so behind a proxy the zone is skipped. Never raises: each part is
"ok", "skipped" or why not, never a value it read.

The parents: every server and relay under cert_issuer=acme-dns takes a
wildcard over its domain's parent, whose _acme-challenge CNAME hands the
DNS-01 check to one registration (Settings.registrations). The manager
registers a parent through acme-dns's /register, with the token its document
gave it, or takes one pasted or read from a machine. Each round it resolves
every parent's CNAME; once it points at the parent's registration, the
machines under it get the registration as acme_dns (apply.documents). The
DNS records stay the operator's: the manager holds no DNS provider's
credential."""

import json
import os
import ssl
import time
from urllib.parse import urlsplit

import dns.exception
import dns.message
import dns.query
import dns.rcode
import dns.rdatatype
import dns.resolver
import httpx
from pydantic import ValidationError

from .. import Refused
from ..core.roster import Network
from .aggregate import Probe, Registration

TIMEOUT = 10
DAY = 86400


def api_url(f: dict) -> str:
    """acme-dns's API, as its facts give it: plain HTTP on 443 under api_tls=none."""
    return f"https://{f['zone']}" if f["api_tls"] == "letsencrypt" else f"http://{f['zone']}:443"


def probe(f: dict, now: int | None = None) -> Probe:
    """acme-dns, as its facts (adapters.morzer.UtilityFacts) say to reach it."""
    now = int(time.time()) if now is None else now
    api, days = _api(f, now)
    return Probe(at=now, api=api, dns=_zone(f), cert_days=days)


def _api(f: dict, now: int) -> tuple[str, int | None]:
    try:
        # Inside the client, so the connection and its certificate are still there to read.
        with httpx.Client(timeout=TIMEOUT) as c:
            r = c.get(f"{api_url(f)}/health")
            if r.status_code != 200:
                return f"answered {r.status_code} {r.reason_phrase}", None
            tls = (s := r.extensions.get("network_stream")) and s.get_extra_info("ssl_object")
            cert = tls.getpeercert() if tls else None
    except httpx.HTTPError as e:
        return f"no answer: {type(e).__name__}", None
    days = (int(ssl.cert_time_to_seconds(cert["notAfter"])) - now) // DAY if cert and "notAfter" in cert else None
    return "ok", days


def _zone(f: dict) -> str:
    if any(os.environ.get(v) for v in ("HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy")):
        return "skipped"
    try:
        r = dns.query.udp(dns.message.make_query(f["zone"], dns.rdatatype.SOA), f["address"], timeout=5)
    except (dns.exception.DNSException, OSError, ValueError) as e:
        return f"no answer: {type(e).__name__}"
    if r.rcode() != dns.rcode.NOERROR or not any(a.rdtype == dns.rdatatype.SOA for a in r.answer):
        return f"answered {dns.rcode.to_text(r.rcode())} with no SOA"
    return "ok"


def addresses(name: str) -> tuple[list[str], str | None]:
    """name's A and AAAA records as the manager's resolver answers them,
    for a machine onboarded: none, with why, before its records are in."""
    found, why = [], None
    for kind in ("A", "AAAA"):
        try:
            found += [r.to_text() for r in dns.resolver.resolve(name, kind, lifetime=5)]
        except dns.resolver.NXDOMAIN:
            return [], "no such name"
        except dns.resolver.NoAnswer:
            continue
        except (dns.exception.DNSException, OSError) as e:
            why = f"no answer: {type(e).__name__}"
    return found, None if found else why or "no A or AAAA record"


def parent_of(f: dict, kind: str) -> str | None:
    """The parent a server's or relay's wildcard is over, under
    cert_issuer=acme-dns, as its facts say (0.31 and later): its domain, a
    relay's site, but its first label. None otherwise, and for a two-label
    domain, which takes its own name's certificate."""
    if f.get("cert_issuer") != "acme-dns":
        return None
    return parent(str(f.get("domain" if kind == "server" else "site") or ""))


def parent(domain: str) -> str | None:
    """The parent a wildcard over domain's is over: domain but its first
    label, for three labels or more."""
    labels = domain.split(".")
    return ".".join(labels[1:]) if len(labels) > 2 else None


def parents(roster: Network, facts: dict) -> dict[str, list[str]]:
    """Each parent, with the servers and relays under it."""
    out: dict[str, list[str]] = {}
    for m in [*roster.server, *roster.relay]:
        if p := parent_of(facts.get(m.name) or {}, m.kind):
            out.setdefault(p, []).append(m.name)
    return out


def challenge(parent: str, fulldomain: str | None) -> str:
    """_acme-challenge.<parent> as the manager's resolver answers it: "ok"
    where it is a CNAME to fulldomain, else what it is."""
    try:
        answer = dns.resolver.resolve(f"_acme-challenge.{parent}", "CNAME", lifetime=5)
    except dns.resolver.NXDOMAIN:
        return "missing"
    except dns.resolver.NoAnswer:
        return "not a CNAME"
    except (dns.exception.DNSException, OSError) as e:
        return f"no answer: {type(e).__name__}"
    target = str(answer[0].target).rstrip(".").lower()
    return "ok" if fulldomain and target == fulldomain.lower() else f"points at {target}"


def register(f: dict, token: str) -> Registration:
    """A new registration, through acme-dns's /register with the token its
    document gave it; Refused saying why not."""
    url = api_url(f)
    try:
        r = httpx.post(f"{url}/register", headers={"Authorization": f"Bearer {token}"}, timeout=TIMEOUT)
    except httpx.HTTPError as e:
        raise Refused(f"acme-dns did not answer: {type(e).__name__}") from None
    if r.status_code == 403:
        raise Refused("acme-dns refused the manager's token: Publish its document, and wait for it to apply")
    if r.status_code >= 400:
        raise Refused(f"acme-dns refused the registration: {r.status_code} {r.reason_phrase}")
    try:
        v = r.json()
        return Registration(username=v["username"], password=v["password"], subdomain=v["subdomain"],
                            fulldomain=v["fulldomain"], server_url=url)
    except (ValueError, KeyError, TypeError, ValidationError):
        raise Refused("acme-dns answered no registration") from None


def parse(text: str) -> Registration:
    """A registration pasted: the JSON line dotdash-utils' `register` prints,
    or a machine's acme_dns secret, its fulldomain from its subdomain and
    the API's host; Refused saying why not, never with a value."""
    line = next((s.strip() for s in text.splitlines() if s.strip().startswith("{")), "")
    try:
        v = json.loads(line)
    except json.JSONDecodeError:
        raise Refused('Not a registration: paste the JSON line, {"username": …}') from None
    if not isinstance(v, dict):
        raise Refused('Not a registration: paste the JSON line, {"username": …}')
    host = urlsplit(str(v.get("server_url") or "")).hostname
    full = v.get("fulldomain") or (host and v.get("subdomain") and f"{v['subdomain']}.{host}")
    try:
        return Registration(username=v.get("username"), password=v.get("password"), subdomain=v.get("subdomain"),
                            fulldomain=full, server_url=v.get("server_url"))
    except ValidationError as e:
        names = sorted({str(err["loc"][0]) for err in e.errors()})
        raise Refused(f"Not a registration: {', '.join(names)} is missing or malformed") from None


def secret(r: Registration) -> str:
    """The acme_dns secret a server's or relay's Caddy reads."""
    return json.dumps({"username": r.username, "password": r.password, "subdomain": r.subdomain,
                       "server_url": r.server_url})
