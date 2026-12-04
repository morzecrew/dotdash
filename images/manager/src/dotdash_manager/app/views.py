"""The read models: each machine with its settings and health, the topology
from relays to server groups, the authority's public halves, and the draft's
settings, groups and devices. From the aggregate's copies and what the observe
loop last read. Names, addresses, counts and words: never a key, an id, a
password, a credential or a path. The upstreams are no tier yet: a server's
facts carry only whether each of its lines answers, by its tag."""

import re
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, create_model

from ..adapters.morzer import ExitScore, Upstream
from ..core import status
from ..core.health import BURN_AFTER, burnt_for, fronts, readings
from ..core.roster import Canary, Client, Machine, Network, Relay, Release, Server
from .aggregate import Aggregate
from .releases import Channel, ReleaseInfo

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


SETTINGS = {cls.kind: _settings(cls) for cls in (Server, Relay, Canary, Client)}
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
    latency_ms: dict[str, int] = {}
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
    # Whether that staged release is marked safe to roll back, from its
    # manifest as its channel offered it (app.releases); None: not read.
    staged_rollback_safe: bool | None = None
    # Its update ticket's state, made from Actions (UpdateTicket).
    update: UpdateTicket | None = None
    # Its morzer's release: 0.21 and later take one from the manager.
    morzer: str | None = None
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


def epoch(at: str | None) -> int | None:
    """An RFC 3339 time a row carries ("2026-11-26T09:58:00Z") as Unix time."""
    try:
        return int(datetime.fromisoformat(at).timestamp()) if at else None
    except (TypeError, ValueError):
        return None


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
                   latency_ms=_typed(f.get("latency_ms"), int), cdn=_typed(f.get("cdn"), bool),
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
    return [net.group_of(m)]


def machines(net: Aggregate, known: dict[tuple[str, str], ReleaseInfo] | None = None,
             updates: dict[str, tuple[str, str, str]] | None = None) -> list[MachineView]:
    """Every machine in either copy, the draft's where both have it; with
    the releases read by kind and version (Releases.known) and each machine's
    update ticket (Tickets.updates)."""
    known, updates = known or {}, updates or {}
    o, live = net.observed, {m.name for m in net.live.roster.machines}
    out = []
    for m in net.machines():
        roster = net.draft.roster if net.draft.roster.find(m.name) is m else net.live.roster
        row, kept = o.rows.get(m.name), o.facts.get(m.name)
        f = kept.facts if kept else {}
        doc, state = status.document(o.serials.get(m.name, 0), row and row["sync"])
        said, down = status.health(row) if m.joined else ("not joined", False)
        h = o.health.get(m.name, {})
        last = o.published.get(m.name)
        last = last if last and last.id == m.id else None
        burnt = h.get("fails", 0) >= BURN_AFTER
        row = row or {}
        op, backup = row.get("operation"), row.get("backup")
        out.append(MachineView(
            name=m.name, kind=m.kind, settings=settings(m), own_credentials=m.credentials is not None,
            groups=groups_of(roster, m), live=m.name in live, joined=m.joined, folder=m.folder,
            link_name=(m.link_name or f.get("name") or m.name) if isinstance(m, Relay) else None,
            release=row.get("version"), staged=row.get("staged"), morzer=row.get("morzer"), seen=row.get("age"),
            staged_rollback_safe=(r := known.get((m.kind, row.get("staged")))) and r.rollback_safe,
            update=(u := updates.get(m.name)) and UpdateTicket(state=u[0], version=u[1], ref=u[2]),
            stale=bool(row.get("stale")), seen_at=epoch(row.get("published_at")), services=row.get("services"),
            running=row.get("running"), drift=row.get("drift"),
            operation=op and Operation(kind=op["kind"], outcome=op["outcome"], at=epoch(op["at"])),
            backup=backup and Backup(targets=backup["targets"], last_at=epoch(backup["last_at"]),
                                     pushed_at=epoch(backup["pushed_at"]), problem=backup["problem"]),
            health=said, down=down, document=doc, document_state=state,
            serial=o.serials.get(m.name) or None, sync=sync(row.get("sync")),
            published_at=last and last.at, expires_at=last and last.expires_at,
            facts_at=kept.at if kept else None,
            problems=[p for p in (o.problems.get(m.name), row.get("facts_problem")) if p],
            cert_days=f.get("cert_days"),
            paths={p: status.path(n) for p, n in sorted(h.get("paths", {}).items())},
            burnt=burnt,
            watches=m.watches if isinstance(m, Canary) else [],
            watched_by=[c.name for c in roster.canary if m.name in c.watches],
            reading_at=f.get("checked_at"), internet=f.get("internet"),
            direct_ms=f.get("direct_ms") if type(f.get("direct_ms")) is int else None,
            readings={key: reading(r) for _, key, r in readings(roster, {m.name: f})} if isinstance(m, Canary) else {},
            server=server(roster, m, kept and f, burnt) if isinstance(m, Server) else None,
            relay=relay(roster, m, kept and f, h, o.stands, o.hidden) if isinstance(m, Relay) else None,
            traffic=counted(f.get("traffic"), "started"), addresses=counted(f.get("addresses"), "at"),
            warnings=warnings(o.verdicts, m)))
    return out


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


