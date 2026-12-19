"""Machines: added to the draft, edited and removed; and the tickets that take
one over, install it or release it, with the two routes their one-liner
calls (app.tickets).

Making a ticket needs a sign-in in the last 10 minutes: its script carries the
machine's credential for the target, and a canary's first document. The
ticket routes take no session and no Origin, the ticket alone; what they
change goes to the draft, as any edit, for Apply to show and Publish to send.
"""

import re
import time
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import PlainTextResponse
from forze.base.exceptions import exc
from pydantic import BaseModel, Field

from .. import Refused
from ..app import draft, tickets, views
from ..app.aggregate import Aggregate
from ..core.roster import COVER_APPS, App, app_name
from .auth import client, origin_of, require_recent_auth
from .network import edit, machine_views, network_of

router = APIRouter(prefix="/api")
recent = [Depends(require_recent_auth)]
# A credential document for the target: morzer's, a few lines of YAML.
Credential = Annotated[str, Field(max_length=16384)]
Word = Annotated[str, Field(max_length=253)]
# The most a script's output may be: its read section, a few KiB, and its last line.
OUTPUT = 1 << 20


class NewMachine(BaseModel):
    name: str = Field(max_length=32)
    settings: views.MachineSettings
    # Its own credential document for the target, which its scripts carry in
    # place of the manager's, reaching its own prefixes alone. Never shown.
    credentials: Credential | None = None


class MachineEdit(BaseModel):
    # Its settings, whole, for its kind.
    settings: views.MachineSettings | None = None
    # A new credential document of its own; "" drops it, and the manager's
    # goes into its scripts.
    credentials: Credential | None = None
    # A canary's own slow lines, whole, by target it watches (draft.slow_lines):
    # the manager's own, at once, never in the draft. Unset keeps them.
    slow: dict[str, Annotated[int, Field(ge=50, le=5000)]] | None = None


def machine(request: Request, name: str) -> views.MachineView:
    return next(m for m in machine_views(request) if m.name == name)


@router.post("/machines", status_code=201)
async def add_machine(body: NewMachine, request: Request) -> views.MachineView:
    """A machine to install with its ticket, to the draft."""
    s = body.settings.model_dump()
    kind = s.pop("kind")
    if kind == "app":
        raise exc.validation("A cover app comes in by Take over, from its server's or relay's page",
                             code="manager.invalid")
    await edit(request, lambda n: draft.add_machine(n, body.name, kind, s, body.credentials))
    return machine(request, body.name)


@router.patch("/machines/{name}")
async def edit_machine(name: str, body: MachineEdit, request: Request) -> views.MachineView:
    s = body.settings and body.settings.model_dump()

    def change(n: Aggregate) -> bool:
        # Checked before the draft changes, kept once it did: a refusal leaves both as they were.
        lines = None if body.slow is None else draft.slow_lines(n, name, body.slow, s and s.get("watches"))
        edited = draft.edit_machine(n, name, s, body.credentials)
        if lines is None or lines == n.settings.slow_lines:
            return edited
        n.settings.slow_lines = lines
        return True

    await edit(request, change)
    return machine(request, name)


class MachineRename(BaseModel):
    name: str = Field(max_length=32)
    # A relay's: the name its devices' links show too (draft.rename).
    links: bool = False
    # With links, sent (null too): the link_name it gets in place of the new
    # name, as Undo puts back the one it had.
    link_name: Annotated[str, Field(max_length=32)] | None = None


class Renamed(views.MachineView):
    # What renames it back as it was: Undo sends it.
    undo: MachineRename


@router.post("/machines/{name}/rename")
async def rename_machine(name: str, body: MachineRename, request: Request) -> Renamed:
    """Renamed in the draft and live at once (draft.rename): nothing changes on
    the machine, and Discard doesn't undo it, but its undo does; with links, a
    relay's name on its devices too, at Publish."""
    had = getattr(network_of(request).draft.roster.find(name), "link_name", None)
    links = body.link_name if body.links and "link_name" in body.model_fields_set else body.links
    await request.app.state.observer.rename(name, body.name, links)
    return Renamed(**dict(machine(request, body.name)), undo=MachineRename(name=name, links=body.links, link_name=had))


@router.delete("/machines/{name}", status_code=204)
async def remove_machine(name: str, request: Request) -> None:
    """Out of the draft: once published, it keeps what it applied, and its
    document is no longer renewed."""
    await edit(request, lambda n: draft.remove_machine(n, name))


