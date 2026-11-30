"""The read models: each machine and its health, the topology from relays to
server groups, and the draft's settings, groups and devices. From the
aggregate's copies and what the observe loop last read. Names, addresses, counts and words: never a key, an id, a password, a
credential or a path. The upstreams are no tier yet: a server's facts carry
none of them."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from ..core import status
from ..core.health import BURN_AFTER
from ..core.roster import Canary, Client, Machine, Network, Relay, Server
from .aggregate import Aggregate


class MachineView(BaseModel):
    name: str
    kind: str
    # The server groups it serves, or whose device it is.
    groups: list[str]
    # In the live copy, whose documents go out; else in the draft alone.
    live: bool
    joined: bool
    # What its own fleet row says: its release, the one its channel staged,
    # how old the row is and whether it went quiet.
    release: str | None = None
    staged: str | None = None
    seen: str | None = None
    stale: bool = False
    health: str
    down: bool
    # What it did with the newest document published for it (state ls).
    document: str
    document_state: Literal["ok", "pending", "bad"]
    # When the last document the manager published for it expires.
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
    # A canary's: what it watches, when its reading is from, and whether its
    # own network reached the internet then.
    watches: str | None = None
    reading_at: int | None = None
    internet: bool | None = None


def groups_of(net: Network, m: Machine) -> list[str]:
    if isinstance(m, Relay):
        return net.groups_of(m)
    if isinstance(m, Client):
        return [net.group_of(m.device)]
    return [net.group_of(m)]


def machines(net: Aggregate) -> list[MachineView]:
    """Every machine in either copy, the draft's where both have it."""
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
        out.append(MachineView(
            name=m.name, kind=m.kind, groups=groups_of(roster, m), live=m.name in live, joined=m.joined,
            release=row and row["version"], staged=row and row["staged"], seen=row and row["age"],
            stale=bool(row and row["stale"]), health=said, down=down, document=doc, document_state=state,
            expires_at=last.expires_at if last and last.id == m.id else None,
            facts_at=kept.at if kept else None,
            problems=[p for p in (o.problems.get(m.name), row and row["facts_problem"]) if p],
            cert_days=f.get("cert_days"),
            paths={p: status.path(n) for p, n in sorted(h.get("paths", {}).items())},
            burnt=h.get("fails", 0) >= BURN_AFTER,
            watches=m.watches if isinstance(m, Canary) else None,
            reading_at=f.get("checked_at"), internet=f.get("internet")))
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
    standby: bool
    burnt: bool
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


class Topology(BaseModel):
    groups: list[str]
    servers: list[ServerNode]
    relays: list[RelayNode]
    # Each canary by name, and the server or relay it watches.
    canaries: dict[str, str]
    # Each client machine by name, and the device whose subscription it follows.
    clients: dict[str, str]
    pools: dict[str, list[str]]


def links(net: Network, r: Relay, f: dict) -> list[GroupLink]:
    found = f.get("groups") or {}
    return [GroupLink(group=g, **found[g]) if g in found else GroupLink(group=g, state="absent")
            for g in net.groups_of(r)]


def server(net: Network, s: Server, f: dict | None, burnt: bool) -> ServerNode:
    if not f:
        return ServerNode(name=s.name, group=net.group_of(s), facts=False, burnt=burnt)
    serves = ["reality", "xhttp"] + ([f"xhttp-reality {f['xhttp_reality_port']}"] if "xhttp_reality_port" in f else [])
    serves += [f"mkcp {f['kcp']['port']}"] if "kcp" in f else []
    serves += [f"hy2 {f['hysteria2_port']}"] if "hysteria2_port" in f else []
    serves += [f"cdn {','.join(s.cdn_hosts)}"] if s.cdn_hosts else []
    return ServerNode(name=s.name, group=net.group_of(s), facts=True, domain=f["domain"], port=f["https_port"],
                      serves=serves, burnt=burnt)


