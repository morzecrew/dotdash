"""The roster: the server groups and their devices, the servers, relays,
canaries, client machines and utilities, and the settings every document
shares. The
network aggregate holds two of them, a draft and the live copy, and their
invariants are the validators here."""

import ipaddress
import re
import tomllib
from collections import Counter
from datetime import date
from typing import Annotated, Any, ClassVar, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError, ValidationInfo, field_validator, model_validator

from .. import Refused

KINDS = ("server", "relay", "canary", "client", "utility", "app")
# The cover apps dotdash-utils publishes, each a bundle and a product of its
# own, which a server's or relay's site serves past its own files (App).
COVER_APPS = ("vaultwarden", "uptime-kuma", "beszel", "registry", "gotify", "cyberchef", "memos", "dufs")
# Each machine's bundle and its image, by its line (line()): its kind, or a
# cover app's product.
# ponytail: a utility is dotdash-utils' acme-dns, the one it has; a second (sync-proxy) makes these by app.
PRODUCTS = {"server": "dotdash", "relay": "dotdash-relay", "canary": "dotdash-canary", "client": "dotdash-client",
            "utility": "dotdash-acme-dns", **{a: a for a in COVER_APPS}}
IMAGES = {"server": "dotdash/server", "relay": "dotdash/relay", "canary": "dotdash/canary", "client": "dotdash/client",
          "utility": "dotdash-utils/acme-dns", **{a: f"dotdash-utils/{a}" for a in COVER_APPS}}


def _matching(pattern: str, says: str):
    def check(value: str) -> str:
        if not re.fullmatch(pattern, value):
            raise ValueError(says)
        return value

    return AfterValidator(check)


# A device's or machine's name.
NAME = r"[a-z0-9][a-z0-9-]{0,31}"
Name = Annotated[str, _matching(NAME, "not 1 to 32 lowercase letters, digits and dashes")]
# A server group's name, as the image takes it: its servers' name parameter,
# its Xray tag prefix on every relay and the @ suffix of its devices there.
GroupName = Annotated[str, _matching(r"[a-z][a-z0-9]{0,15}", "not 1 to 16 lowercase letters and digits, starting with a letter")]
# A relay's: its own name parameter, which join sets and its relay/1 line carries.
RelayName = Annotated[str, _matching(r"[a-z0-9][a-z0-9-]{0,23}", "not 1 to 24 lowercase letters, digits and dashes")]
InstallationId = Annotated[str, _matching(r"(inst|op)_[0-9A-Za-z]+", "not an installation id (inst_…)")]
SigningKey = Annotated[str, _matching(r"[A-Za-z0-9+/]+=*", "not a minisign public key (its single base64 line)")]
Host = Annotated[str, _matching(r"[A-Za-z0-9.:-]+", "not a host")]
# The release the manager's document names for a machine (morzer's `release`,
# 0.21 and later): hold, where it is, or a version its channel offers, which
# it installs and then stays on. None: its own update timer decides.
Release = Annotated[str, _matching(r"hold|[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?",
                                   "not hold or a release (1.2.3)")]
# A CDN's id in Network.cdns: made once, never shown.
CdnId = Annotated[str, _matching(r"cdn_[0-9a-f]{8}", "not a CDN's id (cdn_ and 8 hex digits)")]
# What a pool takes: a device (<name>@<group>), a relay's host, a CDN's host
# no CDN holds, or a CDN by its id, which render gives the servers as its hosts.
Member = Annotated[str, _matching(r"[A-Za-z0-9.:-]+(@[a-z][a-z0-9]{0,15})?|cdn_[0-9a-f]{8}",
                                  "not a device (<name>@<group>), a host or a CDN")]
# A CDN's name, as the servers' cdn_names takes it and devices' link titles
# show it: 1 to 32 letters, digits, spaces, dots, underscores and dashes, no
# space at either end.
CDN_NAME = r"[A-Za-z0-9._-]([A-Za-z0-9._ -]{0,30}[A-Za-z0-9._-])?"
CdnName = Annotated[str, _matching(CDN_NAME, "not 1 to 32 letters, digits, spaces, dots, underscores and dashes, "
                                             "no space at either end")]
