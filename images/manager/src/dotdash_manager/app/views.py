"""The read models: each machine with its settings and health, the topology
from relays to server groups, the authority's public halves, and the draft's
settings, groups and devices. From the aggregate's copies and what the observe
loop last read. Names, addresses, counts and words: never a key, an id, a
password, a credential or a path. The upstreams are no tier yet: a server's
facts carry only whether each of its lines answers, by its tag."""

import hashlib
import json
import re
import time
from collections.abc import Callable
from typing import Annotated, Any, Literal, TypedDict, Union
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, create_model

from ..adapters.history import HOUR, Bucket
from ..adapters.morzer import ExitScore, Upstream
from ..core import cdns as cdn_rules
from ..core import status
from ..core.cdns import doors, fronts
from ..core.health import BURN_AFTER, alive, burnt_for, readings
from ..core.latency import Breakdown, split
from ..core.roster import (
    COVER_APPS,
    IMAGES,
    App,
    Canary,
    Client,
    Machine,
    Network,
    Relay,
    Release,
    Server,
    Utility,
    line,
)
from ..core.status import epoch
from . import acme, rollout
from .aggregate import Aggregate
from .cleanip import IpCheck
from .ipapi import IpapiCheck
from .releases import Channel, ReleaseInfo, latest_patches

# What a ticket, a script or a rename sets, never the settings form: the
# installation, the credential, which only ever goes in, the folder on the
# target and a relay's link_name.
NOT_SETTINGS = {"name", "id", "key", "credentials", "folder", "link_name"}


def _settings(cls: type[Machine]) -> type[BaseModel]:
    """A machine kind's settings as the API takes and shows them: its roster
    model's fields but NOT_SETTINGS, with kind to tell them apart."""
    fields = {n: (f.annotation, f) for n, f in cls.model_fields.items() if n not in NOT_SETTINGS}
    return create_model(f"{cls.__name__}Settings", __config__=ConfigDict(extra="forbid"),
                        kind=(Literal[cls.kind], ...), **fields)


SETTINGS = {cls.kind: _settings(cls) for cls in (Server, Relay, Canary, Client, Utility, App)}
MachineSettings = Annotated[Union[tuple(SETTINGS.values())], Field(discriminator="kind")]  # noqa: UP007


def settings(m: Machine) -> BaseModel:
    return SETTINGS[m.kind].model_validate({"kind": m.kind, **m.model_dump(exclude=NOT_SETTINGS)})


class Seen(BaseModel):
    """A document as a machine's row reports it: its serial and when; a
    refusal's step, class (why) and names too, never a value."""
    serial: int
    at: int | None = None
    step: str | None = None
    why: str | None = None
    names: list[str] = []


# How often a machine fetches its document where its row doesn't say: morzer's default.
POLLS = 900


class Sync(BaseModel):
    """What a machine's row says of its sync: on or off, the last document it
    applied and the last it refused, its last fetch's result (ok, absent,
    unreachable, …) and when, and the names waiting for its staged release."""
    enabled: bool
    applied: Seen | None = None
    refused: Seen | None = None
    fetch: str | None = None
    fetch_at: int | None = None
    # How often it fetches, in seconds; None from a morzer whose row doesn't
    # say (morzer#470), which fetches every 15 minutes unless told otherwise.
    interval: int | None = None
    pending: list[str] = []
    release: "ReleaseSeen | None" = None


class ReleaseSeen(BaseModel):
    """What became of the release the applied document named, or of its
    hold, as the row reports it: installed, pending, held or refused, with
    why (morzer's class or cause: not-allowed, gate, not-offered, …)."""
    version: str | None = None
    hold: bool = False
    state: str | None = None
    why: str | None = None
    at: int | None = None


class Operation(BaseModel):
    """What it last did (apply, update, backup, …), how that went, and when."""
    kind: str | None = None
    outcome: str | None = None
    at: int | None = None


class Backup(BaseModel):
    """Its backups as its row counts them: its targets, the newest backup, and
    the time every target holds one at least as new as (pushed)."""
    targets: int | None = None
    last_at: int | None = None
    pushed_at: int | None = None
    problem: str | None = None


class Counted(BaseModel):
    """What the device-traffic (since at) or device-addresses (at at) profile
    counted, as how many devices: never a device's name or address."""
    devices: int
    at: int


class Reading(BaseModel):
    """A canary's last reading of one target, from its facts: the address it
    reached, each path through or not and how long the ones through took,
    each CDN, what stops REALITY there (ip, sni, tls, freeze, burst), UDP and
    IPv6 through each path, the paths frozen partway (with the bytes they
    got) and frozen on upload, and REALITY with its hello split and in a
    burst."""
    address: str | None = None
    paths: dict[str, bool] = {}
    # A round trip through each path on a connection kept open, and its
    # first fetch, on a new one with its handshakes. Before 0.29, latency_ms
    # was that first fetch, and first_ms is absent.
    latency_ms: dict[str, int] = {}
    first_ms: dict[str, int] = {}
    cdn: dict[str, bool] = {}
    # Why each CDN that failed did: unreachable (no fetch through), stalled
    # (a download stopped partway) or stalled_up (an upload did).
    cdn_why: dict[str, Literal["unreachable", "stalled", "stalled_up"]] = {}
    blocked_by: str | None = None
    udp: dict[str, bool] = {}
    ipv6: dict[str, bool] = {}
    stalled: dict[str, int] = {}
    stalled_up: list[str] = []
    reality_split: bool | None = None
    burst: bool | None = None


class UpdateTicket(BaseModel):
    """Its newest update ticket (app.tickets), while the manager keeps it:
    pending (its script not fetched yet), running, done, failed or expired,
    the release it installs, and its ref for GET /api/tickets/{ref}."""
    state: Literal["pending", "running", "done", "failed", "expired"]
    version: str
    ref: str


# A dotdash-utils cover app answers its host's site by its product's alias,
# http://<app>:<port> on the site's edge network (COVER_APPS).
# ponytail: by alias until the apps publish their own url in facts (dotdash-utils' next minor).


class SiteView(BaseModel):
    """What a server's or relay's site serves past its own files, as its facts
    say (0.31 and later): the bundled page, a dotdash-utils cover app, or an
    app of the operator's own."""
    cover: str
    serves: Literal["pages", "app", "own"]
    # The cover app, where it is one of dotdash-utils'.
    app: str | None = None


def site(f: dict) -> SiteView | None:
    cover = f.get("cover")
    if not isinstance(cover, str) or not cover:
        return None
    if cover == "pages":
        return SiteView(cover=cover, serves="pages")
    host = urlsplit(cover).hostname
    return (SiteView(cover=cover, serves="app", app=host) if host in COVER_APPS
            else SiteView(cover=cover, serves="own"))


class AcmeDnsView(BaseModel):
    """acme-dns's, from its facts: its zone, the nameserver its NS record
    names, the address it answers on, its API, whether it holds the
    manager's token; and as the manager last found it (app.acme): its API and
    zone, each "ok", "skipped" or why not, and when."""
    zone: str
    nameserver: str
    address: str
    api: str
    token: bool
    api_state: str | None = None
    zone_state: str | None = None
    probed_at: int | None = None