class RelayNode(BaseModel):
    name: str
    facts: bool
    entry_host: str | None = None
    site: str | None = None
    # How devices reach it: reality, xhttp, mkcp <port>, hy2 <port>, cdn
    # <names>, origin <names>.
    entries: list[str] = []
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
    # reality, xhttp, xhttp-reality <port>, mkcp <port>, hy2 <port>, cdn <names>.
    serves: list[str] = []
    burnt: bool
    # Its upstream's exit as its subscriptions' title shows it, the country's
    # flag and IPv4, from its facts: None until the server has found it, or
    # with subscriptions off.
    exit: str | None = None
    # What exit_score_url said of that exit, as its facts carry it: None until
    # the server has asked, or with exit_score_url none.
    exit_score: ExitScore | None = None
    # Each of its upstreams lines by its tag (upstream-0, upstream-b1), as its
    # gate last probed it: empty until its facts carry them.
    upstreams: dict[str, Upstream] = {}


class Topology(BaseModel):
    groups: list[str]
    servers: list[ServerNode]
    relays: list[RelayNode]
    # Each canary by name, and the servers and relays it watches.
    canaries: dict[str, list[str]]
    # Each client machine by name, and the device whose subscription it follows.
    clients: dict[str, str]
    pools: dict[str, list[str]]
    # Drawn from the draft, as nothing is published yet: the machines taken
    # over or added, before the first Publish.
    draft: bool = False


def links(net: Network, r: Relay, f: dict) -> list[GroupLink]:
    found = f.get("groups") or {}
    return [GroupLink(group=g, **{k: v for k, v in found[g].items() if k != "ms"}, ms=_typed(found[g].get("ms"), int))
            if g in found else GroupLink(group=g, state="absent") for g in net.groups_of(r)]


def server(net: Network, s: Server, f: dict | None, burnt: bool) -> ServerNode:
    if not f:
        return ServerNode(name=s.name, group=net.group_of(s), facts=False, burnt=burnt)
    serves = ["reality", "xhttp"] + ([f"xhttp-reality {f['xhttp_reality_port']}"] if "xhttp_reality_port" in f else [])
    serves += [f"mkcp {f['kcp']['port']}"] if "kcp" in f else []
    serves += [f"hy2 {f['hysteria2_port']}"] if "hysteria2_port" in f else []
    serves += [f"cdn {','.join(s.cdn_hosts)}"] if s.cdn_hosts else []
    return ServerNode(name=s.name, group=net.group_of(s), facts=True, domain=f["domain"], port=f["https_port"],
                      serves=serves, burnt=burnt, exit=exit_of(f), exit_score=(f.get("exit") or {}).get("score"),
                      upstreams=f.get("upstreams") or {})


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
                     links=links(net, r, f or {}))
    if not f:
        return node
    entries = [] if f.get("cdn_only") else ["reality"]
    entries += ["xhttp"] if "own_site" in f else []
    entries += [f"mkcp {f['kcp']['port']}"] if "kcp" in f else []
    entries += [f"hy2 {f['hysteria2']['port']}"] if "hysteria2" in f else []
    entries += [f"cdn {','.join(f['cdn_hosts'])}"] if f.get("cdn_hosts") else []
    # A gateway's path after an origin name may be a token: the name alone.
    if f.get("origin_host"):
        entries.append("origin " + ",".join(o.split("/")[0] for o in f["origin_host"].split(",")))
    return node.model_copy(update={"entry_host": f["entry_host"], "site": f["site"], "entries": entries,
                                   "cdn_only": bool(f.get("cdn_only"))})


# MachineView names the topology's nodes, defined after it.
MachineView.model_rebuild()


def topology(net: Aggregate) -> Topology:
    """The live network, as the last round's facts and verdicts have it; the
    draft's until the first Publish, so machines taken over show at once."""
    live, o = net.live.roster, net.observed
    draft = not live.machines and bool(net.draft.roster.machines)
    live = net.draft.roster if draft else live
    facts = {n: k.facts for n, k in o.facts.items()}
    burnt = lambda name: o.health.get(name, {}).get("fails", 0) >= BURN_AFTER
    return Topology(
        groups=[g.name for g in live.group],
        servers=[server(live, s, facts.get(s.name), burnt(s.name)) for s in live.server],
        relays=[relay(live, r, facts.get(r.name), o.health.get(r.name, {}), o.stands, o.hidden) for r in live.relay],
        canaries={c.name: c.watches for c in live.canary},
        clients={c.name: c.device for c in live.client},
        pools=live.pools, draft=draft)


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


class NetworkEdit(Shared):
    # The manager's own, which change at once.
    auto_apply: bool
    valid_days: int = Field(ge=1, le=365)
    # Seconds between the observe loop's reads of every machine.
    observe_every: int = Field(60, ge=30, le=3600)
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
    # The target documents go to, set up with the authority.
    target: str | None
    # The recovery kit's age recipient: Publish waits for one.
    recovery: str | None
    # The draft's revision, which Publish names.
    revision: int


