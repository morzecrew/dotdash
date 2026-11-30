"""The network's routes: the machines and their health, the topology, the
draft's settings, groups, devices and pools, a device's links, Apply and
Publish, a round of observing on demand, the snapshots and the recovery kit.

The Guard answers 503 for them until the manager is unlocked, and each needs a
session (api.auth). Showing a device's links, publishing and making a recovery
kit also need a sign-in in the last 10 minutes (require_recent_auth). Edits
go to the draft, which nothing renders out until Publish.
"""

import io
from collections.abc import Callable
from typing import Annotated

import segno
from fastapi import APIRouter, Depends, Request
from forze.base.exceptions import exc
from pydantic import BaseModel, Field, model_validator

from ..adapters.age import RECIPIENT
from ..app import apply, draft, views
from ..app.aggregate import Aggregate
from ..app.apply import Preview, Sent
from ..app.backups import Outcome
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


@router.get("/machines")
def list_machines(request: Request) -> list[views.MachineView]:
    return views.machines(network_of(request))


@router.get("/machines/{name}")
def get_machine(name: str, request: Request) -> views.MachineView:
    found = next((m for m in views.machines(network_of(request)) if m.name == name), None)
    if found is None:
        raise exc.not_found(f"No machine {name}", code="manager.no_machine")
    return found


@router.get("/topology")
def get_topology(request: Request) -> views.Topology:
    return views.topology(network_of(request))


@router.get("/network")
def get_network(request: Request) -> views.NetworkView:
    return views.network(network_of(request))


@router.put("/network")
async def put_network(body: views.NetworkEdit, request: Request) -> views.NetworkView:
    """The shared settings to the draft; auto_apply and valid_days at once."""
    def change(net: Aggregate) -> bool:
        edited = draft.set_shared(net, body.model_dump(include=set(views.Shared.model_fields)))
        settings = net.settings.model_copy(update={"auto_apply": body.auto_apply, "valid_days": body.valid_days})
        edited, net.settings = edited or settings != net.settings, settings
        return edited

    return views.network(await edit(request, change))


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


@router.delete("/groups/{name}", status_code=204)
async def remove_group(name: str, request: Request) -> None:
    await edit(request, lambda n: draft.remove_group(n, name))


class NewDevice(BaseModel):
    name: str = Field(max_length=32)
    # Unset: the only group.
    group: str | None = None
    desktop: bool = False


class DeviceEdit(BaseModel):
    group: str | None = None
    desktop: bool | None = None


def device(net: Aggregate, name: str) -> views.DeviceView:
    return next(d for d in views.devices(net) if d.name == name)


@router.get("/devices")
def list_devices(request: Request) -> list[views.DeviceView]:
    return views.devices(network_of(request))


@router.post("/devices", status_code=201)
async def add_device(body: NewDevice, request: Request) -> views.DeviceView:
    """A device, with its id made at once."""
    return device(await edit(request, lambda n: draft.add_device(n, body.name, body.group, body.desktop)), body.name)


@router.patch("/devices/{name}")
async def edit_device(name: str, body: DeviceEdit, request: Request) -> views.DeviceView:
    return device(await edit(request, lambda n: draft.edit_device(n, name, body.group, body.desktop)), name)


@router.delete("/devices/{name}", status_code=204)
async def revoke_device(name: str, request: Request) -> None:
    await edit(request, lambda n: draft.revoke_device(n, name))


@router.post("/devices/{name}/renew")
async def renew_device(name: str, request: Request) -> views.DeviceView:
    """A new id, for a device whose link leaked."""
    return device(await edit(request, lambda n: draft.renew_device(n, name)), name)


class Link(BaseModel):
    url: str
    # Whether it goes through an own-site relay, rather than to the server.
    relay: bool
    # Its QR code: an SVG document.
    qr: str


class Links(BaseModel):
    device: str
    links: list[Link]
    # What the draft changes of the device, waiting for Publish.
    pending: str | None = None


def qr(url: str) -> str:
    out = io.BytesIO()
    segno.make(url, error="m").save(out, kind="svg", scale=4, border=2, xmldecl=False, nl=False)
    return out.getvalue().decode()


@router.get("/devices/{name}/links", dependencies=recent)
def device_links(name: str, request: Request) -> Links:
    """A device's subscription URLs as live's servers serve them: its
    credentials, shown here and kept nowhere."""
    net = network_of(request)
    found = next((d for d in views.devices(net) if d.name == name), None)
    if found is None:
        raise exc.not_found(f"No device {name}", code="manager.no_device")
    try:
        urls = apply.links(net, name)
    except ValueError as e:
        raise exc.conflict(str(e), code="manager.no_links") from None
    return Links(device=name, links=[Link(url=u, relay=r, qr=qr(u)) for u, r in urls],
                 pending=None if found.state == "live" else f"{found.state} in the draft: Publish to change its links")


@router.get("/pools")
def get_pools(request: Request) -> dict[str, list[str]]:
    return network_of(request).draft.roster.pools


@router.put("/pools")
async def put_pools(body: dict[str, list[str]], request: Request) -> dict[str, list[str]]:
    """Every pool, member by member (devices or relay hosts), to the draft."""
    return (await edit(request, lambda n: draft.set_pools(n, body))).draft.roster.pools


@router.delete("/draft", status_code=204)
async def discard_draft(request: Request) -> None:
    """The draft back to live."""
    await edit(request, draft.discard)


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


@router.post("/observe", status_code=204)
async def observe_now(request: Request) -> None:
    """Reads every machine's facts now, as a round of the loop does."""
    await request.app.state.observer.observe()


class BackupFile(BaseModel):
    name: str
    size: int


class BackupsView(BaseModel):
    # Kept in the data directory, newest first.
    local: list[BackupFile]
    # How the last snapshot went, here and in the bucket.
    last_local: Outcome | None
    last_bucket: Outcome | None
    # The recovery kit's age recipient, which every snapshot carries a kit to.
    recovery: str | None


def backups_view(request: Request) -> BackupsView:
    b = request.app.state.backups
    return BackupsView(local=[BackupFile(name=f.name, size=f.stat().st_size) for f in b.files()],
                       last_local=b.local, last_bucket=b.bucket, recovery=network_of(request).settings.recovery)


@router.get("/backups")
def list_backups(request: Request) -> BackupsView:
    return backups_view(request)


@router.post("/backups")
async def take_backup(request: Request) -> BackupsView:
    """A snapshot now."""
    await request.app.state.backups.snapshot("asked")
    return backups_view(request)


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
