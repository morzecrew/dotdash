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
import secrets
from collections.abc import Callable, Sequence
from typing import Any

from forze.base.exceptions import exc
from pydantic import ValidationError

from ..core import cdns, keys, takeover
from ..core.roster import KINDS, Network, _say, device
from .aggregate import Aggregate, Copy, Observed

Roster = dict[str, Any]


def change(net: Aggregate, edit: Callable[[Roster], None], ids: dict[str, str] | None = None,
           group_keys: dict[str, dict[str, str]] | None = None, passwords: dict[str, str] | None = None) -> bool:
    """Applies edit to the draft's roster, as a dict, and the draft's ids,
    keys and passwords where given; returns whether the draft changed. What a CDN's hosts
    held goes to it (cdns.normalize): a host named as a CDN keeps its extra,
    its pools and its pause."""
    c = net.draft
    roster = c.roster.model_dump()
    edit(roster)
    cdns.normalize(roster)
    try:
        draft = Copy(roster=Network.model_validate(roster), keys=c.keys if group_keys is None else group_keys,
                     ids=c.ids if ids is None else ids, passwords=c.passwords if passwords is None else passwords,
                     rotation=c.rotation)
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


def rename_device(net: Aggregate, key: str, to: str) -> bool:
    """A device (<name>@<group>) renamed in its group, keeping its id, so its
    links and subscription URL: its name in the servers' vless_clients
    changes once published, and its desktop, pools and client machines go
    with it. Its traffic and addresses so far stay by the old name."""
    group = key.rpartition("@")[2]
    new, ids = device(to, group), dict(net.draft.ids)
    if key in ids:
        ids[new] = ids.pop(key)

    def edit(r: Roster) -> None:
        name, g = _device(r, key)
        if to in g["devices"]:
            raise exc.conflict(f"A device {to} is in {group} already", code="manager.taken")
        g["devices"][g["devices"].index(name)] = to
        _rename(r, key, new)

    return change(net, edit, ids)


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


def keep_device(net: Aggregate, key: str) -> bool:
    """A device the draft revokes put back as live has it (Keep): in its
    group, at its place there, with its desktop, the pools of its that the
    draft still has, and its id, so its links. Refused for one live doesn't
    have (published revoked, or never), and for one the draft doesn't revoke:
    in it still, or its id gone on with it under another name or group."""
    live, d = net.live, net.draft
    if key not in live.roster.devices:
        raise exc.not_found(f"No device {key} live: nothing to keep", code="manager.no_device")
    if key in d.roster.devices or live.ids[key] in d.ids.values():
        raise exc.conflict(f"{key} isn't revoked in the draft: nothing to keep", code="manager.not_revoked")
    name, _, group = key.rpartition("@")

    def back(have: list[str], item: str, had: list[str]) -> None:
        """item into have after the last of those before it in had, so the order is live's."""
        before = had[:had.index(item)]
        have.insert(max((have.index(x) + 1 for x in before if x in have), default=0), item)

    def edit(r: Roster) -> None:
        g = _group(r, group)
        back(g["devices"], name, next(x.devices for x in live.roster.group if x.name == group))
        if key in live.roster.desktops:
            back(r["desktops"], key, live.roster.desktops)
        for p, members in live.roster.pools.items():
            if key in members and p in r["pools"]:
                back(r["pools"][p], key, members)

    return change(net, edit, {**d.ids, key: live.ids[key]})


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


def add_cdn(net: Aggregate, cdn: dict[str, Any]) -> str:
    """A CDN to the draft, under an id unlike any in either copy, which it returns."""
    taken = {*net.draft.roster.cdns, *net.live.roster.cdns}
    while (i := f"cdn_{secrets.token_hex(4)}") in taken:
        pass
    change(net, lambda r: r["cdns"].update({i: cdn}))
    return i


def _cdn(r: Roster, i: str) -> dict:
    if i not in r["cdns"]:
        raise exc.not_found(f"No CDN {i} in the draft", code="manager.no_cdn")
    return r["cdns"][i]


def edit_cdn(net: Aggregate, i: str, changes: dict[str, Any]) -> bool:
    """A CDN's fields as changes gives them: its name, hosts, the machine
    it is in front of (a move) or its pause."""
    return change(net, lambda r: _cdn(r, i).update(changes))


