"""The network's read routes: the machines and their health, and the topology.
The Guard answers 503 for them until the manager is unlocked."""

from fastapi import APIRouter, Request
from forze.base.exceptions import exc

from ..app import views

router = APIRouter(prefix="/api")


@router.get("/machines")
def machines(request: Request) -> list[views.MachineView]:
    return views.machines(request.app.state.vault.network)


@router.get("/machines/{name}")
def machine(name: str, request: Request) -> views.MachineView:
    found = next((m for m in views.machines(request.app.state.vault.network) if m.name == name), None)
    if found is None:
        raise exc.not_found(f"No machine {name}", code="manager.no_machine")
    return found


@router.get("/topology")
def topology(request: Request) -> views.Topology:
    return views.topology(request.app.state.vault.network)
