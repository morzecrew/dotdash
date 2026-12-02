"""Edits to the draft: server groups, devices, pools, the settings every
document shares, and machines: added by hand, taken over, joined by their
scripts or released. Nothing goes out until Publish.

Each edit makes the draft's copy again (Copy._made), so a device has its id
and a group its keys at once, sealed before anything goes out, and every
invariant holds or the edit is refused (422 manager.invalid) with the draft as
it was. An edit that changes the draft bumps the revision, so a preview from
before it can't be published.
"""

import copy
from collections.abc import Callable, Sequence
from typing import Any

from forze.base.exceptions import exc
from pydantic import ValidationError

from ..core import keys, takeover
from ..core.roster import KINDS, Network, _say, device
from .aggregate import Aggregate, Copy

Roster = dict[str, Any]


def change(net: Aggregate, edit: Callable[[Roster], None], ids: dict[str, str] | None = None,
           group_keys: dict[str, dict[str, str]] | None = None) -> bool:
    """Applies edit to the draft's roster, as a dict, and the draft's ids and
    keys where given; returns whether the draft changed."""
    c = net.draft
    roster = c.roster.model_dump()
    edit(roster)
    try:
        draft = Copy(roster=Network.model_validate(roster), keys=c.keys if group_keys is None else group_keys,
                     ids=c.ids if ids is None else ids, passwords=c.passwords, rotation=c.rotation)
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


def _device(roster: Roster, key: str) -> tuple[str, dict]:
    """A device's name, and the group whose devices name it, by <name>@<group>."""
    name, _, group = key.rpartition("@")
    found = next((g for g in roster["group"] if g["name"] == group and name in g["devices"]), None)
    if found is None:
        raise exc.not_found(f"No device {key} in the draft", code="manager.no_device")
    return name, found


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


def edit_group(net: Aggregate, name: str, direct: bool | None) -> bool:
    """Its servers' direct, in place of the network's; None: the network's."""
    return change(net, lambda r: _group(r, name).update(direct=direct))


def remove_group(net: Aggregate, name: str) -> bool:
    """Its keys stay, by its name, to name it back (keys.fill)."""
    def edit(r: Roster) -> None:
        if _group(r, name)["devices"]:
            raise exc.conflict(f"{name} has devices: move or revoke them first", code="manager.group_in_use")
        r["group"] = [g for g in r["group"] if g["name"] != name]

    return change(net, edit)


def _pool(roster: Roster, name: str) -> list[str]:
    if name not in roster["pools"]:
        raise exc.not_found(f"No pool {name} in the draft", code="manager.no_pool")
    return roster["pools"][name]


def add_device(net: Aggregate, name: str, group: str | None, desktop: bool, pools: Sequence[str] = ()) -> bool:
    """The device, named <name>@<group> from then on: its name need be free
    in its group alone. group: unset, the draft's only one."""
    def edit(r: Roster) -> None:
        if group is None and len(r["group"]) != 1:
            raise exc.validation(f"Name the device's group: the draft has {len(r['group'])}", code="manager.invalid")
        g = r["group"][0] if group is None else _group(r, group)
        if name in g["devices"]:
            raise exc.conflict(f"A device {name} is in {g['name']} already", code="manager.taken")
        g["devices"].append(name)
        if desktop:
            r["desktops"].append(device(name, g["name"]))
        for p in pools:
            _pool(r, p).append(device(name, g["name"]))

    return change(net, edit)


def edit_devices(net: Aggregate, devices: Sequence[str], group: str | None = None, desktop: bool | None = None,
                 join: Sequence[str] = (), leave: Sequence[str] = ()) -> bool:
    """Moves devices (<name>@<group>) to another group, where each is
    <name>@<that group> and keeps its id, but gets new links and a new
    subscription URL (that group's servers, keys and subscription_key make
    them), its old ones letting no one in once published; its desktop, pools
    and client machines go with it. Turns their desktop on or off; puts them
    in pools (join) and takes them out of others (leave). Every device or none."""
    ids = dict(net.draft.ids)
    for key in devices if group is not None else ():
        if key.rpartition("@")[2] != group and key in ids:
            ids[device(key.rpartition("@")[0], group)] = ids[key]

    def edit(r: Roster) -> None:
        for key in devices:
            name, was = _device(r, key)
            if group is not None and group != was["name"]:
                to = _group(r, group)
                if name in to["devices"]:
                    raise exc.conflict(f"A device {name} is in {group} already", code="manager.taken")
                to["devices"].append(name)
                was["devices"].remove(name)
                key = _rename(r, key, device(name, group))
            if desktop is not None and desktop != (key in r["desktops"]):
                r["desktops"] = [d for d in r["desktops"] if d != key] + ([key] if desktop else [])
            for p in join:
                if key not in (members := _pool(r, p)):
                    members.append(key)
            for p in leave:
                if key in (members := _pool(r, p)):
                    members.remove(key)

    return change(net, edit, ids)


def _rename(r: Roster, old: str, new: str) -> str:
    """A device's desktop, pools and client machines, moved from old to new."""
    r["desktops"] = [new if d == old else d for d in r["desktops"]]
    r["pools"] = {p: [new if m == old else m for m in ms] for p, ms in r["pools"].items()}
    for c in r["client"]:
        if c["device"] == old:
            c["device"] = new
    return new


def revoke_devices(net: Aggregate, devices: Sequence[str]) -> bool:
    """Out of their group, the desktops and every pool: their ids go, so added
    back later they get new links. Every device or none."""
    def edit(r: Roster) -> None:
        gone = set(devices)
        for key in gone:
            name, g = _device(r, key)
            g["devices"].remove(name)
        r["desktops"] = [d for d in r["desktops"] if d not in gone]
        r["pools"] = {p: [m for m in ms if m not in gone] for p, ms in r["pools"].items()}

    return change(net, edit)