class MachineView(BaseModel):
    name: str
    kind: str
    # What the operator edits of it, in the draft (else live).
    settings: MachineSettings
    # Whether it has a credential document of its own for the target, which
    # its scripts carry in place of the manager's. Never shown.
    own_credentials: bool
    # The server groups it serves, or whose device it is.
    groups: list[str]
    # In the live copy, whose documents go out; else in the draft alone.
    live: bool
    # In the live copy alone: the draft removed it (Remove, or its cover app's
    # Uninstall), and Publish takes it off. Nothing that edits the draft finds it.
    removed: bool = False
    joined: bool
    # Its folder on the target, backups/<folder>/, where a rename left it
    # under the name it joined with.
    folder: str | None = None
    # A relay's name in its devices' links (r1 in r1 · reality): its
    # link_name, else its own as its facts say, else its roster name.
    link_name: str | None = None
    # What its own fleet row says: its release, the one its channel staged,
    # how old the row is and whether it went quiet.
    release: str | None = None
    staged: str | None = None
    # Whether that staged release is marked safe to roll back, and the data
    # generation it leaves (0: none declared), from its manifest as its
    # channel offered it (app.releases); None: not read.
    staged_rollback_safe: bool | None = None
    staged_produces: int | None = None
    # The newest data generation its release reads, its manifest's
    # database_schema_max (0: none declared, reads none): a newer release
    # leaving a later one needs you here (releases.needs). None: not read.
    schema_max: int | None = None
    # Its update ticket's state, made from Actions (UpdateTicket).
    update: UpdateTicket | None = None
    # The release its last document names that its row doesn't run yet (or
    # runs, mid-update: rollout.done), while that document is younger than
    # Settings.update_minutes past one fetch: the update the manager sent,
    # under way. Past that, what holds it shows: its document waiting, down.
    updating: str | None = None
    # Its morzer's release: 0.21 and later take one from the manager.
    morzer: str | None = None
    # Where a newer morzer wrote its row, which the manager's refuses whole:
    # the release of the manager's morzer.
    newer: str | None = None
    seen: str | None = None
    stale: bool = False
    # When it wrote that row, how many of its services run, how many of its
    # files drifted from what its release renders, its last operation and its
    # backups.
    seen_at: int | None = None
    services: int | None = None
    running: int | None = None
    drift: int | None = None
    operation: Operation | None = None
    backup: Backup | None = None
    health: str
    down: bool
    # The operation its row was written during or just after (update, config,
    # restart, …: status.busy), where that alone had it down: it reads as
    # that, not down, until the next row.
    busy: str | None = None
    # What it did with the newest document published for it (state ls), whose
    # serial that is, and what its row says of its sync.
    document: str
    document_state: Literal["ok", "pending", "bad"]
    serial: int | None = None
    sync: Sync | None = None
    # When the manager published its last document, and when that expires.
    published_at: int | None = None
    expires_at: int | None = None
    # When its last good facts were read, and why the last round didn't
    # replace them: the manager's read, then its own facts task.
    facts_at: int | None = None
    problems: list[str] = []
    cert_days: int | None = None
    # A server's or relay's paths as its canaries found them (ok, off,
    # failed 2x), a CDN in front as cdn:<name>, and whether it is burnt.
    paths: dict[str, str] = {}
    burnt: bool = False
    # GET /machines alone: a server's or relay's share of its canaries' path
    # readings that got through over the last day, a canary's of its own of
    # every target (through_name), and each hour's, oldest first (None: none
    # read that hour). None for a client, and with nothing read.
    through: float | None = None
    trend: list[float | None] = []
    # A canary's: what it watches, when its readings are from, whether its
    # own network reached the internet then and its time to its control URL,
    # and each target's reading, by its key (<machine>@<group>).
    watches: list[str] = []
    # A server's or relay's: the canaries watching it, whose readings its
    # history shows, one canary at a time.
    watched_by: list[str] = []
    reading_at: int | None = None
    internet: bool | None = None
    direct_ms: int | None = None
    readings: dict[str, Reading] = {}
    # A server's or relay's own, as Topology draws it, from its facts.
    server: "ServerNode | None" = None
    relay: "RelayNode | None" = None
    # A server's or relay's device counts, under the device-traffic and
    # device-addresses profiles.
    traffic: Counted | None = None
    addresses: Counted | None = None
    # The last round's warnings naming it: burnt, a path blocked, the hello
    # split, its certificate, devices at several addresses on it.
    warnings: list[str] = []
    # A server's or relay's: what its site serves.
    site: SiteView | None = None
    # A utility's or a cover app's: the bundle it runs, by its image's name
    # (acme-dns, vaultwarden).
    product: str | None = None
    # A cover app's: the server or relay whose site it is the face of.
    host: str | None = None
    # A utility's: acme-dns, as its facts say and the manager found it.
    acme_dns: AcmeDnsView | None = None