def delete_cdn(net: Aggregate, i: str) -> bool:
    """A CDN out of the draft and its pools, with its name and extras: a host
    its relay still reports goes to devices as the relay says again."""
    def edit(r: Roster) -> None:
        _cdn(r, i)
        del r["cdns"][i]
        r["pools"] = {p: [m for m in ms if m != i] for p, ms in r["pools"].items()}

    return change(net, edit)


def _machine(r: Roster, name: str) -> tuple[str, dict] | None:
    """A machine's kind and entry in the roster, by name."""
    return next(((k, m) for k in KINDS for m in r[k] if m["name"] == name), None)


def _found(r: Roster, name: str) -> tuple[str, dict]:
    if (found := _machine(r, name)) is None:
        raise exc.not_found(f"No machine {name} in the draft", code="manager.no_machine")
    return found


def add_machine(net: Aggregate, name: str, kind: str, settings: dict[str, Any], credentials: str | None) -> bool:
    """A machine, to install with its ticket: its kind's settings, and its own
    credential document for the target, if any. Not under a name the live
    network still has, as rename refuses it: one removed in the draft keeps
    its rows and folder until Publish."""
    if found := _machine(net.live.roster.model_dump(), name):
        raise exc.conflict(f"A {found[0]} {name} is in the live network still: Publish its removal first",
                           code="manager.taken")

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
            keep = {k: m[k] for k in ("name", "id", "key", "credentials", "folder", "link_name") if k in m}
            m.clear()
            m.update({k: v for k, v in settings.items() if k != "kind"}, **keep)
        if credentials is not None:
            m["credentials"] = credentials or None

    return change(net, edit)


def slow_lines(net: Aggregate, name: str, lines: dict[str, int], watches: list[str] | None = None) -> dict:
    """Every canary's slow lines (Settings.slow_lines) with this canary's
    given whole, by target it watches: in the draft, or watches, as an edit
    with it leaves them. A target left out takes the default (slow_ms). For
    the caller to keep: the manager's own, at once, outside the draft."""
    c = net.draft.roster.find(name)
    if c is None or c.kind != "canary":
        raise exc.validation(f"{name} is no canary: a slow line is a canary's, for a target it watches",
                             code="manager.invalid")
    if bad := [t for t in lines if t not in (c.watches if watches is None else watches)]:
        raise exc.validation(f"{name} doesn't watch {bad[0]}", code="manager.invalid")
    return {k: v for k, v in net.settings.slow_lines.items() if k != name} | ({name: dict(lines)} if lines else {})


def remove_machine(net: Aggregate, name: str) -> bool:
    """Out of the draft: once published, it keeps what it applied and its
    document is no longer renewed."""
    def edit(r: Roster) -> None:
        kind, m = _found(r, name)
        r[kind].remove(m)
        # Its cover apps go with it: theirs is its site.
        r["app"] = [a for a in r["app"] if a["host"] != name]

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


def keep(net: Aggregate, releases: dict[str, str]) -> bool:
    """Each machine's own release as releases gives it, in live and in the
    draft where the draft's is live's, at once: a rollout stopped
    (observe.stop) leaves the machines it hadn't reached on the release
    they had, and the roster says so, as their documents do. A revision of
    the manager's, in the activity log."""
    if not releases:
        return False
    was = {n: getattr(net.live.roster.find(n), "release", None) for n in releases}
    edited = {n for n in releases if getattr(net.draft.roster.find(n), "release", None) != was[n]}

    def kept(c: Copy, names: set[str]) -> Copy:
        r = c.roster.model_dump()
        for k in ("server", "relay", "canary", "utility", "app"):
            for m in r[k]:
                m["release"] = releases[m["name"]] if m["name"] in names else m["release"]
        return Copy(roster=Network.model_validate(r), keys=c.keys, ids=c.ids, passwords=c.passwords,
                    rotation=c.rotation)

    net.live, net.draft = kept(net.live, set(releases)), kept(net.draft, set(releases) - edited)
    net.revision += 1
    return True