# A name devices dial a CDN at, as a relay's cdn_hosts and http_origin_host take one.
CDN_HOST = r"[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*"
CdnHostName = Annotated[str, _matching(CDN_HOST, "not a host name")]
# The path a door's shared name carries after its slash, as http_origin_host
# takes it: often a gateway's token.
GatewayPath = Annotated[str, _matching(r"[A-Za-z0-9._~/-]{1,200}", "not a path (letters, digits and ._~/-)")]
# One of a door CDN's edge addresses, as a relay's http_origin_from takes it
# and its Caddy checks it (caddy/start.sh): an IPv4 or IPv6 address or range,
# its prefix a length, no zone.
def check_edge(value: str) -> str:
    try:
        if not re.fullmatch(r"[0-9A-Fa-f.:]+(/(0|[1-9][0-9]{0,2}))?", value):
            raise ValueError
        ipaddress.ip_network(value, strict=False)
    except ValueError:
        raise ValueError(f"{value!r} is not an IP address or range") from None
    return value


Edge = Annotated[str, AfterValidator(check_edge)]
# A path relay_flags' off= takes: one of the relay's own, or one CDN in front of it.
OffPath = Annotated[str, _matching(r"reality|xhttp|mkcp|hysteria2|cdn:[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*",
                                   "not reality, xhttp, mkcp, hysteria2 or cdn:<host>")]


class Strict(BaseModel):
    # strict: "no" is not false; extra: a mistyped field is refused, not ignored.
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)


class Machine(Strict):
    kind: ClassVar[str]
    name: Name
    id: InstallationId | None = None
    key: SigningKey | None = None
    # morzer's credential document for the target, this machine's own, which
    # join hands it in place of the manager's: one that reaches only its own
    # prefixes, so a seized relay can't touch the servers' objects. Sealed
    # with the rest, and returned by no read endpoint.
    credentials: str | None = None
    # Its folder on the target, backups/<folder>/, where it isn't its name:
    # renamed (app.draft.rename), it keeps the one it joined under, which its
    # sync.target, its backup targets and its own credential name, so nothing
    # changes on it. None: its name.
    folder: Name | None = None

    @property
    def joined(self) -> bool:
        return self.id is not None and self.key is not None


class Target(Machine):
    """A server or relay, which canaries watch. provider and address_since are
    the operator's own record, read by report and, provider alone, by
    app.checks' one-provider: who hosts it, under the operator's name for
    them, and since when its address is the one devices reach, so lifetimes
    add up per provider and per address age."""
    provider: Annotated[str, Field(min_length=1, max_length=64)] | None = None
    address_since: date | None = None
    release: Release | None = None


class Group(Strict):
    """Servers sharing keys, and the devices they let in: each group has keys,
    a relay_seed and an exit of its own, and its devices reach no other's.
    A device's name is its own within its group alone: elsewhere the roster
    and the state name it <name>@<group> (device)."""
    name: GroupName
    devices: list[Name] = []
    # Its servers' direct, in place of the network's: unset, the network's.
    direct: bool | None = None


def device(name: str, group: str) -> str:
    """A device as the roster's desktops, pools and clients, and the state's
    ids, name it: two groups may each have a phone, as relays tell them apart
    the same way (<pseudonym>@<group>)."""
    return f"{name}@{group}"


def qualify(where: dict[str, list[str]], name: str) -> str:
    """A bare device name, as the manager before 0.23 wrote one, as device()
    names it, where one group alone (where: groups by device name) holds it;
    anything else as it is."""
    return device(name, where[name][0]) if "@" not in name and len(where.get(name, ())) == 1 else name


def devices_by_name(groups: list) -> dict[str, list[str]]:
    """The groups holding each device name, of groups as dicts or Groups."""
    where: dict[str, list[str]] = {}
    for g in groups:
        g = g if isinstance(g, dict) else g.model_dump()
        for d in g.get("devices", []):
            where.setdefault(d, []).append(g["name"])
    return where


class Server(Target):
    kind: ClassVar[str] = "server"
    # Its [[group]]: unset, the roster's only one. Its cdn_hosts are its CDNs' (Network.cdns).
    group: GroupName | None = None


