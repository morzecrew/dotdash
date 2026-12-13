"""ipapi.is's word on each server's exit, with the operator's key
(Settings.ipapi_key): what it detects the address to be (a datacenter, a
VPN and which, a proxy, Tor, an abuser, a mobile line, a crawler), who
owns it and how much of their network is seen in abuse, and its hostname.
A second opinion beside CleanIP's (app.cleanip), read the same way: by an
app.cleanip.Ips with this lookup, every EVERY seconds, never raised.

The key goes in a POST body, never a URL: ipapi.is's free plan counts every
lookup against 1,000 a day, which the exits' rounds stay far under."""

import ipaddress
import re

import httpx
from pydantic import BaseModel

from .cleanip import TIMEOUT, Failed

API = "https://api.ipapi.is"


class IpapiCheck(BaseModel):
    """What ipapi.is said of an address when it was read (at), each as it
    says it, None where it doesn't."""
    ip: str
    at: int
    hostname: str | None = None
    datacenter: bool | None = None
    # The datacenter's name: "Example Hosting".
    datacenter_name: str | None = None
    vpn: bool | None = None
    # The VPN it is a known exit of, by name.
    vpn_service: str | None = None
    proxy: bool | None = None
    tor: bool | None = None
    abuser: bool | None = None
    mobile: bool | None = None
    crawler: bool | None = None
    company: str | None = None
    # isp, hosting, business, education, government.
    company_type: str | None = None
    # The share of the company's network seen in abuse lately, 0 to 1, and its
    # word for it: "Very Low", "Low", "Elevated", "High", "Very High".
    abuser_score: float | None = None
    abuser_level: str | None = None
    # Where it is, as two letters: the exit's flag.
    country_code: str | None = None
    # Its network, as app.cleanip's IpCheck has it: the AS number and its owner.
    asn: int | None = None
    as_name: str | None = None


def parse(ip: str, body: dict, at: int) -> IpapiCheck:
    """An answer as an IpapiCheck: unknown or malformed fields left out."""
    flag = lambda k: body[k] if isinstance(body.get(k), bool) else None
    text = lambda d, k: d[k] if isinstance(d, dict) and isinstance(d.get(k), str) and d[k] else None
    company, vpn, dc, asn = body.get("company"), body.get("vpn"), body.get("datacenter"), body.get("asn")
    score = re.fullmatch(r"\s*([0-9.]+)\s*\(([^)]+)\)\s*", text(company, "abuser_score") or "")
    number = asn.get("asn") if isinstance(asn, dict) else None
    return IpapiCheck(ip=ip, at=at, hostname=text(body, "hostname"), datacenter=flag("is_datacenter"),
                      datacenter_name=text(dc, "datacenter"), vpn=flag("is_vpn"), vpn_service=text(vpn, "service"),
                      proxy=flag("is_proxy"), tor=flag("is_tor"), abuser=flag("is_abuser"), mobile=flag("is_mobile"),
                      crawler=flag("is_crawler"), company=text(company, "name"), company_type=text(company, "type"),
                      abuser_score=float(score[1]) if score else None, abuser_level=score[2] if score else None,
                      country_code=text(body.get("location"), "country_code"),
                      asn=number if type(number) is int else None, as_name=text(asn, "org"))


def lookup(ip: str, key: str, at: int, transport: httpx.BaseTransport | None = None) -> tuple[IpapiCheck, None]:
    """ipapi.is's word on ip; no quota header to pass on. Raises Failed."""
    ip = str(ipaddress.ip_address(ip))
    try:
        with httpx.Client(timeout=TIMEOUT, transport=transport) as client:
            r = client.post(API, json={"q": ip, "key": key, "v": 1})
    except httpx.HTTPError as e:
        raise Failed(f"api.ipapi.is did not answer: {type(e).__name__}") from None
    try:
        body = r.json()
    except ValueError:
        raise Failed(f"api.ipapi.is answered HTTP {r.status_code}, not JSON") from None
    if r.status_code != 200 or not isinstance(body, dict) or "error" in body:
        code = body.get("error_code") if isinstance(body, dict) else None
        raise Failed(f"api.ipapi.is refused it: {code or f'HTTP {r.status_code}'}", quota=r.status_code == 429,
                     key=r.status_code in (401, 403))
    return parse(ip, body, at), None
