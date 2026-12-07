"""CleanIP's word on each server's exit (api.cleanip.io's v2 lookup), with the
operator's key (Settings.cleanip_key): its score and grade, the address's
use and origin, its network and the proxy, VPN and Tor flags.

A key counts each address it hasn't looked up within 30 days against a daily
quota of new addresses (20 on the free plan), and every lookup of one it has
is free. So each exit is read again every EVERY seconds, from the observe
loop, outside its lock, and an address this process hasn't read yet only
while the quota the last answer left (X-IP-Quota-Remaining) and NEW a day
allow. Kept in memory: after a restart, the reads are of addresses already
counted. Refused, offline or malformed is said (why), never raised; the
last good word on an address is kept. Through the manager's proxy, as
app.releases reads: httpx reads the environment's HTTPS_PROXY."""

import asyncio
import ipaddress
import logging
import time
from collections.abc import Callable

import httpx
from pydantic import BaseModel

log = logging.getLogger(__name__)

API = "https://api.cleanip.io/api/v2"
TIMEOUT = 10
EVERY = 6 * 3600
# A refused or failed round, again after this; a key refused waits for a new one.
RETRY = 3600
# New addresses a day at most, whatever the quota says: the free plan's.
NEW = 20
DAY = 86400


class Failed(Exception):
    """Why an address wasn't read, never with the key in it; quota: CleanIP's
    quota of new addresses or calls is spent; key: it refused the key."""

    def __init__(self, why: str, quota: bool = False, key: bool = False):
        super().__init__(why)
        self.quota, self.key = quota, key


class IpCheck(BaseModel):
    """What CleanIP said of an address when it was read (at), in its own
    words; each as the plan returns it, None where it doesn't."""
    ip: str
    at: int
    score: int | None = None
    grade: str | None = None
    # datacenter, residential, mobile, …, and its label: "Datacenter IP".
    usage: str | None = None
    usage_label: str | None = None
    # native, broadcast, dns or cdn, and its label: "Broadcast IP".
    origin: str | None = None
    origin_label: str | None = None
    country_code: str | None = None
    asn: int | None = None
    as_name: str | None = None
    # isp, hosting, business, …, and its label: "Hosting".
    as_type_label: str | None = None
    proxy: bool | None = None
    vpn: bool | None = None
    tor: bool | None = None


class IpsView(BaseModel):
    """The key set or not (never shown), how the last round went, and how
    many new addresses the quota has left, as its last answer said."""
    key: bool
    state: str
    why: str | None = None
    read_at: int | None = None
    remaining: int | None = None
    checked: int = 0


def parse(ip: str, body: dict, at: int) -> IpCheck:
    """A v2 answer, simple or full, as an IpCheck: unknown fields left out."""
    loc, asn, kind = body.get("location") or {}, body.get("asn") or {}, body.get("ip_type") or {}
    score, risk = body.get("score") or {}, body.get("risk") or {}
    flag = lambda k: risk[k] if isinstance(risk.get(k), bool) else None  # noqa: E731
    text = lambda d, k: d[k] if isinstance(d.get(k), str) and d[k] else None  # noqa: E731
    return IpCheck(ip=ip, at=at, score=score.get("value") if isinstance(score.get("value"), int) else None,
                   grade=text(score, "grade"), usage=text(kind, "usage"), usage_label=text(kind, "usage_label"),
                   origin=text(kind, "origin"), origin_label=text(kind, "origin_label"),
                   country_code=text(loc, "country_code"), asn=asn.get("number") if isinstance(asn.get("number"), int)
                   else None, as_name=text(asn, "name"), as_type_label=text(asn, "type_label"), proxy=flag("proxy"),
                   vpn=flag("vpn"), tor=flag("tor"))


def lookup(ip: str, key: str, at: int, transport: httpx.BaseTransport | None = None) -> tuple[IpCheck, int | None]:
    """CleanIP's word on ip, and the new addresses its quota has left.
    Raises Failed."""
    ip = str(ipaddress.ip_address(ip))
    try:
        with httpx.Client(timeout=TIMEOUT, transport=transport) as client:
            r = client.get(f"{API}/{ip}", params={"lang": "en"}, headers={"X-API-Key": key})
    except httpx.HTTPError as e:
        raise Failed(f"api.cleanip.io did not answer: {type(e).__name__}") from None
    try:
        body = r.json()
    except ValueError:
        raise Failed(f"api.cleanip.io answered HTTP {r.status_code}, not JSON") from None
    if r.status_code != 200 or not isinstance(body, dict) or body.get("ok") is not True:
        code = body.get("code") if isinstance(body, dict) else None
        why = f"api.cleanip.io refused it: {code or f'HTTP {r.status_code}'}"
        raise Failed(why, quota=r.status_code == 429, key=r.status_code in (401, 403))
    left = r.headers.get("x-ip-quota-remaining")
    return parse(ip, body, at), int(left) if left and left.isdigit() else None


class Ips[C: BaseModel]:
    """Each exit as a source last said it, read by read (CleanIP's lookup by
    default; app.ipapi's for ipapi.is), named name in logs."""

    def __init__(self, read: Callable[[str, str, int], tuple[C, int | None]] = lookup,  # type: ignore[assignment]
                 clock: Callable[[], float] = time.time, name: str = "cleanip"):
        self.read, self.clock, self.name = read, clock, name
        self.checks: dict[str, C] = {}
        # When each new address was first read, for NEW a day.
        self.new: list[float] = []
        self.state, self.why, self.read_at, self.remaining = "unread", None, None, None
        # A failed round waits till paused; new addresses, while the quota is spent, till spent.
        self.paused = self.spent = float("-inf")
        self.refused: str | None = None
        self.task: asyncio.Task | None = None

    def view(self, key: str | None) -> IpsView:
        return IpsView(key=key is not None, state=self.state if key else "off", why=self.why if key else None,
                       read_at=self.read_at, remaining=self.remaining, checked=len(self.checks))

    def kick(self, ips: list[str], key: str | None) -> None:
        """A round in the background, unless one runs: the observe loop's
        round never waits on the source."""
        if key and (self.task is None or self.task.done()):
            self.task = asyncio.create_task(self.refresh(ips, key), name=self.name)

    async def refresh(self, ips: list[str], key: str) -> None:
        """Each exit due, read; a new one only within the quota; never raises."""
        now = self.clock()
        if key == self.refused or now < self.paused:
            return
        self.refused = None
        self.new = [t for t in self.new if now - t < DAY]
        for ip in dict.fromkeys(ips):
            known = self.checks.get(ip)
            if known and now - known.at < EVERY:
                continue
            if not known and (len(self.new) >= NEW or now < self.spent):
                continue
            try:
                check, left = await asyncio.to_thread(self.read, ip, key, int(now))
            except Exception as e:
                if not isinstance(e, Failed):
                    log.exception("%s: %s not read", self.name, ip)
                self.state, self.why = "failed", str(e) if isinstance(e, Failed) else f"not read: {type(e).__name__}"
                if isinstance(e, Failed) and e.key:
                    self.refused = key
                elif isinstance(e, Failed) and e.quota:
                    self.remaining, self.spent = 0, now + RETRY
                else:
                    self.paused = now + RETRY
                return
            if not known:
                self.new.append(now)
            self.checks[ip] = check
            self.remaining = left if left is not None else self.remaining
            if left == 0:
                self.spent = now + RETRY
            self.state, self.why, self.read_at = "ok", None, int(now)