def seconds(duration: str | None) -> int | None:
    """A Go duration a row carries ("2m0s", "1h0m0s") in seconds."""
    m = re.fullmatch(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", duration or "")
    return (int(m[1] or 0) * 3600 + int(m[2] or 0) * 60 + int(m[3] or 0)) or None if m else None


def sync(block: dict | None) -> Sync | None:
    """A row's sync block as the adapter kept it; one kept before it read the
    fetch's time and the interval lacks them."""
    if not block:
        return None
    seen = lambda d: d and Seen(serial=d["serial"], at=epoch(d.get("at")), step=d.get("step"), why=d.get("class"),
                                names=d.get("names") or [])
    return Sync(enabled=block["enabled"], applied=seen(block["applied"]), refused=seen(block["refused"]),
                fetch=block.get("fetch"), fetch_at=epoch(block.get("fetch_at")),
                interval=seconds(block.get("interval")), pending=block.get("pending") or [],
                release=(r := block.get("release")) and ReleaseSeen(**{**r, "at": epoch(r.get("at"))}))


def _typed(v: Any, t: type) -> dict:
    """v's entries whose values are t's, where v is a dict: what a facts task
    adds beyond the keys morzer.check types arrives unchecked."""
    return {k: x for k, x in v.items() if type(x) is t} if isinstance(v, dict) else {}


def reading(f: dict) -> Reading:
    one = lambda k, t: f.get(k) if type(f.get(k)) is t else None
    up = f.get("stalled_up")
    return Reading(address=one("address", str), paths=_typed(f.get("paths"), bool),
                   latency_ms=_typed(f.get("latency_ms"), int), first_ms=_typed(f.get("first_ms"), int),
                   cdn=_typed(f.get("cdn"), bool),
                   cdn_why={k: w for k, w in _typed(f.get("cdn_why"), str).items()
                            if w in ("unreachable", "stalled", "stalled_up")},
                   blocked_by=one("blocked_by", str),
                   udp=_typed(f.get("udp"), bool), ipv6=_typed(f.get("ipv6"), bool),
                   stalled=_typed(f.get("stalled"), int),
                   stalled_up=[x for x in up if type(x) is str] if isinstance(up, list) else [],
                   reality_split=one("reality_split", bool), burst=one("burst", bool))


def counted(block: Any, at: str) -> Counted | None:
    """How many devices a traffic or addresses block counts above zero, the
    relays' and canaries' own ids left out, as core.traffic leaves them."""
    if not isinstance(block, dict) or type(block.get(at)) is not int:
        return None
    devices = _typed(block.get("devices"), int)
    return Counted(devices=sum(1 for d, n in devices.items() if n > 0 and not d.startswith(("relay-", "canary-"))),
                   at=block[at])


def said_of(net: Aggregate, key: str) -> list[str]:
    """What the last round's verdicts say about a device, as "<key>: ..." lines."""
    return [v[len(key) + 2:] for v in net.observed.verdicts if v.startswith(f"{key}: ")]


def hush(words: list[str]) -> str:
    """A device's warnings' fingerprint, their byte counts left out, so one
    day's traffic line still matches as that day's count grows."""
    plain = sorted(re.sub(r"\d+(\.\d+)? GB", "GB", w) for w in words)
    return hashlib.sha256(json.dumps(plain).encode()).hexdigest()[:16]


def device_warnings(net: Aggregate, key: str) -> list[str]:
    """A device's warnings, none while set aside (api.network dismiss_device)
    and they say the same: a new day's traffic or a new address shows."""
    said = said_of(net, key)
    d = net.dismissed.get(f"device:{key}")
    return [] if d and d.fingerprint == hush(said) else said


def warnings(verdicts: list[str], m: Machine) -> list[str]:
    """The verdicts naming m as they name a server or relay: "relay r1",
    "server a1:", "on relays r1, r2"."""
    said = re.compile(rf"\b{m.kind}s? (?:[\w-]+, )*{re.escape(m.name)}(?![\w-])")
    return [v for v in verdicts if said.search(v)]


def groups_of(net: Network, m: Machine) -> list[str]:
    if isinstance(m, Relay):
        return net.groups_of(m)
    if isinstance(m, Client):
        return [net.group_of(m.device)]
    if isinstance(m, Canary):
        return list(dict.fromkeys(g for _, g in net.targets_of(m)))
    if isinstance(m, (Utility, App)):
        return []
    return [net.group_of(m)]


# Whose readings a machine's through counts: a target's by its canaries, a
# canary's its own; a client's, none.
ROLE = {"server": "target", "relay": "target", "canary": "canary"}
# Each one's share through and hourly shares (through), by (ROLE, name).
Shares = dict[tuple[str, str], tuple[float | None, list[float | None]]]


def machines(net: Aggregate, known: dict[tuple[str, str], ReleaseInfo] | None = None,
             updates: dict[str, tuple[str, str, str]] | None = None,
             shares: Shares | None = None, checks: dict[str, IpCheck] | None = None,
             ipapi: dict[str, IpapiCheck] | None = None) -> list[MachineView]:
    """Every machine in either copy, the draft's where both have it; with
    the releases read by kind and version (Releases.known), each machine's
    update ticket (Tickets.updates) and its share through (through)."""
    known, updates, shares = known or {}, updates or {}, shares or {}
    o, live = net.observed, {m.name for m in net.live.roster.machines}
    no = kept_exits({n: k.facts for n, k in o.facts.items()})
    ceiling, now = net.settings.update_minutes * 60, int(time.time())
    out = []
    for m in net.machines():
        roster = net.draft.roster if net.draft.roster.find(m.name) is m else net.live.roster
        row, kept = o.rows.get(m.name), o.facts.get(m.name)
        f = kept.facts if kept else {}
        newer = o.newer.get(m.name)
        doc, state = status.document(o.serials.get(m.name, 0), row and row["sync"], newer)
        said, down, busy = status.health(row, newer, net.settings.update_minutes * 60) if m.joined else (
            "not joined", False, None)
        h = o.health.get(m.name, {})
        last = o.published.get(m.name)
        last = last if last and last.id == m.id else None
        burnt = h.get("fails", 0) >= BURN_AFTER
        share, trend = shares.get((ROLE.get(m.kind, ""), m.name), (None, []))
        want = (last.document.get("release") or {}).get("version") if last else None
        polls = ((s := sync(row.get("sync")) if row else None) and s.interval) or POLLS
        # Over once its row runs it with every service up: the settle a wave waits out isn't an update.
        updating = want if (want and row and m.joined and not rollout.done(row, want, ceiling, settled=0)
                            and now - last.at <= ceiling + polls) else None
        row = row or {}
        op, backup = row.get("operation"), row.get("backup")
        out.append(MachineView(
            name=m.name, kind=m.kind, settings=settings(m),
            own_credentials=(getattr(roster.find(m.host), "credentials", None) if isinstance(m, App) else m.credentials)
            is not None,
            groups=groups_of(roster, m), live=m.name in live, removed=net.draft.roster.find(m.name) is None,
            joined=m.joined, folder=m.folder,
            link_name=(m.link_name or f.get("name") or m.name) if isinstance(m, Relay) else None,
            release=row.get("version"), staged=row.get("staged"), morzer=row.get("morzer"), newer=newer,
            seen=row.get("age"),
            staged_rollback_safe=(r := known.get((line(m), row.get("staged")))) and r.rollback_safe,
            staged_produces=r and r.database_schema_produces,
            schema_max=(runs := known.get((line(m), row.get("version")))) and runs.database_schema_max,
            update=(u := updates.get(m.name)) and UpdateTicket(state=u[0], version=u[1], ref=u[2]), updating=updating,
            stale=bool(row.get("stale")), seen_at=epoch(row.get("published_at")), services=row.get("services"),
            running=row.get("running"), drift=row.get("drift"),
            operation=op and Operation(kind=op["kind"], outcome=op["outcome"], at=epoch(op["at"])),
            backup=backup and Backup(targets=backup["targets"], last_at=epoch(backup["last_at"]),
                                     pushed_at=epoch(backup["pushed_at"]), problem=backup["problem"]),
            health=said, down=down, busy=busy, document=doc, document_state=state,
            serial=o.serials.get(m.name) or None, sync=sync(row.get("sync")),
            published_at=last and last.at, expires_at=last and last.expires_at,
            facts_at=kept.at if kept else None,
            problems=[p for p in (o.problems.get(m.name), row.get("facts_problem")) if p],
            cert_days=(p := o.probes.get(m.name)) and p.cert_days if isinstance(m, Utility) else f.get("cert_days"),
            paths={p: status.path(n) for p, n in sorted(h.get("paths", {}).items())},
            burnt=burnt,
            through=share, trend=trend,
            watches=m.watches if isinstance(m, Canary) else [],
            watched_by=[c.name for c in roster.canary if m.name in c.watches],
            reading_at=f.get("checked_at"), internet=f.get("internet"),
            direct_ms=f.get("direct_ms") if type(f.get("direct_ms")) is int else None,
            readings={key: reading(r) for _, key, r in readings(roster, {m.name: f})} if isinstance(m, Canary) else {},
            server=server(roster, m, kept and f, burnt, checks, ipapi, no) if isinstance(m, Server) else None,
            relay=relay(roster, m, kept and f, h, o.stands, o.hidden) if isinstance(m, Relay) else None,
            traffic=counted(f.get("traffic"), "started"), addresses=counted(f.get("addresses"), "at"),
            warnings=warnings(o.verdicts, m),
            site=site(f) if isinstance(m, (Server, Relay)) and kept else None,
            product=IMAGES[line(m)].rsplit("/", 1)[-1] if isinstance(m, (Utility, App)) else None,
            host=m.host if isinstance(m, App) else None,
            acme_dns=acme_dns(f, o.probes.get(m.name)) if isinstance(m, Utility) and kept else None))
    return out


def acme_dns(f: dict, p) -> AcmeDnsView:
    return AcmeDnsView(zone=f["zone"], nameserver=f["nameserver"], address=f["address"], api=acme.api_url(f),
                       token=f["token"], api_state=p and p.api, zone_state=p and p.dns, probed_at=p and p.at)


def through_name(former: dict[str, str] | None = None) -> Callable[[str], str | None]:
    """A history key's series for machines' through: a canary's reading of
    a path, as <target>/<canary> by the names they have now (former,
    Observed.former), so one read gives each target's and each canary's."""
    now = (former or {}).get

    def name(key: str) -> str | None:
        kind, *parts = key.split("/")
        if kind != "canary" or len(parts) != 4 or parts[2] != "path":
            return None
        m = parts[0].partition("@")[0]
        return f"{now(m, m)}/{now(parts[1], parts[1])}"
    return name


def through(got: dict[str, list[Bucket]], start: int, end: int) -> Shares:
    """through_name's series by the hour over [start, end) as each target's
    share through, over its canaries, and each canary's, over its targets:
    with each hour's share, oldest first, None for an hour with nothing
    read, summed as the CDNs' (cdns)."""
    first, hours = start // HOUR, -(-end // HOUR) - start // HOUR
    sums: dict[tuple[str, str], list[list[float]]] = {}
    for pair, bs in got.items():
        target, canary = pair.split("/")
        for who in (("target", target), ("canary", canary)):
            mine = sums.setdefault(who, [[0, 0] for _ in range(hours)])
            for b in bs:
                if 0 <= (i := b.at // HOUR - first) < hours:
                    mine[i][0] += b.mean * b.n
                    mine[i][1] += b.n
    share = lambda ok, n: round(ok / n, 4) if n else None  # noqa: E731
    return {who: (share(sum(ok for ok, _ in hs), sum(n for _, n in hs)), [share(ok, n) for ok, n in hs])
            for who, hs in sums.items()}


class GroupLink(BaseModel):
    """A relay's link to a server group, as its gateway last found it: live
    while one of the group's servers serves it its device list, down while
    none answers, refused while they answer that they have no list for it,
    starting before its first round; absent while the group isn't in its
    facts yet. Per group alone: one down says nothing of the relay's others."""
    group: str
    state: str
    servers: dict[str, bool] = {}
    # Each leg's last answer through the tunnel, in milliseconds: to each of
    # the group's servers, or the next relay on the way with via.
    ms: dict[str, int] = {}
    devices: int | None = None
    list_age: int | None = None


class CdnRef(BaseModel):
    """A CDN as a relay's or server's node lists it: its id, name, kind
    (site: HTTPS to the machine's site; door: plain HTTP to a relay's door)
    and hosts, and whether it is paused. A host the relay reports that no CDN
    holds is one of no id or name, as the relay reports it."""
    id: str | None = None
    name: str | None = None
    kind: Literal["site", "door"]
    hosts: list[str]
    paused: bool = False


def cdn_refs(net: Network, m: Machine, f: dict | None) -> list[CdnRef]:
    """m's CDNs in net, then for a relay each host its facts report that no
    CDN holds, by the kind its facts give it (a door's without its path)."""
    out = [CdnRef(id=i, name=c.name, kind=c.kind, hosts=[h.host for h in c.hosts], paused=c.paused)
           for i, c in net.cdns.items() if c.of == m.name]
    holds = cdn_rules.held(net)
    if isinstance(m, Relay) and f:
        own = f.get("reported", f)
        out += [CdnRef(kind=kind, hosts=[h]) for kind, h in [*(("site", h) for h in own.get("cdn_hosts", [])),
                                                            *(("door", o.split("/")[0]) for o in doors(own))]
                if h.lower() not in holds]
    return out


class RelayNode(BaseModel):
    name: str
    facts: bool
    entry_host: str | None = None
    # Its own domain. None for a relay before 0.29 on a borrowed site (its
    # facts carry no own_site), whose site is a neighbour's.
    site: str | None = None
    # How devices reach it: reality, xhttp, mkcp <port>, hy2 <port>; and
    # through its CDNs (cdns), as the manager tells its servers of them.
    entries: list[str] = []
    cdns: list[CdnRef] = []
    cdn_only: bool = False
    # The relays it goes through instead of the servers, and how.
    via: list[str]
    via_link: str
    spare: bool
    standing_in_for: str | None = None
    # The pools it stands in there for, where that relay is burnt for some
    # pools alone; empty, in every pool.
    standing_in_pools: list[str] = []
    standby: bool | list[str]
    burnt: bool
    # The pools whose canaries find it burnt, while it isn't for every canary.
    burnt_for: list[str] = []
    off: list[str] = []
    links: list[GroupLink]


class ServerNode(BaseModel):
    name: str
    group: str
    facts: bool
    domain: str | None = None
    port: int | None = None
    # reality, xhttp, xhttp-reality <port>, mkcp <port>, hy2 <port>; and
    # through its CDNs (cdns).
    serves: list[str] = []
    cdns: list[CdnRef] = []
    burnt: bool
    # Its upstream's exit as its subscriptions' title shows it, the country's
    # flag and IPv4, from its facts: None until the server has found it, or
    # with subscriptions off.
    exit: str | None = None
    # That exit's IPv4 alone: servers that share it meet at one exit node.
    exit_ip: str | None = None
    # What exit_score_url said of that exit, as its facts carry it: None until
    # the server has asked, or with exit_score_url none.
    exit_score: ExitScore | None = None
    # What CleanIP said of that exit, with the operator's key (app.cleanip):
    # None until the manager has read it.
    exit_check: IpCheck | None = None
    # What ipapi.is said of it, with the operator's key (app.ipapi).
    exit_ipapi: IpapiCheck | None = None
    # Why that exit is never looked up (kept_exits), or None while it may be.
    exit_kept: Literal["direct", "unsaid"] | None = None
    # Each of its upstreams lines by its tag (upstream-0, upstream-b1), as its
    # gate last probed it: empty until its facts carry them.
    upstreams: dict[str, Upstream] = {}
    # How its lines share the traffic: failover, fastest or balance, as its
    # facts say; which line the exit was found through follows from it.
    upstream_mode: str | None = None


class Topology(BaseModel):
    groups: list[str]
    servers: list[ServerNode]
    relays: list[RelayNode]
    # Each canary by name, and the servers and relays it watches.
    canaries: dict[str, list[str]]
    # Each client machine by name, and the device whose subscription it follows.
    clients: dict[str, str]
    pools: dict[str, list[str]]
    # Each group's devices, as the roster has them: a relay's list for a group
    # (GroupLink.devices) counts its canaries and the relays through it too.
    devices: dict[str, int] = {}
    # Drawn from the draft, as nothing is published yet: the machines taken
    # over or added, before the first Publish.
    draft: bool = False


def links(net: Network, r: Relay, f: dict) -> list[GroupLink]:
    found = f.get("groups") or {}
    return [GroupLink(group=g, **{k: v for k, v in found[g].items() if k != "ms"}, ms=_typed(found[g].get("ms"), int))
            if g in found else GroupLink(group=g, state="absent") for g in net.groups_of(r)]


def server(net: Network, s: Server, f: dict | None, burnt: bool, checks: dict[str, IpCheck] | None = None,
           ipapi: dict[str, IpapiCheck] | None = None, kept: dict[str, str] | None = None) -> ServerNode:
    if not f:
        return ServerNode(name=s.name, group=net.group_of(s), facts=False, burnt=burnt, cdns=cdn_refs(net, s, f))
    serves = ["reality", "xhttp"] + ([f"xhttp-reality {f['xhttp_reality_port']}"] if "xhttp_reality_port" in f else [])
    serves += [f"mkcp {f['kcp']['port']}"] if "kcp" in f else []
    serves += [f"hy2 {f['hysteria2_port']}"] if "hysteria2_port" in f else []
    return ServerNode(name=s.name, group=net.group_of(s), facts=True, domain=f["domain"], port=f["https_port"],
                      cdns=cdn_refs(net, s, f),
                      serves=serves, burnt=burnt, exit=exit_of(f), exit_score=(f.get("exit") or {}).get("score"),
                      exit_check=(checks or {}).get(ip := str((f.get("exit") or {}).get("ipv4"))),
                      exit_ipapi=(ipapi or {}).get(ip), exit_ip=(f.get("exit") or {}).get("ipv4"),
                      exit_kept=(kept or {}).get(ip),
                      upstreams=f.get("upstreams") or {}, upstream_mode=f.get("upstream_mode"))


def exits_by(net: Aggregate) -> dict[str, str]:
    """Each live server's exit IPv4 by its name, as its facts say it."""
    return {s.name: ip for s in net.live.roster.server
            if (k := net.observed.facts.get(s.name)) and (ip := (k.facts.get("exit") or {}).get("ipv4"))}


def kept_exits(facts: dict[str, dict]) -> dict[str, str]:
    """Each exit in the machines' facts never looked up, and why: direct,
    some server's facts mark it a direct line's, maybe that server's own
    address; unsaid, some server's don't say (a release before exit.direct).
    Whatever another server says of the same address, and whether either is
    published yet: a server's own address never leaves for a lookup."""
    out: dict[str, str] = {}
    for f in facts.values():
        e = f.get("exit") or {}
        if (ip := e.get("ipv4")) and e.get("direct") is not False and out.get(ip) != "direct":
            out[ip] = "direct" if e.get("direct") else "unsaid"
    return out


def exits(net: Aggregate) -> list[str]:
    """The live servers' exits as their facts say them, but those kept: what
    app.cleanip and app.ipapi look up, and nothing else."""
    no = kept_exits({n: k.facts for n, k in net.observed.facts.items()})
    return [ip for ip in exits_by(net).values() if ip not in no]


def exit_of(f: dict) -> str | None:
    """A server's exit as its subscriptions' title shows it: the flag, if any, and the IPv4."""
    e = f.get("exit") or {}
    return " ".join(x for x in (e.get("flag"), e.get("ipv4")) if x) or None


def relay(net: Network, r: Relay, f: dict | None, h: dict, stands: dict[str, str],
          hidden: dict[str, list[str]]) -> RelayNode:
    burnt = h.get("fails", 0) >= BURN_AFTER
    node = RelayNode(name=r.name, facts=bool(f), via=r.via, via_link=r.via_link, spare=r.spare,
                     standing_in_for=stands.get(r.name), standing_in_pools=hidden.get(stands.get(r.name, ""), []),
                     standby=r.standby, burnt=burnt,
                     burnt_for=[p for p in h.get("pools", {}) if burnt_for(h, p)],
                     off=[] if burnt else sorted(p for p, n in h.get("paths", {}).items() if n >= BURN_AFTER),
                     links=links(net, r, f or {}), cdns=cdn_refs(net, r, f))
    if not f:
        return node
    f = cdn_rules.advertised(net, {r.name: f})[r.name]
    entries = [] if f.get("cdn_only") else ["reality"]
    entries += ["xhttp"] if "own_site" in f else []
    entries += [f"mkcp {f['kcp']['port']}"] if "kcp" in f else []
    entries += [f"hy2 {f['hysteria2']['port']}"] if "hysteria2" in f else []
    return node.model_copy(update={"entry_host": f["entry_host"], "site": f["site"] if "own_site" in f else None,
                                   "entries": entries,
                                   "cdn_only": bool(f.get("cdn_only"))})


# MachineView names the topology's nodes, defined after it.
MachineView.model_rebuild()


def topology(net: Aggregate, checks: dict[str, IpCheck] | None = None,
             ipapi: dict[str, IpapiCheck] | None = None) -> Topology:
    """The live network, as the last round's facts and verdicts have it; the
    draft's until the first Publish, so machines taken over show at once."""
    live, o = net.live.roster, net.observed
    draft = not live.machines and bool(net.draft.roster.machines)
    live = net.draft.roster if draft else live
    facts = {n: k.facts for n, k in o.facts.items()}
    burnt = lambda name: o.health.get(name, {}).get("fails", 0) >= BURN_AFTER
    no = kept_exits(facts)
    return Topology(
        groups=[g.name for g in live.group],
        servers=[server(live, s, facts.get(s.name), burnt(s.name), checks, ipapi, no) for s in live.server],
        relays=[relay(live, r, facts.get(r.name), o.health.get(r.name, {}), o.stands, o.hidden) for r in live.relay],
        canaries={c.name: c.watches for c in live.canary},
        clients={c.name: c.device for c in live.client},
        pools=live.pools, devices={g.name: len(g.devices) for g in live.group}, draft=draft)


class AuthorityView(BaseModel):
    # The target documents go to and facts come back from.
    target: str | None
    # Whether the manager's credential document for it is set. Never shown.
    credentials: bool
    # The signing key's public half, which every machine pins
    # (sync.authority), and the identity's recipient, which every machine
    # encrypts its facts to (sync.recipient), for reference: the scripts carry them.
    public_key: str | None
    recipient: str | None


def authority(net: Aggregate) -> AuthorityView:
    a = net.authority
    if a is None:
        return AuthorityView(target=None, credentials=False, public_key=None, recipient=None)
    return AuthorityView(target=a.target, credentials=a.credentials is not None, public_key=a.public,
                         recipient=a.recipient)


class Shared(BaseModel):
    """The settings every document shares, in the draft until Publish."""
    subscription: bool
    ipv6: Literal["allow", "block"]
    # None leaves each server's own: one released before it refuses it.
    direct: bool | None
    # Hours between devices' fetches of their subscription; None as direct.
    subscription_refresh: Annotated[int, Field(ge=1, le=24)] | None
    cdn_extra: dict[str, dict[str, Any]] | None
    # Every machine's release held where it is.
    hold_updates: bool = False
    # Each kind's release, hold or a version, for its machines without one of
    # their own; None: their update timers decide.
    server_release: Release | None = None
    relay_release: Release | None = None
    canary_release: Release | None = None
    utility_release: Release | None = None
    app_release: Release | None = None
    # The kinds whose release the manager names itself (app.through).
    through: list[Literal["server", "relay", "canary", "utility", "app"]] = []
    # The kinds whose release Update now named once, back to None once each
    # of their machines runs it (app.through.settle).
    once: list[Literal["server", "relay", "canary", "utility", "app"]] = []


class NetworkEdit(Shared):
    # The manager's own, which change at once.
    auto_apply: bool
    valid_days: int = Field(ge=1, le=365)
    # Seconds between the observe loop's reads of every machine.
    observe_every: int = Field(60, ge=30, le=3600)
    # Minutes a machine's update, sync or restart may run with its row
    # reading updating rather than down (status.busy).
    update_minutes: int = Field(30, ge=10, le=60)
    # Above it, in milliseconds, the UI calls a path slow: the UI's alone,
    # never published. Unset keeps it.
    slow_ms: Annotated[int, Field(ge=50, le=5000)] | None = None
    # Under it, in percent through, the UI calls a CDN failing: the UI's
    # alone. Unset keeps it.
    cdn_through: Annotated[int, Field(ge=1, le=100)] | None = None


class NetworkView(NetworkEdit):
    slow_ms: int = 300
    cdn_through: int = 80
    # Each canary's own slow lines, by target, in place of slow_ms: set
    # through the canary's settings (PATCH /machines/{name}).
    slow_lines: dict[str, dict[str, int]] = {}
    # By kind, its channel and the newest release there (app.releases).
    channels: dict[str, Channel] = {}
    # By kind, the releases its machines run or their channels staged, as
    # their rows say, and the channel's newest, newest first: what each
    # kind's release may name.
    offered: dict[str, list[str]] = {}
    # By kind through the manager, the release it drafted ahead of live's,
    # which Not now sets aside, and the release set aside (app.through).
    drafted: dict[str, str] = {}
    set_aside: dict[str, str] = {}
    # The target documents go to, set up with the authority.
    target: str | None
    # The recovery kit's age recipient: Publish waits for one.
    recovery: str | None
    # The draft's revision, which Publish names.
    revision: int


def network(net: Aggregate, channels: dict[str, Channel] | None = None) -> NetworkView:
    from .through import aside, drafted
    r, s, channels = net.draft.roster, net.settings, channels or {}
    rows = net.observed.rows
    offered = {k: _offered([(rows.get(m.name) or {}) for m in getattr(r, k)], channels.get(k))
               for k in ("server", "relay", "canary", "utility")}
    # dotdash-utils releases every cover app at once, under one version.
    offered["app"] = latest_patches([v for a in COVER_APPS for v in _offered([], channels.get(a))] +
                                    [v for m in r.app for v in _offered([rows.get(m.name) or {}], None)], minors=None)
    return NetworkView(subscription=r.subscription, ipv6=r.ipv6, direct=r.direct,
                       subscription_refresh=r.subscription_refresh, cdn_extra=r.cdn_extra, hold_updates=r.hold_updates,
                       server_release=r.server_release, relay_release=r.relay_release,
                       canary_release=r.canary_release, utility_release=r.utility_release, app_release=r.app_release,
                       through=r.through, once=r.once, offered=offered, drafted=drafted(net), set_aside=aside(net),
                       auto_apply=s.auto_apply, valid_days=s.valid_days,
                       observe_every=s.observe_every, update_minutes=s.update_minutes, slow_ms=s.slow_ms, cdn_through=s.cdn_through,
                       slow_lines=s.slow_lines, channels=channels,
                       target=net.authority and net.authority.target, recovery=s.recovery, revision=net.revision)


def _offered(rows: list[dict], c: Channel | None) -> list[str]:
    """What a kind's release may name, newest first: each minor's newest
    patch, of what its machines run or their channels staged, the channel's
    newest and the last minors' releases (Channel.releases)."""
    held = {v for row in rows for v in (row.get("version"), row.get("staged")) if v}
    return latest_patches(held | {*(c.releases if c else [])} | ({c.newest.version} if c and c.newest else set()),
                          minors=None)


def _version(v: str) -> tuple:
    """A release's order: by its numbers, a prerelease before its release."""
    m = re.match(r"(\d+)\.(\d+)\.(\d+)(-.*)?$", v)
    return (int(m[1]), int(m[2]), int(m[3]), m[4] is None, m[4] or "") if m else (-1, -1, -1, False, v)


class GroupView(BaseModel):
    name: str
    devices: list[str]
    servers: list[str]
    # The relays that carry its devices.
    relays: list[str]
    live: bool
    # Its servers' direct, in place of the network's; None: the network's.
    direct: bool | None = None
    # Whether that differs from live's, in a group live has: Publish changes it.
    direct_changed: bool = False


def groups(net: Aggregate) -> list[GroupView]:
    r, live = net.draft.roster, {g.name: g.direct for g in net.live.roster.group}
    return [GroupView(name=g.name, devices=g.devices, servers=[s.name for s in r.servers_of(g.name)],
                      relays=[x.name for x in r.relay if g.name in r.groups_of(x)], live=g.name in live,
                      direct=g.direct, direct_changed=g.name in live and live[g.name] != g.direct)
            for g in r.group]


class DeviceView(BaseModel):
    # <name>@<group>, by which the API takes it: two groups may each have a
    # device of one name.
    id: str
    name: str
    group: str
    desktop: bool
    pools: list[str]
    # live: as published; added, changed (its desktop), renewed (a new id),
    # renamed (in its group, keeping its id, so its links), moved (to another
    # group, keeping its id, but that group's links and subscription URL
    # replace its own) or revoked: in the draft, waiting for Publish. One
    # renamed and moved both is moved, with was.
    state: Literal["live", "added", "changed", "renewed", "renamed", "moved", "revoked"]
    # A renamed one's live name; a moved one's, where it had another.
    was: str | None = None
    # A moved one's live group, which it leaves at Publish.
    from_: str | None = Field(None, serialization_alias="from")
    # The last round's warnings naming it, without its name: unusual
    # traffic, several addresses.
    warnings: list[str]


def carried(net: Aggregate) -> dict[str, str]:
    """Each device in the draft and not live that holds a live device's id,
    with that one's key: renamed (draft.rename_device), moved to another
    group (draft.edit_devices), or both. A copy's ids are unique, so it is
    one at most."""
    live = net.live
    by_id = {live.ids[d]: d for d in live.roster.devices}
    return {d: was for d in net.draft.roster.devices
            if d not in live.roster.devices and (was := by_id.get(net.draft.ids[d]))}


def devices(net: Aggregate) -> list[DeviceView]:
    """Every device in the draft, then those it revokes."""
    draft, live, held = net.draft, net.live, carried(net)

    def view(r: Network, key: str, ids: dict, state: str | None = None) -> DeviceView:
        name, _, group = key.rpartition("@")
        was, _, left = held.get(key, "").rpartition("@")
        if state is None:
            state = ("moved" if left and left != group else "renamed" if was
                     else "added" if key not in live.roster.devices else "renewed" if ids[key] != live.ids.get(key)
                     else "changed" if (key in live.roster.desktops) != (key in r.desktops) else "live")
        return DeviceView(id=key, name=name, group=group, desktop=key in r.desktops,
                          pools=[p for p, ms in r.pools.items() if key in ms], state=state,
                          was=was if was and was != name else None, from_=left if left and left != group else None,
                          warnings=device_warnings(net, key))

    gone = set(held.values())
    return ([view(draft.roster, d, draft.ids) for d in draft.roster.devices]
            + [view(live.roster, d, live.ids, "revoked") for d in live.roster.devices
               if d not in draft.roster.devices and d not in gone])


class PoolHost(BaseModel):
    """What a pool takes as a member, beside devices: a relay's host (its
    relay/1 line's), a CDN by its id (host), whose hosts the servers' pools
    get, or a host a relay reports that no CDN holds."""
    host: str
    kind: Literal["relay", "cdn"]
    # The relay or server it leads to, and the groups whose devices get it.
    of: str
    groups: list[str]
    # The pools whose devices don't get it now: its relay burnt for them (health.pooled).
    held: list[str] = []
    # A CDN's name, and the hosts the member stands for: a CDN's, else itself.
    name: str | None = None
    hosts: list[str] = []


def pool_hosts(net: Aggregate) -> list[PoolHost]:
    """The draft's relays by their facts, as only facts name a relay's hosts,
    its CDNs, and the hosts its relays report that no CDN holds; each once."""
    r, facts = net.draft.roster, {n: k.facts for n, k in net.observed.facts.items()}
    out: dict[str, PoolHost] = {}
    for x in r.relay:
        f = facts.get(x.name) or {}
        if "entry_host" in f:
            out.setdefault(f["entry_host"], PoolHost(host=f["entry_host"], kind="relay", of=x.name,
                                                     groups=r.groups_of(x), hosts=[f["entry_host"]],
                                                     held=net.observed.hidden.get(x.name, [])))
    for x in [*r.relay, *r.server]:
        groups, held = (r.groups_of(x), net.observed.hidden.get(x.name, [])) if isinstance(x, Relay) else (
            [r.group_of(x)], [])
        for c in cdn_refs(r, x, facts.get(x.name)):
            key = c.id or c.hosts[0]
            out.setdefault(key, PoolHost(host=key, kind="cdn", of=x.name, groups=groups, held=held, name=c.name,
                                         hosts=c.hosts))
    return list(out.values())


class HistoryPoint(BaseModel):
    """One step of a series, from at: how many points, their mean (the share
    up, of a 1-or-0 series), median, p90 and max. The median and p90 are
    within 5% of the points', over any step."""
    at: int
    n: int
    mean: float
    p50: float
    p90: float
    max: float


class HistoryRename(BaseModel):
    """A machine's rename, as Observed.former keeps it: when (None for one
    before 0.27, which kept no time), the name it left, and the one it took."""
    at: int | None = None
    was: str
    name: str


def renames(former: dict[str, str], at: dict[str, int]) -> dict[str, list[HistoryRename]]:
    """Each machine's renames, by the name it has now, oldest first, those
    of no known time before the rest: former and at as Observed.former and
    former_at keep them, former in the order they were made, which breaks a
    tie within a second. The name each took is the next one it left, else
    its name now."""
    by: dict[str, list[str]] = {}
    for old, now in former.items():
        by.setdefault(now, []).append(old)
    out = {}
    for now, olds in by.items():
        olds.sort(key=lambda n: (n in at, at.get(n, 0)))
        out[now] = [HistoryRename(at=at.get(n), was=n, name=olds[i + 1] if i + 1 < len(olds) else now)
                    for i, n in enumerate(olds)]
    return out


class HistoryView(BaseModel):
    start: int
    end: int
    step: int
    # The machine's renames, oldest first, which its series go on across.
    renames: list[HistoryRename] = []
    # By name: path/<path>, 1 through and 0 not, as its canaries' readings
    # found it, and path/<path>/ms, their latency; cdn/<name>, 1 or 0;
    # upstream/<tag>, 1 up and 0 down, and upstream/<tag>/ms; a relay's
    # leg/<group>/<host>, 1 live and 0 not, and leg/<group>/<host>/ms; fresh,
    # 1 while its own fleet row is fresh; a relay's devices/<group>, the
    # devices on its list for it; connected, a server's or relay's devices
    # at an address; traffic, the bytes they moved, a step's total its mean
    # times n (observe.points); first/<path>, a canary's first fetch on a
    # new connection, and hop, its connect to the machine (0.29 and later);
    # a server's, relay's or canary's cpu, its host's CPU busy in %, cpu/si
    # and cpu/steal, its softirq and steal, and mem, its memory in use, each
    # once per facts window. On a canary's page, its own readings by target:
    # path/<target>@<group>/<path>, its /ms, first/<target>@<group>/<path>,
    # hop/<target>@<group> and cdn/<target>@<group>/<name>. Steps with no
    # points are left out.
    series: dict[str, list[HistoryPoint]]


def history_name(machine: str, group: str | None = None, canary: str | None = None,
                 former: dict[str, str] | None = None) -> Callable[[str], str | None]:
    """A history key's series name on machine's page (HistoryView), from the
    keys observe.points makes; None for another machine's, or another
    group's where group is given, or another canary's reading where canary
    is: one far from it and one near read different latencies, which one
    series would mix. A canary's page takes its own readings, by target.
    A name in former (Observed.former) reads as the one the machine has now,
    so its history goes on across renames, as target and as canary."""
    now = (former or {}).get

    def name(key: str) -> str | None:
        kind, _, rest = key.partition("/")
        if kind == "canary":
            target, _, rest = rest.partition("/")
            m, _, g = target.partition("@")
            m = now(m, m)
            target = f"{m}@{g}"
            by, _, rest = rest.partition("/")
            by = now(by, by)
            what, _, x = rest.partition("/")
            if group not in (None, g):
                return None
            if by == machine:
                # A canary's own readings, each by the target it read.
                return {"path": f"path/{target}/{x}", "ms": f"path/{target}/{x}/ms",
                        "first": f"first/{target}/{x}", "hop": f"hop/{target}", "cdn": f"cdn/{target}/{x}"}.get(what)
            if m != machine or canary not in (None, by):
                return None
            return {"path": f"path/{x}", "ms": f"path/{x}/ms", "first": f"first/{x}", "hop": "hop",
                    "cdn": f"cdn/{x}"}.get(what)
        m, _, rest = rest.partition("/")
        if now(m, m) != machine:
            return None
        if kind in ("relay", "devices"):
            return f"{'leg' if kind == 'relay' else kind}/{rest}" if group in (None, rest.partition("/")[0]) else None
        return {"upstream": f"upstream/{rest}", "row": rest, "connected": "connected", "traffic": "traffic",
                "cpu": f"cpu/{rest}".removesuffix("/"), "mem": "mem"}.get(kind)
    return name


class LatencyView(Breakdown):
    """Where the time goes on one path a canary read through one target
    (core.latency): the canary, the target and its group, the path, the
    relay on the way; the releases of the canary and of the server that
    carried it; when the canary read it and the relay and the server last
    reported; since when the line that carried it is down, while it is."""
    canary: str
    target: str
    group: str
    path: str
    relay: str | None = None
    canary_release: str | None = None
    server_release: str | None = None
    read_at: int | None = None
    leg_at: int | None = None
    upstream_at: int | None = None
    down_since: int | None = None
    # Each figure's last day, one value a step from start, the step's
    # median, None where nothing was read: latency, first, hop (measured, or
    # derived step by step as the hop is), leg and upstream.
    start: int = 0
    step: int = 0
    series: dict[str, list[float | None]] = {}


def latency(net: Aggregate, canary: str, key: str, path: str) -> tuple[LatencyView, str | None, list[str]] | None:
    """canary's last reading of path through key (<machine>@<group>) split,
    the host the relay names the carrying server by, and the upstreams tags
    whose delays made its upstream; None unless it read a latency there."""
    from .apply import at_least

    r = net.draft.roster if net.draft.roster.find(canary) else net.live.roster
    o = net.observed
    facts = {n: k.facts for n, k in o.facts.items()}
    got = next((x for c, k, x in readings(r, {canary: facts.get(canary) or {}}) if c == canary and k == key), None)
    name, _, group = key.partition("@")
    m = r.find(name)
    if got is None or type(_typed(got.get("latency_ms"), int).get(path)) is not int:
        return None
    if not isinstance(m, (Relay, Server)):
        return None
    version = lambda n: (o.rows.get(n) or {}).get("version")  # noqa: E731
    at = lambda n: (k := o.facts.get(n)) and k.at  # noqa: E731
    servers = {s.name: (facts.get(s.name) or {}, at_least(version(s.name), (0, 29)))
               for s in (r.servers_of(group) if isinstance(m, Relay) else [m])}
    relay = _typed((facts.get(name) or {}).get("groups"), dict).get(group, {}) if isinstance(m, Relay) else None
    b = split(got, path, servers, relay)
    f = servers[b.server][0] if b.server else {}
    tags = [b.line] if b.line else [t for t in _typed(f.get("upstreams"), dict) if t.startswith("upstream-")]
    view = LatencyView(**b.model_dump(), canary=canary, target=name, group=group, path=path,
                       relay=name if relay is not None else None, canary_release=version(canary),
                       server_release=b.server and version(b.server), read_at=got.get("checked_at"),
                       leg_at=at(name) if relay is not None else None, upstream_at=b.server and at(b.server))
    return view, tags


def latency_name(v: LatencyView, tags: list[str], former: dict[str, str] | None = None) -> Callable[[str], str | None]:
    """A history key's series in LatencyView: the canary's latency, first
    and hop for its target and path, the server's delay of each of tags, and
    line, the carrying line 1 up or 0 down; by the names the machines have
    now (former, Observed.former)."""
    key, now = f"{v.target}@{v.group}", (former or {}).get
    want = {f"canary/{key}/{v.canary}/ms/{v.path}": "latency", f"canary/{key}/{v.canary}/first/{v.path}": "first",
            f"canary/{key}/{v.canary}/hop": "hop", **{f"upstream/{v.server}/{t}/ms": "upstream" for t in tags}}
    if v.line:
        want[f"upstream/{v.server}/{v.line}"] = "line"

    def name(k: str) -> str | None:
        kind, *parts = k.split("/")
        if kind == "canary" and len(parts) > 1:
            m, _, g = parts[0].partition("@")
            parts[:2] = [f"{now(m, m)}@{g}", now(parts[1], parts[1])]
        elif parts:
            parts[0] = now(parts[0], parts[0])
        return want.get("/".join([kind, *parts]))
    return name


class FleetPeriod(BaseModel):
    """A period across the whole network: its path readings, the share of
    them through, and the median latency of those through, in ms (the
    median of its steps' medians, by their readings: near the readings')."""
    readings: int
    success: float | None = None
    latency_ms: float | None = None
    # The bytes the servers' devices moved, where their device-traffic
    # profile counts them: None with no count in the period.
    bytes: int | None = None


class FleetHistory(BaseModel):
    """Every canary's readings of every path, as one: span seconds to end,
    by step, and the period before it, for the delta."""
    span: int
    step: int
    start: int
    end: int
    # Per step: the share through (mean), and the latency (p50 the median).
    success: list[HistoryPoint]
    latency: list[HistoryPoint]
    # Per step, the bytes the servers' devices moved (observe.points's
    # traffic/<server>, its relays' devices among them): a step's total is
    # its mean times n. A relay's own count is left out: its bytes go on
    # through a server, which counts them again.
    traffic: list[HistoryPoint] = []
    now: FleetPeriod
    before: FleetPeriod


def fleet_name(key: str) -> str | None:
    """A canary's reading of a path (observe.points), any target's, any
    canary's: success, 1 or 0; latency, its ms. A CDN's are left out."""
    kind, *parts = key.split("/")
    return {"path": "success", "ms": "latency"}.get(parts[2]) if kind == "canary" and len(parts) == 4 else None


def fleet_namer(servers: set[str]) -> Callable[[str], str | None]:
    """fleet_name, and traffic: each of servers' traffic counts, a name it
    had before (Observed.former) included."""
    def name(key: str) -> str | None:
        kind, _, rest = key.partition("/")
        return "traffic" if kind == "traffic" and rest in servers else fleet_name(key)
    return name


def period(success: list[HistoryPoint], latency: list[HistoryPoint],
           traffic: list[HistoryPoint] | None = None) -> FleetPeriod:
    n = sum(p.n for p in success)
    by = sorted((p.p50, p.n) for p in latency)
    half, seen, median = sum(w for _, w in by) / 2, 0, None
    for v, w in by:
        seen += w
        if seen >= half:
            median = v
            break
    return FleetPeriod(readings=n, success=round(sum(p.mean * p.n for p in success) / n, 4) if n else None,
                       latency_ms=median, bytes=round(sum(p.mean * p.n for p in traffic)) if traffic else None)


# A CDN host's state: planned (not on any relay's line or server's
# cdn_hosts yet), in trial, through or below its line over the last day, off
# (its canaries find it blocked), paused, not checked (why says) or its
# origin down. A CDN's is its worst host's, worst first here.
CdnState = Literal["down", "off", "below", "trial", "planned", "unchecked", "paused", "through"]
WORST: tuple[str, ...] = CdnState.__args__
# The states a CDN fails in, as its page says them in red or amber.
FAILING = ("down", "off", "below")
# Where a CDN's checks are run by hand, on a server.
CDN_CHECK = "sudo morzer task run cdn-check --output"
# Why a canary says a CDN failed.
CDN_WHY = ("unreachable", "stalled", "stalled_up")


class CdnHostView(BaseModel):
    host: str
    # Whether a door's host has a gateway path of its own, which is often a
    # token: written, never read back, as the alerts' token.
    path: bool = False
    extra: dict[str, Any] | None = None
    state: CdnState
    # Why it is planned, not checked or its origin down.
    why: str | None = None
    # The canaries' readings of it over the last day, and the share through.
    readings: int = 0
    through: float | None = None


class CdnSeen(BaseModel):
    """A canary's last reading of one of a CDN's hosts: through or not, and
    why not (unreachable, stalled, stalled_up)."""
    canary: str
    group: str
    host: str
    through: bool
    why: Literal["unreachable", "stalled", "stalled_up"] | None = None
    at: int | None = None


# A relay's door as its facts report it (0.28 and later): its port, and the
# addresses it answers, any or a list, empty for none.
Door = TypedDict("Door", {"port": int, "from": list[str] | Literal["any"]})


class CdnView(BaseModel):
    """A CDN in the draft (roster.Cdn), its hosts' states as what is live
    stands: the CDN's is its worst host's."""
    id: str
    name: str | None = None
    kind: Literal["site", "door"]
    of: str
    of_kind: Literal["relay", "server"]
    hosts: list[CdnHostView]
    paused: bool
    state: CdnState
    why: str | None = None
    # Its hosts' readings over the last day, and the share through.
    readings: int = 0
    through: float | None = None
    # The share under which it is below its line, in percent: its own line
    # (own_line, Settings.cdn_lines), else the default (cdn_through).
    line: int
    own_line: int | None = None
    # The pools naming it, whose devices alone get it; none: every device.
    pools: list[str] = []
    # In what was published, and whether the draft changes it.
    live: bool
    changed: bool
    seen: list[CdnSeen] = []
    # Whether it asks the operator for something: a host down, off or below
    # its line, or not checked for what they can fix (no canary watches its
    # machine, or the machine reports no CDN path, which an update brings).
    attention: bool = False
    # What the last round would say of it (cdns.warnings), as of now.
    warnings: list[str] = []
    # A door's edge addresses (roster.Cdn.edges): None leaves its relay's own.
    edges: list[str] | Literal["any"] | None = None
    # Whether the manager sets its relay's cdn_hosts and http_origin_from (a
    # relay of 0.28 and later, takes_relay_cdns): its hosts then are the
    # relay's SNI names, and its edges, set, whom the door answers.
    managed: bool = False
    # Whether it sets its relay's http_origin_host too (a relay of 0.29 and
    # later, takes_relay_fronts): a door's hosts then are the relay's door
    # names, nothing to run on it.
    names: bool = False
    # A door CDN's relay's door, as its facts report it; and what Publish
    # sets it to answer where that differs (cdns.edges, managed alone).
    door: Door | None = None
    edges_next: list[str] | Literal["any"] | None = None


def cdns(net: Aggregate, through: dict[str, tuple[float, int]] | None = None) -> list[CdnView]:
    """The draft's CDNs, failing first, then planned, then by name. through:
    each host's readings through and readings over the last day, by its
    host lowercased (cdn_through_name)."""
    through, d, live, o, s = through or {}, net.draft.roster, net.live.roster, net.observed, net.settings
    raw = {n: k.facts for n, k in o.facts.items()}
    from .apply import takes_relay_cdns, takes_relay_fronts

    adv, trial = cdn_rules.advertised(live, raw), cdn_rules.trial(live, raw, o.health)
    managed = takes_relay_cdns(d, o.rows)
    doors_named = takes_relay_fronts(d, o.rows)
    watched, warns, heard = {w for c in live.canary for w in c.watches}, \
        cdn_rules.warnings(d, raw, managed, doors_named), \
        readings(live, raw)
    out = []
    for i, c in d.cdns.items():
        lc, f, relay = live.cdns.get(i), raw.get(c.of) or {}, isinstance(d.find(c.of), Relay)
        line = s.cdn_lines.get(i, s.cdn_through)
        named = set(fronts(adv[c.of])) if relay and c.of in adv else set()
        same = lc is not None and lc.of == c.of
        unwatched = f"no canary watches {c.of}"
        no_path = (f"{c.of} reports no CDN path (a relay before 0.29 on a borrowed site): point a domain at it, "
                   "set installation.domains and update it" if relay else
                   f"{c.of} reports no CDN path (a server before 0.28)")

        def state(h) -> tuple[str, str | None]:
            verdict, _ = alive(row := o.rows.get(c.of))
            if c.paused:
                return "paused", None
            burnt = o.health.get(c.of, {}).get("fails", 0) >= BURN_AFTER
            # Its machine down mid-update or restart alone: no verdict on the CDN until its next row.
            if verdict == "down" and not burnt and not row["stale"] and (
                    kind := status.busy(row, s.update_minutes * 60)):
                return "unchecked", f"waits for {c.of}'s {kind} to settle"
            if burnt or verdict == "down":
                return "down", f"{c.of} is {'burnt' if verdict != 'down' else 'down'}"
            if not same or h.host not in [x.host for x in lc.hosts]:
                return "planned", "Publish gives devices its links"
            if not f:
                return "planned", f"waits for {c.of}'s facts"
            if relay and h.host not in named:
                return "planned", f"waits for {c.of}'s CDN path in its facts"
            if relay and h.host in trial.get(c.of, ()):
                return "trial", None
            if relay and o.health.get(c.of, {}).get("paths", {}).get(f"cdn:{h.host}", 0) >= BURN_AFTER:
                return "off", None
            if c.of not in watched:
                return "unchecked", unwatched
            if h.extra is not None or h.host in (d.cdn_extra or {}):
                return "unchecked", "it has a cdn_extra, which canaries don't carry"
            if not f.get("cdn_path"):
                return "unchecked", no_path
            ok, n = through.get(h.host.lower(), (0, 0))
            if not n:
                return "unchecked", "no reading yet"
            return ("through" if ok / n * 100 >= line else "below"), None

        hosts = []
        for h in c.hosts:
            ok, n = through.get(h.host.lower(), (0, 0))
            st, why = state(h)
            hosts.append(CdnHostView(host=h.host, path=bool(h.path), extra=h.extra, state=st, why=why, readings=n,
                                     through=round(ok / n, 4) if n else None))
        worst = min(hosts, key=lambda h: WORST.index(h.state), default=None)
        ok, n = (sum(through.get(h.host.lower(), (0, 0))[k] for h in c.hosts) for k in (0, 1))
        seen = [CdnSeen(canary=by, group=key.rpartition("@")[2], host=h.host, through=r["cdn"][h.host],
                        why=w if (w := _typed(r.get("cdn_why"), str).get(h.host)) in CDN_WHY else None,
                        at=r.get("checked_at"))
                for by, key, r in heard if key.rpartition("@")[0] == c.of for h in c.hosts
                if h.host in _typed(r.get("cdn"), bool)]
        out.append(CdnView(id=i, name=c.name, kind=c.kind, of=c.of, of_kind="relay" if relay else "server", hosts=hosts,
                           paused=c.paused, state=worst.state if worst else "planned",
                           why=worst.why if worst else "it has no host yet", readings=n,
                           through=round(ok / n, 4) if n else None, line=line, own_line=s.cdn_lines.get(i),
                           pools=[p for p, ms in d.pools.items() if i in ms], live=lc is not None, changed=lc != c,
                           seen=seen, attention=any(h.state in FAILING or h.why in (unwatched, no_path) for h in hosts),
                           warnings=warns.get(i, []), edges=c.edges, managed=c.of in managed,
                           names=c.of in doors_named,
                           **_door(d, c, f, c.of in managed)))
    return sorted(out, key=lambda v: (WORST.index(v.state) if v.state not in ("unchecked", "paused", "through") else 9,
                                      (v.name or "").lower(), v.id))


def _door(net: Network, c, f: dict, managed: bool) -> dict:
    """A door CDN's door and edges_next (CdnView), from its relay's facts."""
    door = f.get("door") if c.kind == "door" and isinstance(f.get("door"), dict) else None
    if door is None or type(door.get("port")) is not int:
        return {}
    got = door.get("from")
    has = "any" if got == "any" else [a for a in got if isinstance(a, str)] if isinstance(got, list) else []
    want = cdn_rules.edges(net, net.find(c.of)) if managed else None
    want = None if want is None else "any" if want == "any" else want.split(",")
    same = want is None or (want == has if "any" in (want, has) else set(want) == set(has))
    return {"door": {"port": door["port"], "from": has}, "edges_next": None if same else want}


def cdn_through_name(net: Aggregate) -> Callable[[str], str | None]:
    """A history key's series for cdns' through: a canary's reading of a host
    a draft CDN holds, by the host lowercased, whatever it was read in front
    of, so a CDN moved keeps its history."""
    hosts = set(cdn_rules.held(net.draft.roster))

    def name(key: str) -> str | None:
        kind, *parts = key.split("/")
        return parts[3].lower() if kind == "canary" and len(parts) == 4 and parts[2] == "cdn" and \
            parts[3].lower() in hosts else None
    return name


def cdn_history_name(hosts: set[str], canary: str | None = None,
                     former: dict[str, str] | None = None) -> Callable[[str], str | None]:
    """A history key's series on a CDN's page: cdn/<host> for every canary's
    readings of one of its hosts (lowercased), or one canary's, by the name
    it has now (former, Observed.former)."""
    now = (former or {}).get

    def name(key: str) -> str | None:
        kind, *parts = key.split("/")
        if kind != "canary" or len(parts) != 4 or parts[2] != "cdn" or parts[3].lower() not in hosts:
            return None
        return f"cdn/{parts[3].lower()}" if canary in (None, now(parts[1], parts[1])) else None
    return name


class UnclaimedHost(BaseModel):
    """A host a relay's facts report that no CDN holds: as its cdn_hosts
    (site) or its door's (door). A door CDN that takes it with no path of its
    own keeps the one the relay reports."""
    host: str
    kind: Literal["site", "door"]
    of: str


def unclaimed(net: Aggregate) -> list[UnclaimedHost]:
    r, facts = net.draft.roster, {n: k.facts for n, k in net.observed.facts.items()}
    return [UnclaimedHost(host=c.hosts[0], kind=c.kind, of=x.name) for x in r.relay
            for c in cdn_refs(r, x, facts.get(x.name)) if c.id is None]


class CdnChecklist(BaseModel):
    """What setting up a CDN takes, from its machine's facts, each None
    where they don't say: the origin it fetches; the machine's own name,
    which it mustn't send as Host (a site serves subscriptions to its own
    alone); for a door, whether it is on (None before 0.28, whose facts don't
    say), its port, the addresses it lets in, and the XHTTP settings to give
    the CDN, as relay-entry prints them; for an HTTPS CDN of a relay, whether
    each host is among the relay's SNI names (its cdn_hosts, or its domain);
    and the check a server runs through it."""
    origin: str | None = None
    domain: str | None = None
    door: bool | None = None
    door_port: int | None = None
    door_from: list[str] | Literal["any"] | None = None
    xhttp_settings: str | None = None
    sni: dict[str, bool] = {}
    cdn_check: str = CDN_CHECK


def checklist(net: Aggregate, i: str) -> CdnChecklist:
    from .apply import at_least

    c, d = net.draft.roster.cdns[i], net.draft.roster
    kept = net.observed.facts.get(c.of)
    f = kept.facts if kept else {}
    if not isinstance(d.find(c.of), Relay):
        at = "" if f.get("https_port", 443) == 443 else f":{f['https_port']}"
        live = set(cdn_rules.server_hosts(net.live.roster, d.find(c.of)))
        return CdnChecklist(origin=f.get("domain") and f"https://{f['domain']}{at}", domain=f.get("domain"),
                            sni={h.host: h.host in live for h in c.hosts})
    door = f.get("door") if isinstance(f.get("door"), dict) else None
    on = True if door or f.get("origin_host") else False if at_least(
        (net.observed.rows.get(c.of) or {}).get("version"), (0, 28)) else None
    # A relay before 0.29 on a borrowed site reports a neighbour's (no
    # own_site): never a CDN's origin.
    site = f.get("site") if "own_site" in f else None
    if c.kind == "site":
        return CdnChecklist(origin=site and f"https://{site}", domain=site,
                            sni={h.host: h.host in f.get("cdn_hosts", []) or h.host == site for h in c.hosts})
    settings = f.get("cdn_path") and json.dumps({"path": f"/{f['cdn_path']}", "mode": "packet-up", "extra": {
        "uplinkHTTPMethod": "GET", "uplinkDataPlacement": "header", "uplinkChunkSize": 4096,
        "scMaxEachPostBytes": 4096, "scMinPostsIntervalMs": 10}})
    return CdnChecklist(origin=door and f.get("entry_host") and f"http://{f['entry_host']}:{door['port']}",
                        domain=site, door=on, door_port=door and door.get("port"),
                        door_from=door and door.get("from"), xhttp_settings=settings or None)
