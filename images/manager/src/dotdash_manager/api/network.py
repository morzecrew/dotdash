"""The network's routes: the bucket and the authority, the machines and their
health and history, the topology, the draft's settings, groups, devices and pools, a
device's links, Apply and Publish, a rollout's waves, a round of observing on
demand, the snapshots, the mirror, Telegram alerts and the recovery kit.

The Gate (api.app) answers 503 for them until the manager is unlocked, and each
needs a session (api.auth). Showing a device's links, publishing, moving a
rollout on or stopping it, making a recovery kit and changing the bucket, the
mirror, the alerts or the authority also need a sign-in in the last 10 minutes
(require_recent_auth). Edits go to the draft, which nothing renders out until
Publish.
"""

import asyncio
import io
import re
import time
from collections.abc import Callable
from typing import Annotated, Any, Literal

import segno
from fastapi import APIRouter, Depends, Query, Request
from forze.base.exceptions import exc
from pydantic import BaseModel, Field, model_validator

from .. import Refused
from ..adapters import age, telegram
from ..adapters.age import RECIPIENT
from ..adapters.history import DAY, HOUR, HOURS, RAW
from ..adapters.morzer import Authority
from ..app import acme, activity, apply, checks, diagnostics, draft, hint, through, views
from ..app.aggregate import CHAT, CLEANIP_KEY, IPAPI_KEY, PARENT, RESOLVER, TOKEN, Activity, Aggregate, Deployment, Dismissal, Registration, Rollout
from ..core import join, keys
from ..core.roster import device
from ..app.apply import Preview, Sent
from ..app.backups import Outcome, reason, taken
from ..app.cleanip import IpsView
from ..app.observe import when
from .auth import require_recent_auth

router = APIRouter(prefix="/api")
recent = [Depends(require_recent_auth)]
Hex64 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


def network_of(request: Request) -> Aggregate:
    return request.app.state.vault.network


async def edit(request: Request, change: Callable[[Aggregate], bool]) -> Aggregate:
    """One change to the network, kept sealed when it changed anything."""
    vault = request.app.state.vault
    async with vault.changes:
        if change(vault.network):
            await vault.save()
    return vault.network


class Bucket(BaseModel):
    # Where documents go and facts come back: s3://<bucket>/<prefix>, or file:// for a directory.
    target: Annotated[str, Field(pattern=r"^[a-z0-9]+://\S+$", max_length=1024)]
    # The manager's credential document for it (morzer's): unset keeps the
    # one set before, "" drops it. Never shown.
    credentials: Annotated[str, Field(max_length=16384)] | None = None


class BucketTest(BaseModel):
    ok: bool
    said: str


class NewAuthority(BaseModel):
    """Both pasted, as files hold them, or neither, to have them made here."""
    # A minisign secret key without a password, both its lines.
    key: Annotated[str, Field(max_length=4096)] | None = None
    # An age identity, AGE-SECRET-KEY-PQ-1… or AGE-SECRET-KEY-1…
    identity: Annotated[str, Field(max_length=4096)] | None = None

    @model_validator(mode="after")
    def _both(self) -> "NewAuthority":
        if (self.key is None) != (self.identity is None):
            raise ValueError("paste the key and the identity both, or neither to have them made")
        return self


def joined(net: Aggregate) -> list[str]:
    return [m.name for m in net.machines() if m.joined]


@router.get("/network/authority")
def get_authority(request: Request) -> views.AuthorityView:
    """The target, and the public halves every machine follows by."""
    return views.authority(network_of(request))


@router.put("/network/bucket", dependencies=recent)
async def set_bucket(body: Bucket, request: Request) -> views.AuthorityView:
    """The target and the manager's credential for it. The target stays once
    a machine follows it."""
    def change(net: Aggregate) -> bool:
        a = net.authority or Authority()
        if (on := joined(net)) and a.target != body.target:
            raise exc.conflict(f"{', '.join(on)} follow {a.target}: release them first", code="manager.joined")
        creds = a.credentials if body.credentials is None else body.credentials or None
        net.authority = a.model_copy(update={"target": body.target, "credentials": creds})
        return net.authority != a

    return views.authority(await edit(request, change))


@router.post("/network/bucket/test")
async def check_bucket(request: Request) -> BucketTest:
    """morzer fleet ls against the target, with the manager's credential."""
    net = network_of(request)
    if net.authority is None or net.authority.target is None:
        raise exc.conflict("No bucket set up yet", code="manager.no_authority")
    ok, said = await asyncio.to_thread(request.app.state.observer.morzer(net.authority, []).reach)
    return BucketTest(ok=ok, said=said)


@router.post("/network/authority", dependencies=recent)
async def make_authority(body: NewAuthority, request: Request) -> views.AuthorityView:
    """The authority's minisign key, which signs every document, and its age
    identity, which facts are encrypted to: made here, or pasted. Each
    machine pins them once it joins, so they stay then."""
    try:
        key, public = (body.key, keys.signing_public(body.key)) if body.key else keys.signing_key()
        identity, recipient = ((body.identity.strip(), await asyncio.to_thread(age.recipient, body.identity.strip()))
                               if body.identity else await asyncio.to_thread(age.keygen))
    except (Refused, age.Failed) as e:
        raise exc.validation(f"No authority made: {e}", code="manager.authority") from None

    def change(net: Aggregate) -> bool:
        a = net.authority or Authority()
        if (on := joined(net)) and (a.public, a.recipient) != (public, recipient):
            raise exc.conflict(f"{', '.join(on)} follow the authority made before: release them first",
                               code="manager.joined")
        net.authority = a.model_copy(update={"key": key, "identity": identity, "public": public,
                                             "recipient": recipient})
        return net.authority != a

    return views.authority(await edit(request, change))


