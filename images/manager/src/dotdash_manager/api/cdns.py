"""CDNs: the CDNs in front of relays and servers (roster.Cdn), listed with
their state, added, changed, moved, paused and deleted in the draft; the
hosts relays report that no CDN holds; a CDN's history and its checklist.

Edits go to the draft, which nothing renders out until Publish. A CDN's own
line is the manager's (Settings.cdn_lines), at once. A CDN's read carries
its relay's door as its facts report it, its port and edge addresses, which
aren't secret. The checklist carries the CDN path a door's XHTTP settings
take, so it needs a sign-in in the last 10 minutes, as a device's links do.
"""

import time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from forze.base.exceptions import exc
from pydantic import BaseModel, Field

from ..adapters.history import DAY, HOUR, HOURS
from ..app import draft, views
from ..app.aggregate import Aggregate
from ..core.roster import NAME
from .auth import require_recent_auth
from .network import edit, former, history, network_of

router = APIRouter(prefix="/api")
CdnId = Annotated[str, Field(pattern=r"^cdn_[0-9a-f]{8}$")]
# A door's edge addresses (roster.Cdn.edges): each an IP address or range, or any.
Edges = Annotated[list[Annotated[str, Field(max_length=49)]], Field(max_length=256)] | Literal["any"]


class HostIn(BaseModel):
    host: str = Field(max_length=253)
    # A door's: the path its shared name carries, after its slash. Left out
    # of an edit: the one the host has.
    path: Annotated[str, Field(max_length=200)] | None = None
    extra: dict[str, Any] | None = None


class NewCdn(BaseModel):
    name: Annotated[str, Field(max_length=32)] | None = None
    kind: Literal["site", "door"]
    # The relay or server it is in front of.
    of: str = Field(max_length=32)
    hosts: list[HostIn] = []
    edges: Edges | None = None


class CdnEdit(BaseModel):
    """Each field sent changes, null too: its name, its hosts whole, a door's
    edge addresses (null: its relay's own), and its own line
    (Settings.cdn_lines, the manager's own, at once; null: the default)."""
    name: Annotated[str, Field(max_length=32)] | None = None
    hosts: list[HostIn] | None = None
    edges: Edges | None = None
    line: Annotated[int, Field(ge=1, le=100)] | None = None


class CdnMove(BaseModel):
    # The relay or server it goes in front of: its hosts, name and pools go with it.
    of: str = Field(max_length=32)


async def through(request: Request, net: Aggregate) -> dict[str, tuple[float, int]]:
    """Each draft CDN host's readings through and readings over the last day."""
    end = int(time.time())
    got = await request.app.state.vault.history.series(views.cdn_through_name(net), end - DAY, end, HOUR)
    return {h: (sum(b.mean * b.n for b in bs), sum(b.n for b in bs)) for h, bs in got.items()}


async def listed(request: Request) -> list[views.CdnView]:
    net = network_of(request)
    return views.cdns(net, await through(request, net))


async def one(request: Request, i: str) -> views.CdnView:
    if (found := next((c for c in await listed(request) if c.id == i), None)) is None:
        raise exc.not_found(f"No CDN {i} in the draft", code="manager.no_cdn")
    return found


@router.get("/cdns")
async def list_cdns(request: Request) -> list[views.CdnView]:
    """The draft's CDNs, failing first, each with its state, the last day's
    share through and its pools."""
    return await listed(request)


@router.get("/cdns/unclaimed")
def unclaimed(request: Request) -> list[views.UnclaimedHost]:
    """The hosts relays report that no CDN holds, each with its relay and kind."""
    return views.unclaimed(network_of(request))


@router.post("/cdns", status_code=201)
async def add_cdn(body: NewCdn, request: Request) -> views.CdnView:
    """A CDN, to the draft: a host its relay reported keeps what it held (its
    extra, its pools, its pause)."""
    made: list[str] = []

    def change(n: Aggregate) -> bool:
        made.append(draft.add_cdn(n, body.model_dump(exclude_none=True)))
        return True

    await edit(request, change)
    return await one(request, made[0])