class Relay(Target):
    kind: ClassVar[str] = "relay"
    name: RelayName
    # The name its devices' links show (r1 in r1 · reality), its own name
    # parameter, which the servers derive its id from: sent in its document,
    # and in the servers' lines for it, once a rename set it. None: the one
    # its install gave it, its roster name then, as its facts say.
    link_name: RelayName | None = None
    # The groups whose devices it carries, each to that group's servers:
    # unset, every group.
    groups: list[GroupName] | None = None
    # How it reaches the servers: REALITY, or XHTTP with REALITY where a
    # group's servers serve it (their xhttp-reality profile).
    server_link: Literal["reality", "xhttp-reality"] = "xhttp-reality"
    # The groups a cover app's tunnel_host goes through, to whichever answers
    # first, falling back to the first listed; unset, its first group. A
    # roster before 0.24 names one group, a string, read as a list of one.
    tunnel_group: Annotated[list[GroupName] | None,
                            BeforeValidator(lambda v: [g for g in v.split(",") if g] or None if isinstance(v, str) else v)] = None
    # A spare: installed, given its document and watched by its canaries like
    # any relay, but kept out of what devices get until a burnt relay's place
    # needs it (health.spares).
    spare: bool = False
    # Fetch its documents and publish its row, facts and backups through its
    # own tunnel (core.join._tunnel), so the store sees its servers' exits:
    # set by its Take over again while it has a live group, and undone by one
    # without (every server it knows down), so it is never left unable to
    # fetch the document that would name new ones.
    sync_tunnel: bool = False
    # Standby: in what devices get, but last, unchecked, and used only once
    # every other link fails (standby in the servers' relay_flags): true in
    # every group it serves, or in those listed alone.
    standby: bool | list[GroupName] = False
    # The operator's own off= and split in the servers' relay_flags, beside
    # what its canaries find (health.blocked, health.splits): a relay no
    # canary watches keeps them, as the manager writes relay_flags whole.
    off: list[OffPath] = []
    split: bool = False
    # Its own ipv6, in place of the roster's.
    ipv6: Literal["allow", "block"] | None = None
    # Other relays this one goes through instead of the servers (its via):
    # they let it in by its id on each group, and the servers never see its
    # address. Each serves every group this one does.
    via: list[Name] = []
    # How it reaches them: REALITY, or XHTTP through their own sites.
    via_link: Literal["reality", "xhttp"] = "reality"
    # The TLS client hello the xhttp via leg shows: a browser, or none for
    # Xray's own Go TLS stack (server-shaped). Only affects via_link="xhttp".
    via_fingerprint: Literal[
        "chrome", "firefox", "safari", "edge", "ios", "android", "random", "none"
    ] = "chrome"
    # Whether devices reach it through its CDNs alone (cdn-only in the
    # servers' line for it): None leaves its own cdn_only, as its facts say.
    cdn_only: bool | None = None


class CdnHost(Strict):
    """One name devices dial a CDN at; for a door, the path a shared name
    carries (often a gateway's token, which the servers' relays secret alone
    carries, never Apply's lines); the XHTTP extra the CDN asks for (the
    servers' cdn_extra, by its host)."""
    host: CdnHostName
    path: GatewayPath | None = None
    extra: dict[str, Any] | None = None


class Cdn(Strict):
    """A CDN in front of a relay or server: one account's resource and the
    names it gives (hosts). site: it fetches the machine's own site over
    HTTPS; door: a relay's http-origin door in plain HTTP. The manager tells
    devices of it (core.cdns): a relay's line on its servers, a server's
    cdn_hosts, the canaries' lines and the pools. A relay of 0.28 and later
    takes its SNI names (cdn_hosts) from its HTTPS CDNs too, and its door's
    edge addresses (http_origin_from) from its doors' edges. The machine keeps
    its door's profile and port, its domain and its certificates. Paused: off devices' links (off=cdn:<host>) and still checked. Its name,
    set, goes into devices' link titles (cdn_names, servers of 0.28 and later)."""
    name: CdnName | None = None
    kind: Literal["site", "door"]
    # The relay or server it is in front of.
    of: Name
    hosts: list[CdnHost] = []
    paused: bool = False
    # A door's edge addresses: the CDN's gateways, which its relay's door
    # answers (http_origin_from, relays of 0.28 and later), as the CDN lists
    # them; any, every address. None leaves the relay's own.
    edges: Annotated[list[Edge], Field(min_length=1)] | Literal["any"] | None = None