def renew_device(net: Aggregate, key: str) -> bool:
    """A new id for a device whose link leaked: new links and subscription URL
    once published, and its old ones let no one in once every server and relay
    applied it. Unlike any id live or in the draft, to Xray."""
    _device(net.draft.roster.model_dump(), key)
    return change(net, lambda r: None, {**net.draft.ids, key: keys.new_id({**net.live.ids, **net.draft.ids})})


def set_pools(net: Aggregate, pools: dict[str, list[str]]) -> bool:
    """A pool gone, or renamed, leaves the canaries speaking for it: their
    readings count for every device again, and its counters go."""
    def edit(r: Roster) -> None:
        r["pools"] = pools
        for c in r["canary"]:
            c["pools"] = [p for p in c["pools"] if p in pools]

    return change(net, edit)


def set_shared(net: Aggregate, shared: dict[str, Any]) -> bool:
    """The settings every document shares: subscription, ipv6, direct, subscription_refresh and cdn_extra."""
    return change(net, lambda r: r.update(shared))


def _machine(r: Roster, name: str) -> tuple[str, dict] | None:
    """A machine's kind and entry in the roster, by name."""
    return next(((k, m) for k in KINDS for m in r[k] if m["name"] == name), None)


def _found(r: Roster, name: str) -> tuple[str, dict]:
    if (found := _machine(r, name)) is None:
        raise exc.not_found(f"No machine {name} in the draft", code="manager.no_machine")
    return found


def add_machine(net: Aggregate, name: str, kind: str, settings: dict[str, Any], credentials: str | None) -> bool:
    """A machine, to install with its ticket: its kind's settings, and its own
    credential document for the target, if any."""
    def edit(r: Roster) -> None:
        if _machine(r, name):
            raise exc.conflict(f"A machine {name} is in the draft already", code="manager.taken")
        r[kind].append({**settings, "name": name, "credentials": credentials or None})

    return change(net, edit)


def edit_machine(net: Aggregate, name: str, settings: dict[str, Any] | None, credentials: str | None) -> bool:
    """A machine's settings, whole, for its kind; and its own credential
    document, "" to drop it, so the manager's goes into its scripts."""
    def edit(r: Roster) -> None:
        kind, m = _found(r, name)
        if settings is not None:
            if settings["kind"] != kind:
                raise exc.validation(f"{name} is a {kind}: remove it and add it as a {settings['kind']}",
                                     code="manager.invalid")
            keep = {k: m[k] for k in ("name", "id", "key", "credentials")}
            m.clear()
            m.update({k: v for k, v in settings.items() if k != "kind"}, **keep)
        if credentials is not None:
            m["credentials"] = credentials or None

    return change(net, edit)


def remove_machine(net: Aggregate, name: str) -> bool:
    """Out of the draft: once published, it keeps what it applied and its
    document is no longer renewed."""
    def edit(r: Roster) -> None:
        kind, m = _found(r, name)
        r[kind].remove(m)

    return change(net, edit)


def join(net: Aggregate, name: str, kind: str, joined: tuple[str, str], credentials: str | None) -> bool:
    """A machine's installation id and signing key, from its script's last line."""
    def edit(r: Roster) -> None:
        was, m = _found(r, name)
        if was != kind:
            raise exc.conflict(f"{name} is a {was} in the draft now, not a {kind}: make a new ticket",
                               code="manager.ticket")
        m["id"], m["key"] = joined
        m["credentials"] = credentials or m["credentials"]

    return change(net, edit)


def release(net: Aggregate, name: str) -> bool:
    """A machine that stopped following the manager: no longer joined, so
    nothing is read of it or published for it."""
    def edit(r: Roster) -> None:
        _, m = _found(r, name)
        m["id"] = m["key"] = None

    return change(net, edit)


def take_over(net: Aggregate, name: str, kind: str, got: dict, joined: tuple[str, str], group: str | None,
              watches: str | list[str] | None, credentials: str | None) -> list[str]:
    """A machine set up by hand into the draft, as its takeover read it
    (core.takeover), joined: a server's group, keys and devices, a relay's
    fields, a canary's id. One in the draft already keeps its place, its
    provider and credential, and a relay its pins; taken over again, it is
    read again. Returns what to say."""
    keys_, ids, said = copy.deepcopy(net.draft.keys), dict(net.draft.ids), []
    live = {g.name: net.live.keys[g.name] for g in net.live.roster.group}

    def edit(r: Roster) -> None:
        was = _machine(r, name)
        if was and was[0] != kind:
            raise exc.conflict(f"{name} is a {was[0]} in the draft, not a {kind}", code="manager.taken")
        if kind == "server":
            entry, more = takeover.server(r, keys_, ids, name, got, group, live)
        elif kind == "relay":
            entry, more = takeover.relay(r, name, got)
        else:
            entry, more = takeover.canary(r, ids, name, got, watches)
        kept = {k: v for k, v in (was[1] if was else {}).items()
                if k in ("provider", "address_since", "credentials", "spare", "standby", "off", "split", "sync_tunnel",
                         "release")}
        new = {**kept, **entry, "id": joined[0], "key": joined[1], "credentials": credentials or kept.get("credentials")}
        if was:
            r[kind][r[kind].index(was[1])] = new
        else:
            r[kind].append(new)
        said.extend(more)

    change(net, edit, ids=ids, group_keys=keys_)
    return said