def take_over(net: Aggregate, name: str, kind: str, got: dict, joined: tuple[str, str], group: str | None,
              watches: str | list[str] | None, credentials: str | None, app: tuple[str, str] | None = None) -> list[str]:
    """A machine set up by hand into the draft, as its takeover read it
    (core.takeover), joined: a server's group, keys and devices, a relay's
    fields, a canary's id, acme-dns's register_token; a cover app (app: its
    host and product), in its host's folder. One in the draft already keeps its place, its provider
    and credential, and a relay its pins; taken over again, it is read
    again. Returns what to say."""
    keys_, ids, passwords, said = copy.deepcopy(net.draft.keys), dict(net.draft.ids), dict(net.draft.passwords), []
    live = {g.name: net.live.keys[g.name] for g in net.live.roster.group}

    def edit(r: Roster) -> None:
        was = _machine(r, name)
        if was and was[0] != kind:
            raise exc.conflict(f"{name} is a {was[0]} in the draft, not a {kind}", code="manager.taken")
        if kind == "server":
            entry, more = takeover.server(r, keys_, ids, name, got, group, live)
        elif kind == "relay":
            entry, more = takeover.relay(r, name, got)
        elif kind == "canary":
            entry, more = takeover.canary(r, ids, name, got, watches, _held(net, r, keys_, ids, name))
        elif kind == "app":
            # In its host's folder, with its host's credential (roster.App).
            _, host = _found(r, app[0])
            entry, more = {"name": name, "host": app[0], "product": app[1], "folder": host["folder"] or app[0]}, []
        else:
            entry, more = takeover.utility(passwords, name, got)
        kept = {k: v for k, v in (was[1] if was else {}).items()
                if k in ("provider", "address_since", "credentials", "spare", "standby", "off", "split", "sync_tunnel",
                         "release", "folder", "link_name", "cdn_only")}
        new = {**kept, **entry, "id": joined[0], "key": joined[1], "credentials": credentials or kept.get("credentials")}
        if was:
            r[kind][r[kind].index(was[1])] = new
        else:
            r[kind].append(new)
        said.extend(more)

    change(net, edit, ids=ids, group_keys=keys_, passwords=passwords)
    return said


def _held(net: Aggregate, r: Roster, group_keys: dict, ids: dict, name: str) -> dict[str, str]:
    """The ids a canary taken over may carry in a relay's line, at their
    group's relays, by the relay_seed each derives under: its groups'
    devices', and its servers' canary-<name> line, which their takeover
    leaves out of ids (core.takeover.canary)."""
    held = {v: k.rsplit("@", 1)[1] for k, v in ids.items() if "@" in k}
    for s in r["server"]:
        if rep := net.observed.reported.get(s["name"]):
            text = rep.document.get("secrets", {}).get("vless_clients", "")
            if i := takeover.clients(text)[0].get(f"canary-{name}"):
                held[i] = s["group"] or r["group"][0]["name"]
    return {i: group_keys[g]["relay_seed"] for i, g in held.items() if "relay_seed" in group_keys.get(g, {})}