def relay(net: Network, r: Relay, f: dict | None, h: dict, stands: dict[str, str]) -> RelayNode:
    burnt = h.get("fails", 0) >= BURN_AFTER
    node = RelayNode(name=r.name, facts=bool(f), via=r.via, via_link=r.via_link, spare=r.spare,
                     standing_in_for=stands.get(r.name), standby=r.standby, burnt=burnt,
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


def topology(net: Aggregate) -> Topology:
    """The live network, as the last round's facts and verdicts have it."""
    live, o = net.live.roster, net.observed
    facts = {n: k.facts for n, k in o.facts.items()}
    burnt = lambda name: o.health.get(name, {}).get("fails", 0) >= BURN_AFTER
    return Topology(
        groups=[g.name for g in live.group],
        servers=[server(live, s, facts.get(s.name), burnt(s.name)) for s in live.server],
        relays=[relay(live, r, facts.get(r.name), o.health.get(r.name, {}), o.stands) for r in live.relay],
        canaries={c.name: c.watches for c in live.canary},
        clients={c.name: c.device for c in live.client},
        pools=live.pools)


class Shared(BaseModel):
    """The settings every document shares, in the draft until Publish."""
    subscription: bool
    ipv6: Literal["allow", "block"]
    # None leaves each server's own: one released before it refuses it.
    direct: bool | None
    cdn_extra: dict[str, dict[str, Any]] | None


class NetworkEdit(Shared):
    # The manager's own, which change at once.
    auto_apply: bool
    valid_days: int = Field(ge=1, le=365)


class NetworkView(NetworkEdit):
    # The target documents go to, set up with the authority.
    target: str | None
    # The recovery kit's age recipient: Publish waits for one.
    recovery: str | None
    # The draft's revision, which Publish names.
    revision: int


def network(net: Aggregate) -> NetworkView:
    r, s = net.draft.roster, net.settings
    return NetworkView(subscription=r.subscription, ipv6=r.ipv6, direct=r.direct, cdn_extra=r.cdn_extra,
                       auto_apply=s.auto_apply, valid_days=s.valid_days,
                       target=net.authority and net.authority.target, recovery=s.recovery, revision=net.revision)


class GroupView(BaseModel):
    name: str
    devices: list[str]
    servers: list[str]
    # The relays that carry its devices.
    relays: list[str]
    live: bool


def groups(net: Aggregate) -> list[GroupView]:
    r, live = net.draft.roster, {g.name for g in net.live.roster.group}
    return [GroupView(name=g.name, devices=g.devices, servers=[s.name for s in r.servers_of(g.name)],
                      relays=[x.name for x in r.relay if g.name in r.groups_of(x)], live=g.name in live)
            for g in r.group]


class DeviceView(BaseModel):
    name: str
    group: str
    desktop: bool
    pools: list[str]
    # live: as published; added, changed (its group or desktop), renewed (a
    # new id) or revoked: in the draft, waiting for Publish.
    state: Literal["live", "added", "changed", "renewed", "revoked"]
    # The last round's warnings naming it: unusual traffic, several addresses.
    warnings: list[str]


def devices(net: Aggregate) -> list[DeviceView]:
    """Every device in the draft, then those it revokes."""
    draft, live = net.draft, net.live

    def view(r: Network, name: str, ids: dict, state: str | None = None) -> DeviceView:
        if state is None:
            was = (live.roster.group_of(name), name in live.roster.desktops) if name in live.roster.devices else None
            state = ("added" if was is None else "renewed" if ids[name] != live.ids.get(name)
                     else "changed" if was != (r.group_of(name), name in r.desktops) else "live")
        return DeviceView(name=name, group=r.group_of(name), desktop=name in r.desktops,
                          pools=[p for p, ms in r.pools.items() if name in ms], state=state,
                          warnings=[v for v in net.observed.verdicts if v.startswith(f"{name}: ")])

    return ([view(draft.roster, d, draft.ids) for d in draft.roster.devices]
            + [view(live.roster, d, live.ids, "revoked") for d in live.roster.devices if d not in draft.roster.devices])