class Canary(Machine):
    """A device of every group it checks a server or relay in (targets_of),
    by an id of its own in each."""
    kind: ClassVar[str] = "canary"
    # The servers and relays it watches; a bare name, as before 0.24, is one.
    watches: Annotated[list[Name], BeforeValidator(lambda v: [v] if isinstance(v, str) else v), Field(min_length=1)]
    # The device pools whose network it speaks for: a relay their canaries
    # find burnt, while it is not burnt for every canary, leaves those pools'
    # devices alone (health.pooled). Empty: every device, as before.
    pools: list[Name] = []
    release: Release | None = None


class Client(Machine):
    kind: ClassVar[str] = "client"
    # The device it follows, <name>@<group>.
    device: str


class Utility(Machine):
    """dotdash-utils' acme-dns, which answers the DNS-01 checks of the
    servers' and relays' wildcard certificates (cert_issuer=acme-dns). Its
    document carries the token its /register takes from the manager
    (keys.fill), and its release."""
    kind: ClassVar[str] = "utility"
    release: Release | None = None


class App(Machine):
    """A dotdash-utils cover app on a server or relay (host), which its site
    serves past its own files: followed as a machine of its own, on its own
    channel, under its host's folder on the target and with its host's
    credential, and shown inside its host alone. Its document carries its
    release alone: dotdash-utils' cover apps manage no name yet."""
    kind: ClassVar[str] = "app"
    product: Literal[COVER_APPS]
    host: Name
    release: Release | None = None


def line(m: Machine) -> str:
    """m's bundle, as PRODUCTS, IMAGES and the scripts key it: its kind, or a
    cover app's product."""
    return m.product if isinstance(m, App) else m.kind


def app_name(host: str, product: str) -> str:
    """A cover app's roster name, which nothing shows: its host's, cut to
    fit, and its product."""
    return f"{host[:32 - len(product) - 1]}-{product}"