def machine_views(request: Request, shares: views.Shares | None = None) -> list[views.MachineView]:
    """Every machine, with its staged release's rollback safety and its update
    ticket; and its share through (views.through), given shares."""
    return views.machines(network_of(request), request.app.state.releases.known, request.app.state.tickets.updates(),
                          shares, request.app.state.ips.checks, request.app.state.ipapi.checks)


@router.get("/machines")
async def list_machines(request: Request) -> list[views.MachineView]:
    """Every machine, a server's, relay's and canary's share through over the
    last day and by the hour: one read of the history, as /api/cdns."""
    end = int(time.time())
    got = await request.app.state.vault.history.series(views.through_name(former(network_of(request))),
                                                       end - DAY, end, HOUR)
    return machine_views(request, views.through(got, end - DAY, end))


@router.get("/machines/{name}")
def get_machine(name: str, request: Request) -> views.MachineView:
    found = next((m for m in machine_views(request) if m.name == name), None)
    if found is None:
        raise exc.not_found(f"No machine {name}", code="manager.no_machine")
    return found


# A history's steps: the least one keeping a span to HISTORY_POINTS.
STEPS = (60, 300, 600, 900, 1800, HOUR, 2 * HOUR, 6 * HOUR, 12 * HOUR, DAY)
HISTORY_POINTS = 300