def rename(net: Aggregate, old: str, new: str, links: bool | str | None = False, at: int | None = None) -> bool:
    """A machine renamed in both copies and in what the observe loop keeps,
    at once: nothing changes on it, and Discard doesn't undo it, but a rename
    back does. It stays in the folder on the target it joined under
    (roster.Machine.folder), which its settings and credential name; the
    canaries watching it and the relays going via it follow; a canary keeps
    its ids, and a client machine its password. The documents naming it (the
    canaries' lines, a canary's name on the servers) change with the next
    round's auto-apply, or Publish. Its history so far stays under the old
    name, which the history reads as the new one (Observed.former), from
    at, when it was renamed (Observed.former_at): None, not known.

    links, for a relay: the name its devices' links show too, its link_name,
    in the draft for Publish, which changes it on every device through it at
    its next subscription refresh, and its id on the servers, so they and it
    are a minute or so apart while each applies its own. True: the new name;
    a name, or None for none: that link_name, as Undo puts back the one it had."""
    if old == new:
        return False
    for c in (net.draft, net.live):
        if (found := _machine(c.roster.model_dump(), new)) is not None:
            raise exc.conflict(f"A {found[0]} {new} is in the {'draft' if c is net.draft else 'live network'} already",
                               code="manager.taken")
    if _machine(net.draft.roster.model_dump(), old) is None and _machine(net.live.roster.model_dump(), old) is None:
        raise exc.not_found(f"No machine {old}", code="manager.no_machine")
    if links is not False and (kind := (_machine(net.draft.roster.model_dump(), old) or ("removed",))[0]) != "relay":
        raise exc.validation(f"{old} is no relay in the draft ({kind}): only a relay's name shows in devices' links",
                             code="manager.invalid")
    # What each other relay's devices see: its link_name, else its own name
    # as its facts say, else its roster name, as the servers refuse two alike.
    facts = {n: k.facts for n, k in net.observed.facts.items()}
    shows = {r.name: r.link_name or facts.get(r.name, {}).get("name") or r.name for r in net.draft.roster.relay}
    link = new if links is True else links
    if link and (other := next((n for n, s in shows.items() if n != old and str(s).lower() == link.lower()), None)):
        raise exc.conflict(f"{other} shows {link} in its devices' links already", code="manager.taken")
    try:
        draft, live = _renamed(net.draft, old, new, links), _renamed(net.live, old, new)
    except ValidationError as e:
        raise exc.validation("; ".join(_say(err) for err in e.errors()), code="manager.invalid") from None
    net.draft, net.live, net.revision = draft, live, net.revision + 1
    _moved(net.observed, old, new, at)
    n = lambda k: new if k == old else k
    net.settings.slow_lines = {n(c): {n(t): ms for t, ms in ts.items()} for c, ts in net.settings.slow_lines.items()}
    return True


def _renamed(c: Copy, old: str, new: str, links: bool | str | None = False) -> Copy:
    """The copy with old renamed new, if it holds old; links: its link_name too (rename)."""
    r = c.roster.model_dump()
    if (found := _machine(r, old)) is None:
        return c
    _, m = found
    folder = m["folder"] or old
    m["name"], m["folder"] = new, None if folder == new else folder
    if links is not False:
        m["link_name"] = new if links is True else links
    for x in r["canary"]:
        x["watches"] = [new if w == old else w for w in x["watches"]]
    for x in r["app"]:
        x["host"] = new if x["host"] == old else x["host"]
    for x in r["relay"]:
        x["via"] = [new if v == old else v for v in x["via"]]
    for x in r["cdns"].values():
        x["of"] = new if x["of"] == old else x["of"]
    was = f"canary-{old}@"
    ids = {f"canary-{new}@{k[len(was):]}" if k.startswith(was) else k: i for k, i in c.ids.items()}
    passwords = {new if n == old else n: p for n, p in c.passwords.items()}
    return Copy(roster=Network.model_validate(r), keys=c.keys, ids=ids, passwords=passwords, rotation=c.rotation)


def _moved(o: Observed, old: str, new: str, at: int | None = None) -> None:
    """What the observe loop keeps by machine, under new: its facts, row and
    last document, a target's health, the verdicts naming it, its alerts and
    its counters, so it is judged on as it was; and old among its former
    names, where its history so far is kept, left at at; and its place in a
    rollout. The events and deployments are a record, and keep the name they
    were made under."""
    n = lambda k: new if k == old else k
    o.former = {k: n(v) for k, v in o.former.items() if k != new} | {old: new}
    o.former_at = {k: v for k, v in o.former_at.items() if k not in (old, new)} | ({} if at is None else {old: at})
    for field in ("facts", "problems", "rows", "serials", "published", "reported", "health", "hidden"):
        setattr(o, field, {n(k): v for k, v in getattr(o, field).items()})
    o.stands = {n(k): n(v) for k, v in o.stands.items()}
    o.out, o.split = [n(x) for x in o.out], [n(x) for x in o.split]
    o.alerts = {(f"{new} {k.partition(' ')[2]}" if k.partition(" ")[0] == old else k): [n(v[0]), *v[1:]] if v else v
                for k, v in o.alerts.items()}
    if r := o.rollout:
        o.rollout = r.model_copy(update={"waves": [list(map(n, w)) for w in r.waves],
                                         "was": {n(k): v for k, v in r.was.items()},
                                         "to": {n(k): v for k, v in r.to.items()}})
    for block, part in ((o.traffic, "counters"), (o.addresses, "read")):
        if isinstance(block.get(part), dict):
            block[part] = {n(k): v for k, v in block[part].items()}