class Network(Strict):
    subscription: bool = False
    ipv6: Literal["allow", "block"] = "allow"
    # None leaves each server's own setting: a server released before direct refuses it.
    direct: bool | None = None
    # How often devices fetch their subscription again, in hours: every
    # server's subscription_refresh. None leaves each server's own: one
    # released before it refuses it.
    subscription_refresh: Annotated[int, Field(ge=1, le=24)] | None = None
    # Every server's, relay's and canary's release held where it is, whatever
    # each one's own release says.
    hold_updates: bool = False
    # Each kind's release, for every machine of it whose own release is
    # None: hold, or a version each installs once its channel offers it, then
    # stays on. None: each one's update timer decides.
    server_release: Release | None = None
    relay_release: Release | None = None
    canary_release: Release | None = None
    # acme-dns's, and every cover app's (App), as the others'.
    utility_release: Release | None = None
    app_release: Release | None = None
    # The kinds whose release goes through the manager (app.through): it
    # names each new release their channel offers as the kind's release.
    through: list[Literal["server", "relay", "canary", "utility", "app"]] = []
    # The kinds whose release Update now named once, the channel's newest on
    # a Nightly line: the manager sets it back to None once every machine
    # of the kind runs it (app.through.settle). Any other named release stays.
    once: list[Literal["server", "relay", "canary", "utility", "app"]] = []
    group: list[Group] = []
    # Devices that get no CDN link: "desktop" after their names in vless_clients.
    desktops: list[str] = []
    # The XHTTP extra a CDN or gateway in front asks for, by its host: every
    # server's cdn_extra. None leaves each server's own: one released before
    # cdn_extra refuses it.
    cdn_extra: dict[Host, dict[str, Any]] | None = None
    pools: dict[Name, list[Member]] = {}
    # The CDNs in front of relays and servers, by id: what devices are told
    # of them (core.cdns). A host a relay's facts report that no CDN holds
    # goes to devices as the relay says, its extra in cdn_extra above.
    cdns: dict[CdnId, Cdn] = {}
    server: list[Server] = []
    relay: list[Relay] = []
    canary: list[Canary] = []
    client: list[Client] = []
    utility: list[Utility] = []
    app: list[App] = []

    @property
    def machines(self) -> list[Machine]:
        return [*self.server, *self.relay, *self.canary, *self.client, *self.utility, *self.app]

    @property
    def devices(self) -> list[str]:
        """Every group's devices, as device() names them."""
        return [device(d, g.name) for g in self.group for d in g.devices]

    def find(self, name: str) -> Machine | None:
        return next((m for m in self.machines if m.name == name), None)

    def group_of(self, m: Server | str) -> str:
        """The group of a server or a device (<name>@<group>)."""
        if isinstance(m, str):
            return m.rpartition("@")[2]
        return m.group or self.group[0].name

    def targets_of(self, c: Canary) -> list[tuple[str, str]]:
        """What a canary checks, as (machine, group), in the order it watches
        them: a server in its group, a relay in every group it serves that has
        a server, as one of that group's devices. A group with no server would
        carry it nowhere, and burn the relay."""
        return [(name, g) for name in c.watches for m in [self.find(name)]
                for g in ([self.group_of(m)] if isinstance(m, Server) else
                          [g for g in self.groups_of(m) if self.servers_of(g)])]

    def groups_of(self, r: Relay) -> list[str]:
        return r.groups if r.groups is not None else [g.name for g in self.group]

    def direct_of(self, group: str) -> bool | None:
        """Its servers' direct: the group's own, or the network's."""
        own = next(g.direct for g in self.group if g.name == group)
        return self.direct if own is None else own

    @staticmethod
    def standby_in(r: Relay, group: str) -> bool:
        return r.standby is True or (isinstance(r.standby, list) and group in r.standby)

    def servers_of(self, group: str) -> list[Server]:
        return [s for s in self.server if self.group_of(s) == group]

    def clients_of(self, group: str) -> list[tuple[str, str]]:
        """Who a group's servers let in by vless_clients, each through its own
        id: its devices and the canaries checking a machine in it, each as
        vless_clients names it and as the state's ids do (<name>@<group>,
        canary-<name>@<group>). Relays come in by ids the servers derive
        (relay_seed), and go in no one's vless_clients."""
        devices = next(g.devices for g in self.group if g.name == group)
        return [*((d, device(d, group)) for d in devices),
                *((f"canary-{c.name}", device(f"canary-{c.name}", group)) for c in self.canary
                  if group in (g for _, g in self.targets_of(c)))]

    @field_validator("desktops", "pools", "client", mode="before")
    @classmethod
    def _qualified(cls, value: Any, info: ValidationInfo) -> Any:
        """Desktops, pools and clients naming a device by its bare name, as
        before 0.23, name it <name>@<group> where one group alone holds it.
        By field, after group: a model's before validator would read the rest
        as Python, where strict takes no date as its ISO string."""
        where = devices_by_name(info.data.get("group", []))
        q = lambda name: qualify(where, name) if isinstance(name, str) else name
        if isinstance(value, list) and info.field_name == "desktops":
            return [q(d) for d in value]
        if isinstance(value, dict):
            return {p: [q(m) for m in ms] if isinstance(ms, list) else ms for p, ms in value.items()}
        if isinstance(value, list):
            return [{**c, "device": q(c.get("device"))} if isinstance(c, dict) else c for c in value]
        return value

    @model_validator(mode="after")
    def _references(self) -> "Network":
        names: set[str] = set()
        ids: dict[str, str] = {}
        for m in self.machines:
            if m.name in names:
                raise ValueError(f"[[{m.kind}]] name {m.name!r} is taken")
            # Its prefix on the target would be the manager's snapshots' (core.join.home).
            if "manager" in (m.name, m.folder):
                raise ValueError("no machine may be named manager: the target's backups/manager/ is the manager's own")
            names.add(m.name)
            # Two machines on one installation would republish each other's
            # document on every sync.
            if m.id and m.id in ids:
                raise ValueError(f"{m.name} has the installation id of {ids[m.id]}")
            if m.id:
                ids[m.id] = m.name
        # Two machines in one folder would read each other's facts and take
        # each other's documents; a cover app is in its host's, as its own
        # product (App).
        folders: dict[str, str] = {}
        for m in self.machines:
            if isinstance(m, App):
                continue
            if (other := folders.setdefault(m.folder or m.name, m.name)) != m.name:
                raise ValueError(f"{m.name} would share {other}'s folder on the target, backups/{m.folder or m.name}/: "
                                 "name it otherwise")
        shown = Counter(r.link_name.lower() for r in self.relay if r.link_name)
        if twice := sorted(n for n, k in shown.items() if k > 1):
            raise ValueError(f"two relays show {twice[0]} in their devices' links, which the servers refuse")
        groups = [g.name for g in self.group]
        if len(set(groups)) < len(groups):
            raise ValueError("two [[group]]s have one name")
        # A name twice in one group would be one line twice in vless_clients;
        # in two groups, two devices, each with its own id.
        for g in self.group:
            for d in g.devices:
                if d in names or d.startswith(("relay-", "canary-")):
                    raise ValueError(f"device {d!r} is a machine's name, or starts as the manager's own (relay-, canary-)")
            if len(set(g.devices)) < len(g.devices):
                raise ValueError(f"group {g.name} lists a device twice")
        for s in self.server:
            if s.group is None and len(groups) != 1:
                raise ValueError(f"server {s.name} names no group, and the roster has {len(groups)}: give it group = ...")
            if s.group is not None and s.group not in groups:
                raise ValueError(f"server {s.name} is in group {s.group!r}, which no [[group]] names")
        relays = {r.name: r for r in self.relay}
        for r in self.relay:
            if not self.groups_of(r) or any(g not in groups for g in self.groups_of(r)):
                raise ValueError(f"relay {r.name} serves {self.groups_of(r)}: name one [[group]] at least, and only those")
            if isinstance(r.standby, list) and (stray := [g for g in r.standby if g not in self.groups_of(r)]):
                raise ValueError(f"relay {r.name} is standby in {', '.join(stray)}, a group it doesn't serve")
            if stray := [g for g in r.tunnel_group or [] if g not in self.groups_of(r)]:
                raise ValueError(f"relay {r.name} has tunnel_group {', '.join(stray)}, a group it doesn't serve")
            if r.tunnel_group and len(set(r.tunnel_group)) < len(r.tunnel_group):
                raise ValueError(f"relay {r.name} names a group twice in tunnel_group")
            for v in r.via:
                if v not in relays or v == r.name:
                    raise ValueError(f"relay {r.name} goes via {v!r}, which is no other relay here")
                # The relay it goes through lets it in by its id on each
                # group, which only a group that relay serves gives it.
                if lacking := [g for g in self.groups_of(r) if g not in self.groups_of(relays[v])]:
                    raise ValueError(f"relay {r.name} goes via {v}, which doesn't serve {', '.join(lacking)}")
            # Following via from here must end at relays that go to the servers.
            seen, todo = {r.name}, list(r.via)
            while todo:
                v = todo.pop()
                if v == r.name:
                    raise ValueError(f"relay {r.name} goes via a loop back to itself")
                if v not in seen:
                    seen.add(v)
                    todo.extend(relays[v].via)
        targets = {m.name for m in [*self.server, *self.relay]}
        for c in self.canary:
            # Itself too: a canary's name is no server's or relay's.
            if bad := [w for w in c.watches if w not in targets]:
                raise ValueError(f"canary {c.name} watches {bad[0]!r}, which is no server or relay here")
            if twice := [w for w in c.watches if c.watches.count(w) > 1]:
                raise ValueError(f"canary {c.name} watches {twice[0]} twice")
            # The xray image's $canary refuses a targets secret of more lines.
            if len(self.targets_of(c)) > 50:
                raise ValueError(f"canary {c.name} checks {len(self.targets_of(c))} targets, of 50 at most: watch fewer")
            if bad := [p for p in c.pools if p not in self.pools]:
                raise ValueError(f"canary {c.name} speaks for pool {bad[0]!r}, which is no pool here")
            # held is where render keeps the hosts it hides from some pools
            # (render.kept_pools): a roster's own pool of that name is one
            # more pool that keeps getting them, so none can be hidden from it.
            if "held" in c.pools:
                raise ValueError(f"canary {c.name} speaks for pool held, whose name the manager's own pool of hidden "
                                 "hosts takes: rename the pool")
        held: dict[str, str] = {}
        named: dict[str, str] = {}
        for i, c in self.cdns.items():
            # By its name: its id is never shown.
            label = f"CDN {c.name}" if c.name else f"an unnamed CDN of {c.of}"
            m = self.find(c.of)
            if not isinstance(m, Relay if c.kind == "door" else (Server, Relay)):
                raise ValueError(f"{label} is in front of {c.of!r}, which is no "
                                 f"{'relay' if c.kind == 'door' else 'relay or server'} here: move or delete the CDN first")
            if c.edges is not None and c.kind != "door":
                raise ValueError(f"{label} has edge addresses, which only a door's relay answers")
            if c.kind == "site" and not c.hosts:
                raise ValueError(f"{label} has no host: an HTTPS one needs one at least")
            if c.name and named.setdefault(c.name.lower(), i) != i:
                raise ValueError(f"two CDNs are named {c.name}, which devices' links would show alike")
            for h in c.hosts:
                if h.path and c.kind != "door":
                    raise ValueError(f"{label}: {h.host} has a path, which only a door's names take")
                if (other := held.setdefault(h.host.lower(), i)) != i:
                    raise ValueError(f"{h.host} is in front of {self.cdns[other].of} already: a host is one CDN's")
        for p, ms in self.pools.items():
            if bad := [m for m in ms if m.startswith("cdn_") and m not in self.cdns]:
                raise ValueError(f"pool {p} names {bad[0]}, which is no CDN here")
        for d in self.desktops:
            if d not in self.devices:
                raise ValueError(f"desktop {d!r} is not in a group's devices")
        for c in self.client:
            if c.device not in self.devices:
                raise ValueError(f"client {c.name} follows device {c.device!r}, which no group's devices list")
            if not self.subscription:
                raise ValueError("client machines follow a subscription: set subscription = true")
        # Every certificate's registration is on the one acme-dns.
        if len(self.utility) > 1:
            raise ValueError(f"{self.utility[1].name} would be a second acme-dns: the network has one")
        # A cover app is its host's: a server or relay here, two at most (the
        # one serving, and the one a swap brings), each a product once.
        hosts = {m.name: m for m in [*self.server, *self.relay]}
        for a in self.app:
            if a.host not in hosts:
                raise ValueError(f"cover app {a.product} is on {a.host}, which is no server or relay here")
            if a.folder != (hosts[a.host].folder or a.host):
                raise ValueError(f"cover app {a.product} on {a.host} is not in {a.host}'s folder on the target")
        on = Counter(a.host for a in self.app)
        if crowded := next((h for h, n in on.items() if n > 2), None):
            raise ValueError(f"{crowded} would run three cover apps: two at most, while one takes over from the other")
        if twice := next((k for k, n in Counter((a.host, a.product) for a in self.app).items() if n > 1), None):
            raise ValueError(f"{twice[0]} would run {twice[1]} twice")
        return self


def loads(text: str, origin: str = "roster") -> Network:
    """A roster written as TOML, as the tests and fixtures write one; one
    from before 0.28 with CDNs (cdns.upgrade), its relays' kinds unknown."""
    from .cdns import upgrade

    try:
        return Network.model_validate(upgrade(tomllib.loads(text), {}))
    except tomllib.TOMLDecodeError as e:
        raise Refused(f"{origin}: {e}") from None
    except ValidationError as e:
        raise Refused(f"{origin}: " + "; ".join(_say(err) for err in e.errors())) from None


def _say(err) -> str:
    where = ".".join(str(part) for part in err["loc"])
    what = str(err["ctx"]["error"]) if "error" in err.get("ctx", {}) else err["msg"]
    return f"{where}: {what}" if where else what