@router.get("/cdns/{i}")
async def get_cdn(i: CdnId, request: Request) -> views.CdnView:
    return await one(request, i)


@router.patch("/cdns/{i}")
async def edit_cdn(i: CdnId, body: CdnEdit, request: Request) -> views.CdnView:
    sent = body.model_fields_set

    def change(n: Aggregate) -> bool:
        if (c := n.draft.roster.cdns.get(i)) is None:
            raise exc.not_found(f"No CDN {i} in the draft", code="manager.no_cdn")
        changes: dict[str, Any] = {k: getattr(body, k) for k in ("name", "edges") if k in sent}
        if "hosts" in sent:
            had = {h.host.lower(): h.path for h in c.hosts}
            changes["hosts"] = [{**h.model_dump(exclude={"path"}),
                                 "path": h.path if "path" in h.model_fields_set else had.get(h.host.lower())}
                                for h in body.hosts or []]
        edited = draft.edit_cdn(n, i, changes) if changes else False
        if "line" in sent:
            lines = {k: v for k, v in n.settings.cdn_lines.items() if k != i} | ({i: body.line} if body.line else {})
            edited, n.settings.cdn_lines = edited or lines != n.settings.cdn_lines, lines
        return edited

    await edit(request, change)
    return await one(request, i)


@router.delete("/cdns/{i}", status_code=204)
async def delete_cdn(i: CdnId, request: Request) -> None:
    """Out of the draft and its pools, its name and extras forgotten: a host
    its relay still reports goes to devices as the relay says again; its own
    line goes too."""
    def change(n: Aggregate) -> bool:
        gone = draft.delete_cdn(n, i)
        n.settings.cdn_lines.pop(i, None)
        return gone

    await edit(request, change)


@router.post("/cdns/{i}/move")
async def move_cdn(i: CdnId, body: CdnMove, request: Request) -> views.CdnView:
    """In front of another relay or server: its new origin takes it at Publish."""
    await edit(request, lambda n: draft.edit_cdn(n, i, {"of": body.of}))
    return await one(request, i)


@router.post("/cdns/{i}/pause")
async def pause_cdn(i: CdnId, request: Request) -> views.CdnView:
    """Off devices' links at Publish, kept and still checked."""
    await edit(request, lambda n: draft.edit_cdn(n, i, {"paused": True}))
    return await one(request, i)


@router.post("/cdns/{i}/resume")
async def resume_cdn(i: CdnId, request: Request) -> views.CdnView:
    """On devices' links again at Publish."""
    await edit(request, lambda n: draft.edit_cdn(n, i, {"paused": False}))
    return await one(request, i)


@router.get("/cdns/{i}/checklist", dependencies=[Depends(require_recent_auth)])
def cdn_checklist(i: CdnId, request: Request) -> views.CdnChecklist:
    """What setting it up takes, from its machine's facts: a door's XHTTP
    settings carry its relay's CDN path."""
    net = network_of(request)
    if i not in net.draft.roster.cdns:
        raise exc.not_found(f"No CDN {i} in the draft", code="manager.no_cdn")
    return views.checklist(net, i)


@router.get("/cdns/{i}/history")
async def cdn_history(i: CdnId, request: Request,
                      canary: Annotated[str | None, Query(pattern=f"^{NAME}$")] = None,
                      span: Annotated[int, Query(ge=HOUR, le=HOURS)] = DAY,
                      step: Annotated[int | None, Query(ge=60, le=DAY)] = None) -> views.HistoryView:
    """Its hosts' readings, cdn/<host> 1 through and 0 not, every canary's
    or one's, whatever it was in front of then: a CDN moved, or given a
    new host, keeps what its hosts were read."""
    net = network_of(request)
    if (c := net.draft.roster.cdns.get(i)) is None:
        raise exc.not_found(f"No CDN {i} in the draft", code="manager.no_cdn")
    return await history(request, views.cdn_history_name({h.host.lower() for h in c.hosts}, canary, former(net)),
                         span, step)