@router.get("/history")
async def get_history(
        request: Request,
        machine: Annotated[str, Query(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")],
        group: Annotated[str | None, Query(pattern=r"^[a-z][a-z0-9]{0,15}$")] = None,
        canary: Annotated[str | None, Query(pattern=r"^[a-z0-9][a-z0-9-]{0,31}$")] = None,
        span: Annotated[int, Query(ge=HOUR, le=HOURS)] = DAY,
        step: Annotated[int | None, Query(ge=60, le=DAY)] = None) -> views.HistoryView:
    """A machine's history over the last span seconds, by step (by default the
    least of STEPS that keeps HISTORY_POINTS): its paths, CDNs and legs in one
    group alone, given group, and as one canary read them, given canary;
    with what was kept under its former names, and a canary's. Past the raw
    week, steps are an hour at least."""
    net = network_of(request)
    got = await history(request, views.history_name(machine, group, canary, former(net)), span, step)
    return got.model_copy(update={"renames": views.renames(net.observed.former, net.observed.former_at).get(machine, [])})


@router.get("/machines/{name}/latency")
async def machine_latency(
        name: str, request: Request,
        target: Annotated[str, Query(pattern=r"^[a-z0-9][a-z0-9-]{0,31}@[a-z][a-z0-9]{0,15}$")],
        path: Annotated[str, Query(pattern=r"^[a-z0-9-]{1,32}$")]) -> views.LatencyView:
    """Where the time goes on one path canary name read through target
    (<machine>@<group>), split by the legs it crossed (core.latency), with
    each figure's last day by the hour, on the same steps."""
    net = network_of(request)
    got = views.latency(net, name, target, path)
    if got is None:
        raise exc.not_found(f"{name} read no latency through {target} on {path}", code="manager.no_reading")
    v, tags = got
    named = views.latency_name(v, tags, former(net))
    h = await history(request, named, DAY, HOUR)
    steps = -(-(h.end - h.start) // h.step)

    def along(points: list[views.HistoryPoint]) -> list[float | None]:
        out: list[float | None] = [None] * steps
        for p in points:
            if 0 <= (i := (p.at - h.start) // h.step) < steps:
                out[i] = round(p.p50, 1)
        return out

    series = {n: along(ps) for n, ps in h.series.items() if n != "line"}
    rt, up, hop = series.get("latency"), series.get("upstream"), series.get("hop")

    def left(of: list[float | None], *by: list[float | None]) -> list[float | None]:
        """Step by step, what the others leave of the round trip."""
        return [None if None in xs else max(0.0, round(xs[0] - sum(xs[1:]), 1)) for xs in zip(of, *by)]

    # The derived part, step by step as it is now: the leg what the hop and the line leave, else the hop the line.
    if rt and up and v.leg and hop:
        series["leg"] = left(rt, hop, up)
    elif rt and up and v.hop and v.hop.how == "derived":
        series["hop"] = left(rt, up)
    since = None
    if "line_down" in v.why and v.line:
        # The first minute of the run of minutes, up to now, the line read down in.
        end = int(time.time())
        got = await request.app.state.vault.history.series(lambda k: "line" if named(k) == "line" else None,
                                                           end - DAY, end, 60)
        for b in reversed(got.get("line", [])):
            if b.mean > 0:
                break
            since = b.at
    return v.model_copy(update={"start": h.start, "step": h.step, "series": series, "down_since": since})


def former(net: Aggregate) -> dict[str, str]:
    """Observed.former, but the names a machine has now."""
    # ponytail: a former name another machine took since (any but the first, its folder's, which stays taken)
    # reads as that one's, with the points from before the rename; series keyed by installation id would tell
    # them apart, at the cost of a history start-over.
    taken = {m.name for m in net.machines()}
    return {old: now for old, now in net.observed.former.items() if old not in taken}


async def history(request: Request, name: Callable[[str], str | None], span: int, step: int | None) -> views.HistoryView:
    """The series name gives the history's keys over the last span seconds,
    by step (by default the least of STEPS that keeps HISTORY_POINTS); past
    the raw week, steps are an hour at least."""
    least = HOUR if span > RAW else 60
    step = step or next(s for s in STEPS if s >= least and span <= s * HISTORY_POINTS)
    if step < least or span > step * HISTORY_POINTS:
        raise exc.validation(f"A step of {step} s over {span} s: at least {least} s, and {HISTORY_POINTS} steps at most",
                             code="manager.invalid")
    end = int(time.time())
    start = (end - span) // step * step
    got = await request.app.state.vault.history.series(name, start, end, step)
    return views.HistoryView(start=start, end=end, step=step,
                             series={n: [views.HistoryPoint(**b._asdict()) for b in bs] for n, bs in got.items()})


@router.get("/history/fleet")
async def get_fleet_history(request: Request,
                            span: Annotated[int, Query(ge=HOUR, le=30 * DAY)] = DAY) -> views.FleetHistory:
    """Every canary's path readings across the network over the last span
    seconds, by a step of a whole hour or more (about 24 of them), and the
    span before it, for the delta, with the bytes the servers' devices
    moved: what the Overview's trends draw."""
    step = max(HOUR, span // 24 // HOUR * HOUR)
    span = -(-span // step) * step
    end = int(time.time())
    top = -(-end // step) * step
    cut = top - span
    net = network_of(request)
    servers = {s.name for c in (net.live, net.draft) for s in c.roster.server}
    # A former name another machine has now counts as that one's, as on its page.
    taken = {m.name for c in (net.live, net.draft) for m in c.roster.machines}
    servers |= {was for was, now in net.observed.former.items() if now in servers and was not in taken}
    got = await request.app.state.vault.history.series(views.fleet_namer(servers), cut - (top - cut), end, step)
    halves = {n: ([views.HistoryPoint(**b._asdict()) for b in bs if b.at >= cut],
                  [views.HistoryPoint(**b._asdict()) for b in bs if b.at < cut]) for n, bs in got.items()}
    (success, was), (latency, then) = halves.get("success", ([], [])), halves.get("latency", ([], []))
    traffic, moved = halves.get("traffic", ([], []))
    return views.FleetHistory(span=span, step=step, start=cut, end=end, success=success, latency=latency,
                              traffic=traffic, now=views.period(success, latency, traffic),
                              before=views.period(was, then, moved))


@router.get("/activity")
def get_activity(request: Request) -> list[Activity]:
    """The activity log, newest first: deployments, snapshots and Verifies,
    renames and checks changing state, of the last 30 days (app.activity)."""
    net = network_of(request)
    return activity.timeline(net.observed, net.machines(), int(time.time()))


@router.get("/topology")
def get_topology(request: Request) -> views.Topology:
    return views.topology(network_of(request), request.app.state.ips.checks, request.app.state.ipapi.checks)


def network_view(request: Request) -> views.NetworkView:
    return views.network(network_of(request), request.app.state.releases.channels)


@router.get("/network")
def get_network(request: Request) -> views.NetworkView:
    return network_view(request)


@router.put("/network")
async def put_network(body: views.NetworkEdit, request: Request) -> views.NetworkView:
    """The shared settings to the draft; auto_apply, valid_days, observe_every,
    update_minutes, slow_ms and cdn_through (unset keeps either) at once. A
    line going through the manager with no release named names the one its
    machines run (through.running), so their update timers stop at Publish."""
    def change(net: Aggregate) -> bool:
        shared = body.model_dump(include=set(views.Shared.model_fields))
        for kind in set(body.through) - set(net.draft.roster.through):
            if shared[f"{kind}_release"] is None:
                shared[f"{kind}_release"] = through.running(net, kind, request.app.state.releases.channels)
        edited = draft.set_shared(net, shared)
        settings = net.settings.model_copy(update={"auto_apply": body.auto_apply, "valid_days": body.valid_days,
                                                   "observe_every": body.observe_every,
                                                   "update_minutes": body.update_minutes,
                                                   "slow_ms": body.slow_ms or net.settings.slow_ms,
                                                   "cdn_through": body.cdn_through or net.settings.cdn_through})
        edited, net.settings = edited or settings != net.settings, settings
        return edited

    await edit(request, change)
    return network_view(request)


class NewGroup(BaseModel):
    name: str = Field(max_length=16)


@router.get("/groups")
def list_groups(request: Request) -> list[views.GroupView]:
    return views.groups(network_of(request))


@router.post("/groups", status_code=201)
async def add_group(body: NewGroup, request: Request) -> views.GroupView:
    """A server group, with its keys made at once."""
    net = await edit(request, lambda n: draft.add_group(n, body.name))
    return next(g for g in views.groups(net) if g.name == body.name)


class GroupEdit(BaseModel):
    # Its servers' direct, in place of the network's; null: the network's.
    direct: bool | None = None


@router.patch("/groups/{name}")
async def edit_group(name: str, body: GroupEdit, request: Request) -> views.GroupView:
    net = await edit(request, lambda n: draft.edit_group(n, name, body.direct))
    return next(g for g in views.groups(net) if g.name == name)


@router.delete("/groups/{name}", status_code=204)
async def remove_group(name: str, request: Request) -> None:
    await edit(request, lambda n: draft.remove_group(n, name))


class NewDevice(BaseModel):
    name: str = Field(max_length=32)
    # Unset: the only group.
    group: str | None = None
    desktop: bool = False
    # The pools it is in.
    pools: list[str] = []


class DeviceEdit(BaseModel):
    # The group it moves to, where it is <name>@<group> and keeps its id, but
    # gets new links and a new subscription URL.
    group: str | None = None
    desktop: bool | None = None
    # Pools it joins, and pools it leaves.
    join: list[str] = []
    leave: list[str] = []


class DevicesEdit(DeviceEdit):
    """One edit to several devices (<name>@<group>), made to every one or refused whole."""
    devices: list[str] = Field(min_length=1)


class Devices(BaseModel):
    # Each <name>@<group>.
    devices: list[str] = Field(min_length=1)


def found(net: Aggregate, wanted: list[str], group: str | None = None) -> list[views.DeviceView]:
    """The devices, by <name>@<group>, as they are after an edit that moved
    them to group, if it did."""
    after = [k if group is None else device(k.rpartition("@")[0], group) for k in wanted]
    return [d for d in views.devices(net) if d.id in after]


@router.get("/devices")
def list_devices(request: Request) -> list[views.DeviceView]:
    return views.devices(network_of(request))


@router.post("/devices", status_code=201)
async def add_device(body: NewDevice, request: Request) -> views.DeviceView:
    """A device, with its id made at once."""
    net = await edit(request, lambda n: draft.add_device(n, body.name, body.group, body.desktop, body.pools))
    return found(net, [device(body.name, body.group or net.draft.roster.group[0].name)])[0]


@router.patch("/devices")
async def edit_devices(body: DevicesEdit, request: Request) -> list[views.DeviceView]:
    """Moves devices, or puts them in pools and takes them out, in one edit."""
    net = await edit(request, lambda n: draft.edit_devices(n, body.devices, body.group, body.desktop, body.join,
                                                           body.leave))
    return found(net, body.devices, body.group)


@router.post("/devices/revoke", status_code=204)
async def revoke_devices(body: Devices, request: Request) -> None:
    """Revokes devices in one edit."""
    await edit(request, lambda n: draft.revoke_devices(n, body.devices))


@router.patch("/devices/{key}")
async def edit_device(key: str, body: DeviceEdit, request: Request) -> views.DeviceView:
    net = await edit(request, lambda n: draft.edit_devices(n, [key], body.group, body.desktop, body.join, body.leave))
    return found(net, [key], body.group)[0]


@router.delete("/devices/{key}", status_code=204)
async def revoke_device(key: str, request: Request) -> None:
    await edit(request, lambda n: draft.revoke_devices(n, [key]))


@router.post("/devices/{key}/keep")
async def keep_device(key: str, request: Request) -> views.DeviceView:
    """A device the draft revokes kept: back as live has it, with its id, so
    its links."""
    return found(await edit(request, lambda n: draft.keep_device(n, key)), [key])[0]


@router.post("/devices/{key}/renew")
async def renew_device(key: str, request: Request) -> views.DeviceView:
    """A new id, for a device whose link leaked."""
    return found(await edit(request, lambda n: draft.renew_device(n, key)), [key])[0]


@router.post("/devices/{key}/dismiss")
async def dismiss_device(key: str, request: Request) -> views.DeviceView:
    """A device's warnings set aside, for every operator, until they say
    anything else: a new day's traffic, a new address. Set-asides of devices
    with no warning left go with it."""
    def change(net: Aggregate) -> bool:
        if not (said := views.said_of(net, key)):
            raise exc.conflict(f"{key} has no warning to dismiss", code="manager.not_dismissable")
        net.dismissed = {**{k: d for k, d in net.dismissed.items()
                            if not k.startswith("device:") or views.said_of(net, k[len("device:"):])},
                         f"device:{key}": Dismissal(until="change", at=int(time.time()), fingerprint=views.hush(said),
                                                    release=request.app.version)}
        return True

    return found(await edit(request, change), [key])[0]


class Rename(BaseModel):
    name: str = Field(max_length=32)


@router.post("/devices/{key}/rename")
async def rename_device(key: str, body: Rename, request: Request) -> views.DeviceView:
    """Renamed in its group, keeping its id, so its links and subscription URL."""
    new = f"{body.name}@{key.rpartition('@')[2]}"
    return found(await edit(request, lambda n: draft.rename_device(n, key, body.name)), [new])[0]


class Link(BaseModel):
    url: str
    # Whether it goes through a relay, rather than to the server.
    relay: bool
    # The machine it enters: the relay's name, or the server's.
    name: str
    # Its QR code: an SVG document.
    qr: str


class Links(BaseModel):
    # <name>@<group>.
    device: str
    links: list[Link]
    # What the draft changes of the device, waiting for Publish.
    pending: str | None = None


def qr(url: str) -> str:
    out = io.BytesIO()
    # A viewBox in place of a width and height, so the page sizes it.
    segno.make(url, error="m").save(out, kind="svg", scale=4, border=2, xmldecl=False, nl=False, omitsize=True)
    return out.getvalue().decode()


@router.get("/devices/{key}/links", dependencies=recent)
def device_links(key: str, request: Request) -> Links:
    """A device's subscription URLs as live's servers serve them: its
    credentials, shown here and kept nowhere. A renamed or moved one's, by
    the key live has, until Publish."""
    net = network_of(request)
    if not (got := found(net, [key])):
        raise exc.not_found(f"No device {key}", code="manager.no_device")
    try:
        urls = apply.links(net, views.carried(net).get(key, key))
    except ValueError as e:
        raise exc.conflict(str(e), code="manager.no_links") from None
    return Links(device=key, links=[Link(url=u, relay=r, name=n, qr=qr(u)) for u, r, n in urls],
                 pending=None if got[0].state == "live" else f"{got[0].state} in the draft: Publish to change its links")


@router.get("/pools")
def get_pools(request: Request) -> dict[str, list[str]]:
    return network_of(request).draft.roster.pools


@router.put("/pools")
async def put_pools(body: dict[str, list[str]], request: Request) -> dict[str, list[str]]:
    """Every pool, member by member (devices as <name>@<group>, relay hosts and CDN hosts), to the draft."""
    return (await edit(request, lambda n: draft.set_pools(n, body))).draft.roster.pools


@router.get("/pools/hosts")
def pool_hosts(request: Request) -> list[views.PoolHost]:
    """The hosts a pool can name, as the manager knows them."""
    return views.pool_hosts(network_of(request))


@router.delete("/draft", status_code=204)
async def discard_draft(request: Request) -> None:
    """The draft back to live."""
    await edit(request, draft.discard)


Kind = Literal["server", "relay", "canary", "utility", "app"]


@router.post("/updates/{kind}/not-now")
async def not_now(kind: Kind, request: Request) -> views.NetworkView:
    """Not now: the release the manager drafted for kind back to live's in
    the draft, every other edit kept, and set aside, so it is neither drafted
    nor sent until Draft it or a newer one (app.through.set_aside). Refused
    (409 manager.nothing_drafted) when the draft names none."""
    def change(net: Aggregate) -> bool:
        if not through.set_aside(net, kind, int(time.time()), request.app.version):
            raise exc.conflict(f"The draft names no release the manager drafted for {through.NAMES[kind]}",
                               code="manager.nothing_drafted")
        return True

    await edit(request, change)
    return network_view(request)


@router.post("/updates/{kind}/draft")
async def draft_set_aside(kind: Kind, request: Request) -> views.NetworkView:
    """Draft it: the release set aside for kind named in the draft at once,
    set aside no longer (app.through.draft_it). Refused (409
    manager.nothing_set_aside) when none is, or the draft's line no longer
    goes through the manager."""
    def change(net: Aggregate) -> bool:
        if not through.draft_it(net, kind):
            raise exc.conflict(f"No release is set aside for {through.NAMES[kind]} going through the manager",
                               code="manager.nothing_set_aside")
        return True

    await edit(request, change)
    return network_view(request)


@router.get("/apply")
def get_apply(request: Request) -> Preview:
    """What Publish would send, machine by machine, nothing secret in it."""
    return apply.preview(network_of(request))[0]


class Publish(BaseModel):
    # The preview's, as GET /api/apply gave them.
    revision: int
    digest: Hex64


class PublishResult(BaseModel):
    sent: list[Sent]


@router.post("/apply", dependencies=recent)
async def publish(body: Publish, request: Request) -> PublishResult:
    """Sends exactly the preview named, and makes the draft live: refused
    (409 manager.stale) when the draft or the facts moved since."""
    return PublishResult(sent=await request.app.state.observer.publish(body.revision, body.digest))


@router.get("/rollout")
def get_rollout(request: Request) -> Rollout | None:
    """The release going out in waves, if one is (app.rollout): its waves,
    the one sent last and when, each machine's release from and to, and why
    it paused."""
    return network_of(request).observed.rollout


class Wave(BaseModel):
    # The wave the rollout stands at, as GET /api/rollout gave it.
    wave: Annotated[int, Field(ge=0)]


@router.post("/rollout/next", status_code=204, dependencies=recent)
async def rollout_next(body: Wave, request: Request) -> None:
    """Go on now: the next wave's documents at once, whatever the wave it
    stands at reads; after the last, the rollout ends. Refused (409
    manager.stale) when it moved on since."""
    await request.app.state.observer.go_on(body.wave)


@router.post("/rollout/stop", status_code=204, dependencies=recent)
async def rollout_stop(request: Request) -> None:
    """Stop: the machines it hadn't reached keep the release they had, in
    live and the draft as in their documents, and the rollout ends."""
    await request.app.state.observer.stop()


@router.post("/observe", status_code=204)
async def observe_now(request: Request) -> None:
    """Reads every machine's facts now, as a round of the loop does."""
    await request.app.state.observer.observe()


class BackupFile(BaseModel):
    name: str
    size: int
    # When it was taken, by its name, and why, as it says: publish,
    # auto-apply, daily, or asked (by hand); None, a file it doesn't read.
    at: int | None = None
    reason: str | None = None


class BackupsView(BaseModel):
    # Kept in the data directory, newest first.
    local: list[BackupFile]
    # How the last snapshot went, here, in the bucket and in the mirror; or,
    # where none went since the manager started, the newest there (Backups.recall).
    last_local: Outcome | None
    last_bucket: Outcome | None
    last_mirror: Outcome | None
    # The recovery kit's age recipient, which every snapshot carries a kit to.
    recovery: str | None
    # The second target machines' backups and snapshots also go to, and
    # whether its credential document is set. Never shown.
    mirror: str | None
    mirror_credentials: bool
    # The last Verify of the bucket's and the mirror's newest snapshot.
    verified: dict[str, Outcome] = {}


def backups_view(request: Request) -> BackupsView:
    b, s = request.app.state.backups, network_of(request).settings
    return BackupsView(local=[BackupFile(name=f.name, size=f.stat().st_size, at=taken(f.name), reason=reason(f))
                              for f in b.files()],
                       last_local=b.local, last_bucket=b.bucket, last_mirror=b.mirror, recovery=s.recovery,
                       mirror=s.mirror, mirror_credentials=s.mirror_credentials is not None,
                       verified=network_of(request).verified)


@router.get("/deployments")
def get_deployments(request: Request) -> list[Deployment]:
    """The newest documents that went out, newest first, and what became of
    each machine's (app.deployments)."""
    return network_of(request).observed.deployments[::-1]


@router.get("/backups")
def list_backups(request: Request) -> BackupsView:
    request.app.state.backups.recall()
    return backups_view(request)


@router.post("/backups")
async def take_backup(request: Request) -> BackupsView:
    """A snapshot now."""
    await request.app.state.backups.snapshot("asked")
    return backups_view(request)


def origin_of(request: Request) -> str | None:
    """The name the manager is served at beside localhost (--origin), if any."""
    return next((o for o in request.app.state.origins.values() if o.startswith("https://")), None)


def current_checks(request: Request) -> list[checks.Check]:
    """Every check (app.checks), each the operator set aside marked while that holds."""
    b, net, now, s = request.app.state.backups, network_of(request), int(time.time()), request.app.state
    return checks.mark(checks.checks(net, b.local, b.bucket, b.mirror, b.newest(), origin_of(request), now,
                                     b.unlisted, s.ips.checks, s.ipapi.checks), net.dismissed, request.app.version, now)


def drop(gone: set[str]) -> Callable[[Aggregate], bool]:
    """An edit that takes those checks' dismissals away, if any is kept."""
    def change(net: Aggregate) -> bool:
        if not gone & net.dismissed.keys():
            return False
        net.dismissed = {k: d for k, d in net.dismissed.items() if k not in gone}
        return True

    return change


@router.get("/checks")
async def get_checks(request: Request) -> list[checks.Check]:
    """The fleet's security and recovery posture, rule by rule. A check that
    passes drops its dismissal, so one that comes back later shows: the nav
    reads this each minute while the manager is open."""
    await asyncio.to_thread(request.app.state.backups.recall)
    cs = current_checks(request)
    # ponytail: pruned when read, not by the observe loop; a warning that passes and recurs while no page is
    # open stays set aside if its words are the same. Move it into the round if that matters.
    if gone := checks.passed(cs, network_of(request).dismissed):
        await edit(request, drop(gone))
    return cs


class Dismiss(BaseModel):
    # Until it says anything else; also until the manager's next release; or also for 7 days.
    until: checks.Until = "change"


@router.post("/checks/{key}/dismiss")
async def dismiss_check(key: str, body: Dismiss, request: Request) -> list[checks.Check]:
    """A warning or an unknown set aside, for every operator: a failing check
    stays until it passes (app.checks.holds)."""
    c = next((c for c in current_checks(request) if c.key == key), None)
    if c is None:
        raise exc.not_found(f"No check {key}", code="manager.no_check")
    if c.state not in ("warning", "unknown"):
        raise exc.conflict("Only a warning or an unknown can be dismissed: a failing check stays until it passes",
                           code="manager.not_dismissable")
    kept = Dismissal(until=body.until, at=int(time.time()), fingerprint=checks.fingerprint(c),
                     release=request.app.version)

    def change(net: Aggregate) -> bool:
        net.dismissed = {**net.dismissed, key: kept}
        return True

    await edit(request, change)
    return current_checks(request)


@router.delete("/checks/{key}/dismiss")
async def restore_check(key: str, request: Request) -> list[checks.Check]:
    """A check set aside shown again."""
    await edit(request, drop({key}))
    return current_checks(request)


class Diagnostics(BaseModel):
    # The report as JSON, and the same as Markdown, for an issue's text.
    report: dict[str, Any]
    markdown: str
    # Each machine's and group's real name, and its pseudonym in the report,
    # for the operator's preview: never in the report itself.
    aliases: dict[str, str]


@router.get("/diagnostics")
def get_diagnostics(request: Request) -> Diagnostics:
    """One support snapshot, machines and groups by pseudonym, every field
    allowlisted (app.diagnostics): what the operator previews, then saves."""
    net = network_of(request)
    machines = views.machines(net)
    rep = diagnostics.report(net, machines, current_checks(request), request.app.version, origin_of(request),
                             int(time.time()))
    return Diagnostics(report=rep, markdown=diagnostics.markdown(rep), aliases=diagnostics.aliases(net, machines))


@router.post("/backups/verify")
async def verify_backups(request: Request) -> BackupsView:
    """The bucket's and the mirror's newest snapshot, read back and opened."""
    await request.app.state.backups.verify()
    return backups_view(request)


class Mirror(BaseModel):
    # Another provider's or jurisdiction's s3://<bucket>/<prefix>, or file://;
    # null clears it, and its credential with it.
    target: Annotated[str, Field(pattern=r"^[a-z0-9]+://\S+$", max_length=1024)] | None
    # The credential document for it (morzer's), the manager's and every
    # machine's: unset keeps the one set before, "" drops it. Never shown.
    credentials: Annotated[str, Field(max_length=16384)] | None = None


class MirrorSet(BackupsView):
    # Where a mirror was cleared or replaced, the command that takes it off
    # each joined machine, by name: scripts add a mirror, never remove one.
    remove: dict[str, str]


@router.put("/network/mirror", dependencies=recent)
async def set_mirror(body: Mirror, request: Request) -> MirrorSet:
    """The mirror and its credential. Machines joined before take it with
    their next takeover or install script."""
    old = None

    def change(net: Aggregate) -> bool:
        nonlocal old
        s, old = net.settings, net.settings.mirror
        if body.target and net.authority and body.target.rstrip("/") == (net.authority.target or "").rstrip("/"):
            raise exc.validation("The mirror is the bucket itself: give another provider's", code="manager.invalid")
        creds = s.mirror_credentials if body.credentials is None else body.credentials or None
        net.settings = s.model_copy(update={"mirror": body.target, "mirror_credentials": creds if body.target else None})
        return net.settings != s

    net = await edit(request, change)
    gone = old if old != body.target else None
    return MirrorSet(**backups_view(request).model_dump(),
                     remove={m.name: join.unmirror(m.folder or m.name, m.kind, gone) for m in net.machines() if gone and m.joined})


@router.post("/network/mirror/test")
async def check_mirror(request: Request) -> BucketTest:
    """morzer fleet ls against the mirror, with its credential."""
    s = network_of(request).settings
    if s.mirror is None:
        raise exc.conflict("No mirror set up", code="manager.no_mirror")
    mirror = Authority(target=s.mirror, credentials=s.mirror_credentials)
    ok, said = await asyncio.to_thread(request.app.state.observer.morzer(mirror, []).reach)
    return BucketTest(ok=ok, said=said)


class AlertsView(BaseModel):
    # The chat alerts go to, and whether the bot's token is set: never shown.
    # Alerts go out with both.
    chat: str | None
    token: bool
    # The last alert sent, and the last that failed since, until a restart.
    sent: Outcome | None
    failed: Outcome | None


class Alerts(BaseModel):
    # A chat id, or @<name> of a public chat; null clears it.
    chat: Annotated[str, Field(pattern=CHAT)] | None
    # The bot's token: unset keeps the one set before, "" drops it, which
    # turns alerts off. Never shown.
    token: Annotated[str, Field(pattern=f"^$|{TOKEN}")] | None = None


def alerts_view(request: Request) -> AlertsView:
    s, observer = network_of(request).settings, request.app.state.observer
    return AlertsView(chat=s.telegram_chat, token=s.telegram_token is not None, sent=observer.alert_sent,
                      failed=observer.alert_failed)


@router.get("/alerts")
def get_alerts(request: Request) -> AlertsView:
    return alerts_view(request)


@router.put("/alerts", dependencies=recent)
async def set_alerts(body: Alerts, request: Request) -> AlertsView:
    """The chat and the bot's token Telegram alerts go by."""
    def change(net: Aggregate) -> bool:
        s = net.settings
        token = s.telegram_token if body.token is None else body.token or None
        net.settings = s.model_copy(update={"telegram_chat": body.chat, "telegram_token": token})
        return net.settings != s

    await edit(request, change)
    return alerts_view(request)


class CleanIpKey(BaseModel):
    # The key: "" drops it, which stops the lookups. Never shown.
    key: Annotated[str, Field(pattern=f"^$|{CLEANIP_KEY}")]


@router.get("/cleanip")
def get_cleanip(request: Request) -> IpsView:
    return request.app.state.ips.view(network_of(request).settings.cleanip_key)


@router.put("/cleanip", dependencies=recent)
async def set_cleanip(body: CleanIpKey, request: Request) -> IpsView:
    """The CleanIP key the servers' exits are looked up with."""
    def change(net: Aggregate) -> bool:
        s = net.settings
        net.settings = s.model_copy(update={"cleanip_key": body.key or None})
        return net.settings != s

    net = await edit(request, change)
    ips = request.app.state.ips
    ips.kick(views.exits(net), net.settings.cleanip_key)
    return ips.view(net.settings.cleanip_key)


class IpapiKey(BaseModel):
    # The key: "" drops it, which stops the lookups. Never shown.
    key: Annotated[str, Field(pattern=f"^$|{IPAPI_KEY}")]


@router.get("/ipapi")
def get_ipapi(request: Request) -> IpsView:
    return request.app.state.ipapi.view(network_of(request).settings.ipapi_key)


@router.put("/ipapi", dependencies=recent)
async def set_ipapi(body: IpapiKey, request: Request) -> IpsView:
    """The ipapi.is key the servers' exits are looked up with."""
    def change(net: Aggregate) -> bool:
        s = net.settings
        net.settings = s.model_copy(update={"ipapi_key": body.key or None})
        return net.settings != s

    net = await edit(request, change)
    ipapi = request.app.state.ipapi
    ipapi.kick(views.exits(net), net.settings.ipapi_key)
    return ipapi.view(net.settings.ipapi_key)


@router.post("/alerts/test")
async def check_alerts(request: Request) -> BucketTest:
    """A test message to the chat, as alerts go."""
    s = network_of(request).settings
    if not (s.telegram_token and s.telegram_chat):
        raise exc.conflict("No bot token and chat set up", code="manager.no_alerts")
    observer = request.app.state.observer
    try:
        await observer.notify(s.telegram_token, s.telegram_chat,
                              f"{when(int(observer.clock()))}\nA test: alerts reach this chat.")
    except telegram.Failed as e:
        return BucketTest(ok=False, said=str(e))
    return BucketTest(ok=True, said="Sent: look in the chat")
class HintView(BaseModel):
    """The sync hint: the name machines read, acme-dns's API, and how its
    last change went. Never its credential."""
    name: str | None
    server_url: str | None
    last: Outcome | None
    # The DNS over HTTPS resolver relays syncing through their tunnel read it from.
    resolver: str | None = None


class HintSet(BaseModel):
    # The line dotdash-utils' `register --hint` prints, as it printed it.
    account: Annotated[str, Field(max_length=4096)]


class ResolverSet(BaseModel):
    # None: the local resolver again.
    resolver: Annotated[str, Field(pattern=RESOLVER, max_length=300)] | None


def hint_view(request: Request) -> HintView:
    s = network_of(request).settings
    h = s.hint
    return HintView(name=h and h.fulldomain, server_url=h and h.server_url, last=request.app.state.observer.hinted,
                    resolver=s.hint_resolver)


@router.get("/network/hint")
def get_hint(request: Request) -> HintView:
    return hint_view(request)


@router.put("/network/hint", dependencies=recent)
async def set_hint(body: HintSet, request: Request) -> HintView:
    """The hint's registration. Machines joined before read it once Take over
    again sets it on them."""
    try:
        h = hint.parse(body.account)
    except Refused as e:
        raise exc.validation(str(e), code="manager.invalid") from None

    def change(net: Aggregate) -> bool:
        s = net.settings
        net.settings = s.model_copy(update={"hint": h})
        return net.settings != s

    await edit(request, change)
    return hint_view(request)


@router.put("/network/hint/resolver")
async def set_resolver(body: ResolverSet, request: Request) -> HintView:
    """The resolver relays syncing through their tunnel read the hint from,
    through it. Each takes it at its next Take over again."""
    def change(net: Aggregate) -> bool:
        s = net.settings
        net.settings = s.model_copy(update={"hint_resolver": body.resolver})
        return net.settings != s

    await edit(request, change)
    return hint_view(request)


@router.delete("/network/hint", status_code=204)
async def clear_hint(request: Request) -> None:
    """No hint: machines that read it keep their hourly safety listing until
    Take over again sets their 2-minute interval back."""
    def change(net: Aggregate) -> bool:
        s = net.settings
        net.settings = s.model_copy(update={"hint": None})
        return net.settings != s

    await edit(request, change)


def _holder(net: Aggregate) -> tuple[dict, str] | None:
    """The acme-dns that registers for the manager: its facts and the token
    live gave it, once those facts say it holds one."""
    u = next(iter(net.live.roster.utility), None)
    kept = u and net.observed.facts.get(u.name)
    return (kept.facts, net.live.passwords[u.name]) if u and kept and kept.facts.get("token") else None


def _registrar(net: Aggregate) -> tuple[dict, str]:
    if (got := _holder(net)) is None:
        raise exc.conflict("No acme-dns holds the manager's token yet: follow one (dotdash-utils 0.4.0 or later) and "
                           "Publish its document", code="manager.no_registrar")
    return got


@router.post("/network/hint/register", dependencies=recent)
async def register_hint(request: Request) -> HintView:
    """A registration of the hint's own, made through the acme-dns the
    manager follows, in place of one pasted."""
    f, token = _registrar(network_of(request))
    try:
        h = await asyncio.to_thread(acme.register, f, token)
    except Refused as e:
        raise exc.conflict(str(e), code="manager.not_registered") from None

    def change(net: Aggregate) -> bool:
        net.settings = net.settings.model_copy(update={"hint": h})
        return True

    await edit(request, change)
    return hint_view(request)


class ParentView(BaseModel):
    """A parent the wildcard of servers and relays under cert_issuer=acme-dns
    covers: those machines, the name its registration answers at, which its
    _acme-challenge CNAME must point to, how the last round found that
    CNAME, and since when its machines get the registration. Never its
    credential."""
    parent: str
    machines: list[str]
    fulldomain: str | None = None
    cname: str | None = None
    verified_at: int | None = None


class AcmeDnsParents(BaseModel):
    # Whether the acme-dns the manager follows holds its token, so Register goes.
    registers: bool
    parents: list[ParentView]


class RegistrationSet(BaseModel):
    # The JSON line dotdash-utils' `register` printed, or a machine's acme_dns.
    account: Annotated[str, Field(max_length=4096)]


def parents_view(net: Aggregate) -> AcmeDnsParents:
    under = acme.parents(net.live.roster, {n: k.facts for n, k in net.observed.facts.items()})
    regs, o = net.settings.registrations, net.observed
    return AcmeDnsParents(registers=_holder(net) is not None, parents=[
        ParentView(parent=p, machines=under.get(p, []), fulldomain=(r := regs.get(p)) and r.fulldomain,
                   cname=o.cnames.get(p), verified_at=r and r.verified_at) for p in sorted({*under, *regs})])


def _parent(parent: str) -> str:
    if not re.fullmatch(PARENT, parent) or len(parent) > 253:
        raise exc.validation(f"{parent!r} is not a domain", code="manager.invalid")
    return parent


async def _keep(request: Request, parent: str, r: Registration) -> AcmeDnsParents:
    def change(net: Aggregate) -> bool:
        net.settings = net.settings.model_copy(update={"registrations": {**net.settings.registrations, parent: r}})
        return True

    return parents_view(await edit(request, change))


class Lookup(BaseModel):
    """A name as the manager's resolver answers it, for a machine being
    installed: its A and AAAA records, or why none; and, where the manager
    holds a registration for its parent, that parent and how its
    _acme-challenge CNAME stands (app.acme.challenge)."""
    addresses: list[str]
    why: str | None = None
    parent: str | None = None
    cname: str | None = None


@router.get("/dns")
async def lookup(name: Annotated[str, Query(pattern=PARENT, max_length=253)], request: Request) -> Lookup:
    found, why = await asyncio.to_thread(acme.addresses, name)
    p = acme.parent(name)
    r = p and network_of(request).settings.registrations.get(p)
    if not r:
        return Lookup(addresses=found, why=why)
    return Lookup(addresses=found, why=why, parent=p, cname=await asyncio.to_thread(acme.challenge, p, r.fulldomain))


@router.get("/acme-dns/parents")
def get_parents(request: Request) -> AcmeDnsParents:
    return parents_view(network_of(request))


@router.post("/acme-dns/parents/{parent}/register", dependencies=recent)
async def register_parent(parent: str, request: Request) -> AcmeDnsParents:
    """A registration for parent, through the acme-dns the manager follows.
    Its machines get it once its CNAME points at the name it answers at,
    which the page shows: one held already stays, as a new one would need
    the CNAME changed."""
    net = network_of(request)
    if _parent(parent) in net.settings.registrations:
        raise exc.conflict(f"{parent} has its registration: paste another to replace it", code="manager.taken")
    f, token = _registrar(net)
    try:
        r = await asyncio.to_thread(acme.register, f, token)
    except Refused as e:
        raise exc.conflict(str(e), code="manager.not_registered") from None
    return await _keep(request, parent, r)


@router.put("/acme-dns/parents/{parent}", dependencies=recent)
async def set_parent(parent: str, body: RegistrationSet, request: Request) -> AcmeDnsParents:
    """parent's registration, pasted: one its machines hold already, whose
    CNAME points at it, so they keep renewing."""
    try:
        r = acme.parse(body.account)
    except Refused as e:
        raise exc.validation(str(e), code="manager.invalid") from None
    return await _keep(request, _parent(parent), r)


@router.post("/network/hint/test")
async def test_hint(request: Request) -> Outcome:
    """Changes the hint now, as a publish does, and says how it went."""
    if network_of(request).settings.hint is None:
        raise exc.conflict("No sync hint set up", code="manager.no_hint")
    return await request.app.state.observer.nudge()


class KitRequest(BaseModel):
    """To the recipient given, to a new identity's (generate), or, with
    neither, to the one set up before."""
    recipient: Annotated[str, Field(pattern=RECIPIENT)] | None = None
    generate: bool = False

    @model_validator(mode="after")
    def _one(self) -> "KitRequest":
        if self.recipient and self.generate:
            raise ValueError("give a recipient or generate, not both")
        return self


class RecoveryKit(BaseModel):
    recipient: str
    # The new identity, shown this once: keep it offline, it alone opens the kit.
    identity: str | None = None
    # The network, age-encrypted (armoured): `age -d -i <identity>` opens it.
    kit: str
    name: str


@router.post("/recovery-kit", dependencies=recent)
async def recovery_kit(body: KitRequest, request: Request) -> RecoveryKit:
    """A recovery kit of the network now: the only way back from a lost
    passphrase. Its recipient is kept, so every snapshot carries a kit too."""
    recipient, identity, kit = await request.app.state.backups.recovery_kit(body.recipient, body.generate)
    return RecoveryKit(recipient=recipient, identity=identity, kit=kit, name="dotdash-manager-recovery-kit.age")