class TicketRequest(BaseModel):
    """takeover: a machine set up by hand, read and joined, keeping what it
    holds: its kind, unless the draft has it, what a canary watches, and a
    server's group where its own name is none. install: a machine in the
    draft, installed, or joined where it is installed already: a server's
    domain and upstreams, a relay's domain, acme-dns's zone (domain),
    address and nameserver. release: a joined machine stops
    following the manager, a server or relay with its cover apps. update: a
    joined machine installs version, the release its channel staged, for
    one its update timer doesn't install by itself. product, with
    takeover or install: the cover app of that product on the joined server
    or relay named, which joins as a machine of its own (roster.App);
    installed, its host's site serves it (core.cover). uninstall: a joined
    cover app, off its host with its data, its host's site back on the
    bundled page where it served it."""
    action: Literal["takeover", "install", "release", "update", "uninstall"]
    product: Literal[COVER_APPS] | None = None
    kind: Literal["server", "relay", "canary", "utility"] | None = None
    group: Annotated[str, Field(max_length=16)] | None = None
    watches: Annotated[str, Field(max_length=32)] | None = None
    domain: Word | None = None
    # acme-dns's public IPv4 address and the name its NS record points to.
    address: Annotated[str, Field(pattern=r"^[0-9]{1,3}(\.[0-9]{1,3}){3}$")] | None = None
    nameserver: Annotated[str, Field(pattern=r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$", max_length=253)] | None = None
    # A server's upstreams, one per line: into its script alone, never kept.
    upstreams: Annotated[str, Field(max_length=65536)] | None = None
    # install, a server's or relay's: acme-dns comes up under cert_issuer=acme-dns with its parent's registration
    # in its script (app.tickets); acme, or none, leaves the machine's default.
    cert_issuer: Literal["acme", "acme-dns"] | None = None
    # Its own credential document for the target, kept with it once joined.
    credentials: Credential | None = None
    # update: the release to install, as its fleet row's staged names it.
    version: Annotated[str, Field(pattern=r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$", max_length=64)] | None = None


class TicketView(BaseModel):
    # To run in a terminal with ssh to the machine: its host is the
    # machine's name here, so edit it to its address, or use `ssh <host> sudo
    # sh` where root can't log in. It prints what the script does, then what
    # the manager made of it.
    command: str
    # The ticket's URL, which command fetches the script from (/script) and
    # posts its output to, for a command with another way to the machine.
    url: str
    # Its name for GET and DELETE /api/tickets/{ref}: no credential.
    ref: str
    # The machine it is for: a cover app's, made on its host, is the app's.
    machine: str
    # When its script can no longer be fetched, as Unix time. It works once.
    expires_at: int
    warnings: list[str]


@router.post("/machines/{name}/tickets", status_code=201, dependencies=recent)
async def make_ticket(name: str, body: TicketRequest, request: Request) -> TicketView:
    """A ticket for one machine and one action, and its one-liner."""
    net = network_of(request)
    a = net.signer
    if a is None or not (a.public and a.recipient):
        raise exc.conflict("Set up the bucket and make the authority first", code="manager.no_authority")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,31}", name):
        raise exc.validation(f"{name!r} is not 1 to 32 lowercase letters, digits and dashes", code="manager.invalid")
    m = net.draft.roster.find(name)
    host = None
    if body.product:
        # A cover app's ticket: run on its host, under its own name.
        if body.action not in ("takeover", "install") or m is None or m.kind not in ("server", "relay"):
            raise exc.validation("A cover app is installed or taken over on a server or relay in the draft",
                                 code="manager.invalid")
        host, name = m, app_name(m.name, body.product)
        if (m := net.draft.roster.find(name)) is not None and not isinstance(m, App):
            raise exc.conflict(f"{name} is a {m.kind} in the draft", code="manager.taken")
        if body.action == "install":
            # Its site, and the edge network it joins, are its host's: there once its host is.
            apps = [x for x in net.draft.roster.app if x.host == host.name]
            if not host.joined:
                raise exc.conflict(f"{host.name} is not joined yet: its cover app comes after it",
                                   code="manager.not_joined")
            if m is not None or len(apps) >= 2:
                raise exc.conflict(f"{host.name} runs {body.product} already" if m else
                                   f"{host.name} runs two cover apps already", code="manager.taken")
        kind = "app"
    elif body.action == "takeover":
        kind = body.kind or (m and m.kind)
        if kind is None:
            raise exc.validation(f"Give {name}'s kind: server, relay, canary or utility", code="manager.invalid")
        if m is not None and m.kind != kind:
            raise exc.conflict(f"{name} is a {m.kind} in the draft, not a {kind}", code="manager.taken")
        if kind == "client":
            raise exc.validation("A client machine is not taken over yet: it stays run by hand", code="manager.invalid")
    elif m is None:
        raise exc.not_found(f"No machine {name} in the draft: add it first", code="manager.no_machine")
    elif body.action in ("release", "update", "uninstall") and not m.joined:
        raise exc.conflict(f"{name} is not joined: there is nothing to {body.action}", code="manager.not_joined")
    elif body.action == "uninstall" and not isinstance(m, App):
        raise exc.validation(f"{name} is a {m.kind}: only a cover app is uninstalled from here", code="manager.invalid")
    elif body.action == "update" and not body.version:
        raise exc.validation(f"Give the release to update {name} to", code="manager.invalid")
    else:
        kind = m.kind
    if isinstance(m, App):
        host = net.draft.roster.find(m.host)
    fields = body.model_dump(exclude={"action", "kind"})
    # A cover app's is its host's (roster.App), never its own.
    fields["host"], fields["product"] = host and host.name, host and (body.product or m.product)
    fields["credentials"] = host.credentials if host else body.credentials or (m and m.credentials)
    fields["watches"] = body.watches or getattr(m, "watches", None)
    try:
        script = tickets.script(net, name, kind, body.action, fields)
    except Refused as e:
        raise exc.conflict(str(e), code="manager.cannot_join") from None
    warnings = [f"It takes {m.product} off {host.name} with its data there: its backups on the bucket stay"] \
        if body.action == "uninstall" else \
        [] if fields["credentials"] or body.action in ("release", "update") or not a.credentials else [
        f"{host.name if host else name} has no credential of its own: the manager's goes into its script, and reaches "
        "every machine's "
        "objects in the bucket"]
    token, ttl = request.app.state.tickets.issue(name, body.action, kind, script,
                                                 {k: fields[k] for k in ("group", "watches", "credentials", "version",
                                                                         "host", "product")})
    url = f"{origin_of(request)}/api/t/{token}"
    return TicketView(command=f"curl -fsS {url}/script | ssh root@{host.name if host else name} sh | "
                              f"curl -sS --fail-with-body --data-binary @- {url}",
                      url=url, ref=tickets.ref(token), machine=name, expires_at=int(time.time() + ttl),
                      warnings=warnings)


class TicketState(BaseModel):
    # open: its script not fetched yet; running: fetched, its output not in
    # yet; done or failed: its output in, said being what the terminal got;
    # expired: not fetched, or not posted, in time; cancelled: spent unused.
    state: Literal["open", "running", "done", "failed", "expired", "cancelled"]
    said: str | None


@router.get("/tickets/{ref}")
async def ticket_state(ref: str, request: Request) -> TicketState:
    """Where a ticket made here is: the manager hears of a script only
    once its output is posted, or of its failure where the post says so."""
    state, said = request.app.state.tickets.status(ref)
    return TicketState(state=state, said=said)


@router.delete("/tickets/{ref}", status_code=204)
async def cancel_ticket(ref: str, request: Request) -> None:
    """A ticket spent unused: its script can't be fetched, nor its output
    posted, from now on."""
    request.app.state.tickets.cancel(ref)


@router.get("/t/{ticket}/script", response_class=PlainTextResponse)
async def ticket_script(ticket: str, request: Request) -> str:
    """A ticket's script, once, for curl to pipe to ssh. No session: the
    ticket is the credential."""
    store = request.app.state.tickets
    return await store.counted(request.app.state.auth.runtime.get_context(), client(request),
                               lambda: store.script(ticket))


@router.post("/t/{ticket}", response_class=PlainTextResponse)
async def ticket_result(ticket: str, request: Request, background: BackgroundTasks) -> str:
    """A script's output, from curl: the machine taken over, joined or
    released, into the draft, and a round of observing to read its facts.
    Answers for the terminal. No session: the ticket is the credential, and
    it is spent here, whatever the output says."""
    store = request.app.state.tickets
    t = await store.counted(request.app.state.auth.runtime.get_context(), client(request), lambda: store.result(ticket))
    output = bytearray()
    async for chunk in request.stream():
        output += chunk
        if len(output) > OUTPUT:
            store.end(t, False, said := "The script's output is too long to be one")
            raise exc.validation(said, code="manager.ticket_result")
    vault = request.app.state.vault
    try:
        async with vault.changes:
            said = tickets.settle(vault.network, t, output.decode(errors="replace"), int(time.time()))
            await vault.save()
    except Refused as e:
        store.end(t, False, str(e))
        raise exc.validation(str(e), code="manager.ticket_result") from None
    store.end(t, True, "\n".join(said))
    if t.action != "release":
        background.add_task(request.app.state.observer.observe)
    return "\n".join(said) + "\n"
