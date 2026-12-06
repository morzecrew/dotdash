"""The manager's own look at acme-dns, each round: whether its API answers
/health over HTTPS, as the servers' and relays' Caddy reach it, with the days
its certificate has left; and whether its zone answers an SOA at its address
over UDP, as Let's Encrypt asks it. The API goes through the manager's proxy
where it has one (api.app.outbound), as the sync hint's updates do; DNS over
UDP can't, so behind a proxy the zone is skipped. Never raises: each part is
"ok", "skipped" or why not, never a value it read."""

import os
import ssl
import time

import dns.exception
import dns.message
import dns.query
import dns.rcode
import dns.rdatatype
import httpx

from .aggregate import Probe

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