def network(net: Aggregate, channels: dict[str, Channel] | None = None) -> NetworkView:
    r, s, channels = net.draft.roster, net.settings, channels or {}
    rows = net.observed.rows
    newest = {k: [c.newest.version] if c.newest else [] for k, c in channels.items()}
    offered = {k: sorted({v for m in getattr(r, k) for v in ((rows.get(m.name) or {}).get("version"),
                                                              (rows.get(m.name) or {}).get("staged")) if v}
                         | {*newest.get(k, [])}, key=_version, reverse=True) for k in ("server", "relay", "canary")}
    return NetworkView(subscription=r.subscription, ipv6=r.ipv6, direct=r.direct,
                       subscription_refresh=r.subscription_refresh, cdn_extra=r.cdn_extra, hold_updates=r.hold_updates,
                       server_release=r.server_release, relay_release=r.relay_release,
                       canary_release=r.canary_release, offered=offered, auto_apply=s.auto_apply, valid_days=s.valid_days,
                       observe_every=s.observe_every, slow_ms=s.slow_ms, cdn_through=s.cdn_through,
                       slow_lines=s.slow_lines, channels=channels,
                       target=net.authority and net.authority.target, recovery=s.recovery, revision=net.revision)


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
    # The last round's warnings naming it: unusual traffic, several addresses.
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
                          warnings=[v for v in net.observed.verdicts if v.startswith(f"{key}: ")])

    gone = set(held.values())
    return ([view(draft.roster, d, draft.ids) for d in draft.roster.devices]
            + [view(live.roster, d, live.ids, "revoked") for d in live.roster.devices
               if d not in draft.roster.devices and d not in gone])


class PoolHost(BaseModel):
    """A host the servers' pools parameter takes as a member, beside devices: a relay's (its relay/1 line's host), or a CDN's in front of a relay
    (its cdn_hosts and origin hosts) or of a server (its cdn_hosts)."""
    host: str
    kind: Literal["relay", "cdn"]
    # The relay or server it leads to, and the groups whose devices get it.
    of: str
    groups: list[str]
    # The pools whose devices don't get it now: its relay burnt for them (health.pooled).
    held: list[str] = []


def pool_hosts(net: Aggregate) -> list[PoolHost]:
    """The draft's relays by their facts, as only facts name a relay's hosts,
    and its servers' cdn_hosts; each host once."""
    r, facts = net.draft.roster, {n: k.facts for n, k in net.observed.facts.items()}
    out: dict[str, PoolHost] = {}
    for x in r.relay:
        f = facts.get(x.name) or {}
        hosts = [("relay", f["entry_host"])] if "entry_host" in f else []
        for kind, h in [*hosts, *(("cdn", h) for h in fronts(f))]:
            out.setdefault(h, PoolHost(host=h, kind=kind, of=x.name, groups=r.groups_of(x),
                                       held=net.observed.hidden.get(x.name, [])))
    for s in r.server:
        for h in s.cdn_hosts:
            out.setdefault(h, PoolHost(host=h, kind="cdn", of=s.name, groups=[r.group_of(s)]))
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
    # times n (observe.points). On a canary's page, its own readings
    # by target: path/<target>@<group>/<path>, its /ms, and
    # cdn/<target>@<group>/<name>. Steps with no points are left out.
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
                        "cdn": f"cdn/{target}/{x}"}.get(what)
            if m != machine or canary not in (None, by):
                return None
            return {"path": f"path/{x}", "ms": f"path/{x}/ms", "cdn": f"cdn/{x}"}.get(what)
        m, _, rest = rest.partition("/")
        if now(m, m) != machine:
            return None
        if kind in ("relay", "devices"):
            return f"{'leg' if kind == 'relay' else kind}/{rest}" if group in (None, rest.partition("/")[0]) else None
        return {"upstream": f"upstream/{rest}", "row": rest, "connected": "connected", "traffic": "traffic"}.get(kind)
    return name


class FleetPeriod(BaseModel):
    """A period across the whole network: its path readings, the share of
    them through, and the median latency of those through, in ms (the
    median of its steps' medians, by their readings: near the readings')."""
    readings: int
    success: float | None = None
    latency_ms: float | None = None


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
    now: FleetPeriod
    before: FleetPeriod


def fleet_name(key: str) -> str | None:
    """A canary's reading of a path (observe.points), any target's, any
    canary's: success, 1 or 0; latency, its ms. A CDN's are left out."""
    kind, *parts = key.split("/")
    return {"path": "success", "ms": "latency"}.get(parts[2]) if kind == "canary" and len(parts) == 4 else None


def period(success: list[HistoryPoint], latency: list[HistoryPoint]) -> FleetPeriod:
    n = sum(p.n for p in success)
    by = sorted((p.p50, p.n) for p in latency)
    half, seen, median = sum(w for _, w in by) / 2, 0, None
    for v, w in by:
        seen += w
        if seen >= half:
            median = v
            break
    return FleetPeriod(readings=n, success=round(sum(p.mean * p.n for p in success) / n, 4) if n else None,
                       latency_ms=median)
