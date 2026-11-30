"""Edits to the draft: server groups, devices, pools and the settings every
document shares. Nothing goes out until Publish.

Each edit makes the draft's copy again (Copy._made), so a device has its id
and a group its keys at once, sealed before anything goes out, and every
invariant holds or the edit is refused (422 manager.invalid) with the draft as
it was. An edit that changes the draft bumps the revision, so a preview from
before it can't be published.
"""

from collections.abc import Callable
from typing import Any

from forze.base.exceptions import exc
from pydantic import ValidationError

from ..core import keys
from ..core.roster import Network, _say
from .aggregate import Aggregate, Copy

Roster = dict[str, Any]


def change(net: Aggregate, edit: Callable[[Roster], None], ids: dict[str, str] | None = None) -> bool:
    """Applies edit to the draft's roster, as a dict, and the draft's ids
    where given; returns whether the draft changed."""
    c = net.draft
    roster = c.roster.model_dump()
    edit(roster)
    try:
        draft = Copy(roster=Network.model_validate(roster), keys=c.keys, ids=c.ids if ids is None else ids,
                     passwords=c.passwords, rotation=c.rotation)
    except ValidationError as e:
        raise exc.validation("; ".join(_say(err) for err in e.errors()), code="manager.invalid") from None
    if draft == c:
        return False
    net.draft, net.revision = draft, net.revision + 1
    return True


def discard(net: Aggregate) -> bool:
    """The draft back to live."""
    if net.draft == net.live:
        return False
    net.draft, net.revision = net.live.model_copy(deep=True), net.revision + 1
    return True


def _group(roster: Roster, name: str) -> dict:
    found = next((g for g in roster["group"] if g["name"] == name), None)
    if found is None:
        raise exc.not_found(f"No server group {name} in the draft", code="manager.no_group")
    return found


def _device(roster: Roster, name: str) -> dict:
    """The group whose devices name it."""
    found = next((g for g in roster["group"] if name in g["devices"]), None)
    if found is None:
        raise exc.not_found(f"No device {name} in the draft", code="manager.no_device")
    return found


def add_group(net: Aggregate, name: str) -> bool:
    def edit(r: Roster) -> None:
        if any(g["name"] == name for g in r["group"]):
            raise exc.conflict(f"A server group {name} is in the draft already", code="manager.taken")
        # A server naming no group is in the roster's only one: named, so it
        # stays there beside a second.
        if len(r["group"]) == 1:
            for s in r["server"]:
                s["group"] = s["group"] or r["group"][0]["name"]
        r["group"].append({"name": name, "devices": []})

    return change(net, edit)


def remove_group(net: Aggregate, name: str) -> bool:
    """Its keys stay, by its name, to name it back (keys.fill)."""
    def edit(r: Roster) -> None:
        if _group(r, name)["devices"]:
            raise exc.conflict(f"{name} has devices: move or revoke them first", code="manager.group_in_use")
        r["group"] = [g for g in r["group"] if g["name"] != name]

    return change(net, edit)


def add_device(net: Aggregate, name: str, group: str | None, desktop: bool) -> bool:
    def edit(r: Roster) -> None:
        if any(name in g["devices"] for g in r["group"]):
            raise exc.conflict(f"A device {name} is in the draft already", code="manager.taken")
        if group is None and len(r["group"]) != 1:
            raise exc.validation(f"Name the device's group: the draft has {len(r['group'])}", code="manager.invalid")
        (r["group"][0] if group is None else _group(r, group))["devices"].append(name)
        if desktop:
            r["desktops"].append(name)

    return change(net, edit)


def edit_device(net: Aggregate, name: str, group: str | None, desktop: bool | None) -> bool:
    """Moves a device to another group, which keeps its id but not its
    subscription URL (its group's subscription_key makes it), or turns its
    desktop on or off."""
    def edit(r: Roster) -> None:
        was = _device(r, name)
        if group is not None and group != was["name"]:
            _group(r, group)["devices"].append(name)
            was["devices"].remove(name)
        if desktop is not None:
            r["desktops"] = [d for d in r["desktops"] if d != name] + ([name] if desktop else [])

    return change(net, edit)


def revoke_device(net: Aggregate, name: str) -> bool:
    """Out of its group, the desktops and every pool: its id goes, so added
    back later it gets new links."""
    def edit(r: Roster) -> None:
        _device(r, name)["devices"].remove(name)
        r["desktops"] = [d for d in r["desktops"] if d != name]
        r["pools"] = {p: [m for m in ms if m != name] for p, ms in r["pools"].items()}

    return change(net, edit)


def renew_device(net: Aggregate, name: str) -> bool:
    """A new id for a device whose link leaked: new links and subscription URL
    once published, and its old ones let no one in once every server and relay
    applied it. Unlike any id live or in the draft, to Xray."""
    _device(net.draft.roster.model_dump(), name)
    return change(net, lambda r: None, {**net.draft.ids, name: keys.new_id({**net.live.ids, **net.draft.ids})})


def set_pools(net: Aggregate, pools: dict[str, list[str]]) -> bool:
    def edit(r: Roster) -> None:
        r["pools"] = pools

    return change(net, edit)


def set_shared(net: Aggregate, shared: dict[str, Any]) -> bool:
    """The settings every document shares: subscription, ipv6, direct and cdn_extra."""
    return change(net, lambda r: r.update(shared))
