"""Every machine's document, from the roster, the manager's state and the facts
at hand. Pure: it reads nothing and writes nothing."""

import hashlib
import json
import uuid
from collections import Counter
from collections.abc import Sequence

from . import cdns, rotate
from .cdns import fronts
from .keys import at_relay, check_ids, hysteria2_auth, public_key
from .roster import Network

# What a server's facts say that client-config takes for every server alike.
SHARED = ("https_port", "xhttp_reality_port", "kcp", "hysteria2_port")
# Every path a relay's off= can name but its CDNs': a burnt relay or a spare
# held back gets them all, so devices get nothing through it.
PATHS = ("reality", "xhttp", "mkcp", "hysteria2")


def relay_id(seed: str, name: str, nonce: str) -> str:
    """A relay's id on a group's servers, as their image derives it
    (xray-entrypoint relay-id): the version 4 UUID made of the first 16 bytes
    of sha256("<relay_seed>:relay:<name>:<nonce>")."""
    return str(uuid.UUID(bytes=hashlib.sha256(f"{seed}:relay:{name}:{nonce}".encode()).digest()[:16], version=4))


# A relay/1 line's head after the tag: the facts' fields it is made of.
HEAD = ("name", "nonce", "entry_host", "site", "public_key", "short_id", "encryption")


def shown(net: Network, facts: dict, named: set[str] | frozenset[str] = frozenset()) -> dict:
    """facts, each relay's name as its link_name says where a rename set one,
    in its fields and its line: so its id and its name in the servers' lines
    change in the publish that sends it the name, not after its facts come
    back with it, which would leave its devices with no way through until then.
    Only for the relays in named, whose release takes name from a document
    (0.28 and later): an older one refuses that document whole and keeps its
    own name, so its servers have to keep it too."""
    out = dict(facts)
    for r in net.relay:
        if r.name in named and r.link_name and (f := facts.get(r.name)) and "name" in f and f["name"] != r.link_name:
            out[r.name] = {**f, "name": r.link_name}
            if isinstance(f.get("line"), list) and len(f["line"]) > 1:
                out[r.name]["line"] = [f["line"][0], r.link_name, *f["line"][2:]]
    return out


def relay_line(f: dict) -> str:
    """The relay's relay/1 line for a group's relays, as its relay-entry task
    prints it: the words its facts carry, or for a relay from before them,
    the line built from its fields, which leaves out any field this manager
    doesn't know."""
    if words := f.get("line"):
        return " ".join(words)
    line = (f"relay/1 {f['name']} {f['nonce']} {f['entry_host']} {f['site']} {f['public_key']} {f['short_id']} "
            f"{f['encryption']}")
    if "own_site" in f:
        line += f" xhttp={f['own_site']['xhttp_path']}"
    if "kcp" in f:
        k = f["kcp"]
        line += f" kcp={k['port']},{k['header']},{k['seed']}" + (",quic" if k.get("open") == "quic" else "")
    if "hysteria2" in f:
        line += f" hy2={f['hysteria2']['port']}"
    if f.get("cdn_hosts"):
        line += " cdn=" + ",".join(f["cdn_hosts"])
    if f.get("cdn_path"):
        line += f" cdnpath={f['cdn_path']}"
    if f.get("origin_host"):
        line += f" origin={f['origin_host']}"
    if f.get("cdn_only"):
        line += " cdn-only"
    return line


def flags_line(f: dict, off: set[str] | frozenset[str], split: bool, standby: bool, via: Sequence[str] = ()) -> str | None:
    """A relay's relay_flags line, by its name: standby when the roster says
    so, the paths its canaries find blocked (health.blocked) as off=, split
    when they got REALITY through only with its hello split (health.splits),
    and via= the names of the relays it goes through, whose lists then carry
    its id. None without a flag."""
    words = ((["standby"] if standby else []) + ([f"off={','.join(sorted(off))}"] if off else []) + (["split"] if split else [])
             + ([f"via={','.join(via)}"] if via else []))
    return " ".join([f["name"], *words]) if words else None


def server_line(group: str, hosts: list[str], lead: dict, keys: dict, rid: str) -> str:
    """A group's server/1 line for a relay's servers, as its servers'
    relay-config prints it: the servers that applied its keys, the lead's port
    and encryption, its keys and the relay's id there; xr= where they serve
    XHTTP with REALITY."""
    line = (f"server/1 {group} {','.join(hosts)} {lead['https_port']} {public_key(keys['reality_key'])} "
            f"{keys['reality_short_id']} {lead['encryption']} {rid}")
    if "xhttp_reality_port" in lead:
        line += f" xr={lead['xhttp_reality_port']},{keys['xhttp_path']}"
    return line


def applied_keys(net: Network, state: dict, facts: dict, group: str,
                 failing: set[str] | frozenset[str] = frozenset()) -> list:
    """A group's servers whose facts carry its public key: those that applied
    the manager's document, and so its keys. Those failing (health.failing:
    burnt, or their row says down) go last, so none leads while another can:
    facts are the last a machine published, however old."""
    pbk = public_key(state["keys"][group]["reality_key"])
    return sorted((s for s in net.servers_of(group) if facts.get(s.name, {}).get("public_key") == pbk),
                  key=lambda s: s.name in failing)


def relay_lines(net: Network, facts: dict) -> tuple[dict[str, str], list[str]]:
    """Each relay's relay/1 line, by its roster name, and what to say of those
    left out: a release from before them (its facts carry no nonce), or a name
    an earlier relay's facts carry, ignoring case, which the servers refuse."""
    lines, names, say = {}, {}, []
    for r in net.relay:
        f = facts.get(r.name)
        if f is None:
            continue
        if "nonce" not in f or "name" not in f:
            say.append(f"{r.name}: its release predates relay/1 lines (no nonce in its facts): update it; it is in no "
                       "group's relays until then")
        elif "line" in f and f["line"][:8] != ["relay/1", *(f[k] for k in HEAD)]:
            say.append(f"{r.name}: its facts' relay/1 line does not start as its facts' fields say (relay/1, name, "
                       "nonce, host, site, keys, encryption): it is in no group's relays until it does")
        elif (first := names.setdefault(f["name"].lower(), r.name)) != r.name:
            say.append(f"{r.name}: its name, {f['name']}, is {first}'s too, which the servers refuse: rename one on the "
                       "relay (sudo morzer config set name=...); it is in no group's relays until then")
        else:
            lines[r.name] = relay_line(f)
    return lines, say


def kept_pools(net: Network, facts: dict, burnt: set[str] | frozenset[str], stands: dict[str, str],
               hidden: dict[str, list[str]] | None = None) -> tuple[dict[str, list[str]], list[str]]:
    """The pools as the servers get them, each with its members kept, and
    what to say: a burnt or held relay's hosts out, a spare standing in for
    one (stands: spare, its burnt relay) in its place. A relay burnt for some
    pools alone (hidden: relay, its pools; health.pooled) leaves theirs, and
    where its hosts were in no pool, which every device gets, they join every
    other; held, a pool of hosts alone, holds them too, so they are in one
    whatever pools are left. A spare standing in for it joins those pools.
    A pool left with no member is left out. A CDN in a pool is its hosts
    (cdns.expand), a relay's CDNs as the manager tells of them (advertised)."""
    hidden, facts = hidden or {}, cdns.advertised(net, facts)
    # A pool naming a relay left out would name nothing: the server warns.
    hosts = lambda name: [facts[name]["entry_host"], *fronts(facts[name])]
    # A host counts as a relay's only while no other relay's facts name it: a
    # burnt or held one claiming another's must not take it out of the pools,
    # nor bring its stand-in into that one's.
    named = Counter(h for r in net.relay if r.name in facts for h in set(hosts(r.name)))
    own = lambda name: [h for h in hosts(name) if named[h] == 1]
    say = [f"{h}: more than one relay's facts name it, so no burnt relay or spare moves it in the pools"
           for h in sorted(h for h, n in named.items() if n > 1)]
    gone = {h for r in burnt if r in facts for h in own(r)}

    def members(ms: list[str]) -> list[str]:
        kept = [m for m in ms if m not in gone]
        for s, r in stands.items():
            if r in burnt and r in facts and s in facts and set(own(r)) & set(ms):
                kept += [h for h in own(s) if h not in kept]
        return kept

    pools = {p: members(cdns.expand(net, ms)) for p, ms in net.pools.items()}
    for s, r in stands.items():
        for p in hidden.get(r, []) if s in facts else []:
            pools[p] += [h for h in own(s) if h not in pools[p]]
    listed = {m for ms in pools.values() for m in ms}
    for r, ps in hidden.items():
        for h in own(r) if r in facts else []:
            # In no pool, every device got it: now every other pool's do.
            joins = [p for p in pools if p not in ps] if h not in listed else []
            for p in [*joins, "held"]:
                if h not in pools.setdefault(p, []):
                    pools[p].append(h)
            for p in ps:
                pools[p] = [m for m in pools[p] if m != h]
    return {p: kept for p, kept in pools.items() if kept}, say


def subscription_urls(net: Network, state: dict, facts: dict, device: str, servers: list,
                      burnt: set[str] | frozenset[str], pools_kept: dict[str, list[str]]) -> list[tuple[str, bool, str]]:
    """A device's subscription URLs, each with whether it goes through a
    relay and the name of the machine it enters (the relay, or the server),
    as client-config prints them: each of its group's servers that applied
    the keys (servers: in applied_keys' order), unless direct = false keeps
    them out, then the same through each relay in its group's relays the
    device sees, in roster order, but one on a borrowed
    site (a relay before 0.29: its facts carry no own_site, and their site
    is a neighbour's). Every one serves the same subscription, so a device
    or client machine that can't reach one tries the next. A device in a
    pool sees its pools' relays and those in none; one in none sees all. The
    token is subscription.sh's: sha256 of <subscription_key>:<id>, its first
    32 hex characters."""
    group, facts = net.group_of(device), cdns.advertised(net, facts)
    keys = state["keys"][group]
    token = hashlib.sha256(f"{keys['subscription_key']}:{state['ids'][device]}".encode()).hexdigest()[:32]
    listed = {h for kept in pools_kept.values() for h in kept}
    mine = {h for kept in pools_kept.values() if device in kept for h in kept}
    lines = relay_lines(net, facts)[0]
    sites = [(f["site"], r.name) for r in net.relay if r.name in lines and group in net.groups_of(r)
             and r.name not in burnt and "own_site" in (f := facts[r.name]) and not f.get("cdn_only")
             and (not mine or f["entry_host"] in mine or f["entry_host"] not in listed)]
    at = lambda s: (f := facts[s.name])["domain"] + ("" if f["https_port"] == 443 else f":{f['https_port']}")
    direct = [] if net.direct_of(group) is False else [(f"https://{at(s)}/{token}", False, s.name) for s in servers]
    return direct + [(f"https://{site}/{token}", True, name) for site, name in sites]


def canary_line(net: Network, state: dict, facts: dict, canary: str, name: str, group: str,
                ready: list) -> tuple[str | None, list[str]]:
    """A canary's canary/1 line for one target, a machine checked as one of
    group's devices, and what to say: none while the machine has no facts, or
    a server hasn't applied the keys. Each value as devices' links through it
    carry it: a server's domain, port and its group's keys (between a
    rotation's start and swap, the next REALITY key, which the canary proves
    first); a relay's site, entry host and own keys, and the canary's id at
    the group's relays (at_relay), as its links through one carry it, once
    every server of the group with facts says its lists hold those
    (ids_at_relays): before, its own, which their lists still hold."""
    m, f = net.find(name), facts.get(name)
    if not f or (m.kind == "server" and m not in ready):
        return None, [f"{canary}: waits for {name}"]
    keys, cid, say = state["keys"][group], state["ids"][f"canary-{canary}@{group}"], []
    if m.kind == "server":
        checks = rotate.canary_key(state, group) or keys
        words = [f["domain"], f["domain"], f["https_port"], public_key(checks["reality_key"]), checks["reality_short_id"]]
        tokens = {"xhttp": keys["xhttp_path"], "xr": f.get("xhttp_reality_port")}
        kcp_seed, hy2, pin, key = keys["kcp_seed"], f.get("hysteria2_port"), f.get("hysteria2_pin"), keys["hysteria2_key"]
    else:
        if (known := [facts[s.name] for s in net.servers_of(group) if s.name in facts]) and \
                all(k.get("ids_at_relays") for k in known):
            cid = at_relay(keys["relay_seed"], cid)
        words = [f["site"], f["entry_host"], 443, f["public_key"], f["short_id"]]
        tokens = {"xhttp": f.get("own_site", {}).get("xhttp_path")}
        kcp_seed, h = f.get("kcp", {}).get("seed"), f.get("hysteria2", {})
        hy2, pin, key = h.get("port"), h.get("pin"), h.get("key")
    if "kcp" in f:
        k = f["kcp"]
        tokens["kcp"] = f"{k['port']},{k['header']},{k.get('open', 'none')},{kcp_seed}"
    # Hysteria2: the canary's password there, as its links carry it, derived
    # under the group's hysteria2_key or a relay's own, never the key itself;
    # through a relay whose facts carry none, one from before them, its id.
    # And under hysteria2_cert=own the pin devices' links carry.
    if hy2:
        tokens["hy2"] = f"{hy2},{hysteria2_auth(key, cid) if key else cid},{pin or 'none'}"
    # Its CDNs, each checked as devices' links through it go, on its CDN path:
    # a relay's cdn_hosts and its door's (origin_host), as the manager tells
    # its servers of them (cdns.advertised); a server's cdn_hosts, where its
    # facts carry its CDN path (0.28 and later). Not one with a cdn_extra,
    # whose settings the canary doesn't carry.
    path, extra = f.get("cdn_path"), cdns.extras(net) or {}
    cdn = {"cdn": (cdns.server_hosts(net, m) if m.kind == "server" else f.get("cdn_hosts", [])) if path else [],
           # Without a trailing slash, which the image refuses and XHTTP adds to any path anyway.
           "door": [o.rstrip("/") for o in cdns.doors(f)] if path and m.kind == "relay" else []}
    if skipped := [h for hs in cdn.values() for h in hs if h.split("/")[0] in extra]:
        # By host alone: a gateway's path is often a token, which Apply never shows.
        say.append(f"{canary}: checks none of {name}'s CDNs with a cdn_extra in the roster "
                   f"({', '.join(h.split('/')[0] for h in skipped)}): "
                   "it doesn't carry their settings")
    tokens |= {k: ",".join(kept) for k, hs in cdn.items() if (kept := [h for h in hs if h not in skipped])}
    if "cdn" in tokens or "door" in tokens:
        tokens["cdnpath"] = path
    return " ".join(["canary/1", f"{name}@{group}", *map(str, words), f["encryption"], cid,
                     *(f"{k}={v}" for k, v in tokens.items() if v)]), say


def render(net: Network, state: dict, facts: dict, burnt: set[str] | frozenset[str] = frozenset(),
           off: dict[str, set[str]] | None = None, stands: dict[str, str] | None = None,
           split: set[str] | frozenset[str] = frozenset(),
           failing: set[str] | frozenset[str] = frozenset(),
           hidden: dict[str, list[str]] | None = None,
           named: set[str] | frozenset[str] = frozenset(),
           cdn_named: set[str] | frozenset[str] = frozenset(),
           relay_cdns: set[str] | frozenset[str] = frozenset(),
           relay_fronts: set[str] | frozenset[str] = frozenset()) -> tuple[dict, list[str]]:
    """Every machine's document, by name, and what waits for facts not yet
    there. Each group's servers get its keys, its devices and canaries, and a
    relay/1 line for each relay that serves it; each relay a server/1 line
    for each group it serves, with its id there. Burnt relays (health.judge)
    and spares held back (health.spares) get every path off in the servers'
    relay_flags and leave the pools, so devices stop getting them, but stay in
    relays: a relay out of them is out of its id there, and its canaries could
    never get through again. They and their canaries keep their documents. A
    spare standing in for a burnt relay (stands: spare, its burnt relay) takes
    that relay's place in the pools. A relay burnt for some pools alone
    (hidden: relay, its pools; health.pooled) leaves those pools' devices by
    the pools alone (kept_pools), its paths on, as a spare standing in for it
    there joins them with its own. A relay's blocked paths (health.blocked)
    go in relay_flags as off=, beside the roster's own. The servers in split
    (health.splits) get hello_split, and those split at the last sync
    (state's split) and no longer, hello_split off; others none, as a server
    released before it refuses it. A relay in split, or whose roster says so,
    gets split in relay_flags. A relay's link_name stands in its facts' name
    (shown) and goes to it as name where it is in named, whose release takes
    name (0.28 and later); an older one gets neither, and waiting says so.

    The CDNs (core.cdns): a relay's in its line as the manager tells of them
    (advertised), a paused one's hosts off in relay_flags, as those in trial
    are (off, from apply.verdicts); a server's in its cdn_hosts and its
    canaries' lines; their extras in cdn_extra; a pool's as their hosts; and
    their names in cdn_names for the servers in cdn_named, whose release
    takes it (0.28 and later): the names of the CDNs its devices' links go
    through, its relays' and its own. The relays in relay_cdns, whose release
    takes them (0.28 and later), get their HTTPS CDNs' hosts as cdn_hosts
    (cdns.sni), the names their site completes TLS for, and where a door CDN
    of theirs has edge addresses, those as http_origin_from (cdns.edges);
    an older one gets neither, and keeps its own. Those in relay_fronts too
    (0.29 and later) get their door CDNs' hosts as http_origin_host
    (cdns.origins) and cdn_only as advertised says it, so a host taken out
    of a CDN leaves the relay's line."""
    facts = cdns.advertised(net, shown(net, facts, named))
    ids = state["ids"]
    check_ids(ids)
    off = {r: set(ws) for r, ws in (off or {}).items()}
    for r, ws in cdns.paused(net, facts).items():
        off.setdefault(r, set()).update(ws)
    ready = {g.name: applied_keys(net, state, facts, g.name, failing) for g in net.group}
    waiting = [f"{s.name}: {'no facts yet' if s.id else 'not joined'}" for s in [*net.server, *net.relay] if s.name not in facts]
    waiting += [f"{s.name}: has not applied the keys yet" for s in net.server
                if s.name in facts and s not in ready[net.group_of(s)]]
    lines, more = relay_lines(net, facts)
    waiting += more
    pools_kept, more = kept_pools(net, facts, burnt, stands or {}, hidden)
    waiting += more

    def vless(group: str) -> str:
        # A group with no device and no canary still lets in one id, which no
        # device holds: morzer refuses an empty secret, which would keep a
        # new group's first document out, and the last device revoked in.
        # From the group's reality_key, which servers and the manager alone
        # hold, so it stays put from one Publish to the next.
        return "\n".join(f"{ids[key]} {n}" + (" desktop" if key in net.desktops else "")
                         for n, key in net.clients_of(group)) or str(
            uuid.uuid5(uuid.NAMESPACE_URL, f"dotdash-manager:no-device:{group}:{state['keys'][group]['reality_key']}"))

    def flags_of(r, group: str) -> str | None:
        # What its canaries find, and the roster's own off= and split beside
        # it. A relay kept from devices gets every path off and no split, with
        # which their Xray configs would keep REALITY through it. via=: the
        # relays it goes through, by their names, which serve each group it
        # does (roster), so their lists there carry its id; one with no line
        # yet is left out, as its document waits for it.
        via = [facts[v]["name"] for v in r.via if v in lines]
        if r.name in burnt:
            return flags_line(facts[r.name], {*PATHS, *(f"cdn:{h}" for h in fronts(facts[r.name])), *r.off}, False,
                              net.standby_in(r, group), via)
        return flags_line(facts[r.name], off.get(r.name, set()) | set(r.off), r.name in split or r.split,
                          net.standby_in(r, group), via)

    docs, extra = {}, cdns.extras(net)
    for s in net.server:
        g = net.group_of(s)
        keys = state["keys"][g]
        others = [facts[o.name]["domain"] for o in net.servers_of(g) if o.name in facts and o is not s]
        listed = [r for r in net.relay if r.name in lines and g in net.groups_of(r)]
        relays = "\n".join(lines[r.name] for r in listed)
        flags = "\n".join(line for r in listed if (line := flags_of(r, g)))
        # This group's devices by their names in vless_clients. Another
        # group's are no members here, and the server would warn of each; a
        # pool left with hosts alone keeps them from this group's devices, as
        # the roster says. Likewise the hosts of relays that don't serve this
        # group, and other groups' servers' cdn_hosts, which no line here names.
        here = {h for r in listed for h in [facts[r.name]["entry_host"], *fronts(facts[r.name])]}
        here |= {h for o in net.servers_of(g) for h in cdns.server_hosts(net, o)}
        elsewhere = {h for r in net.relay if r.name in facts and g not in net.groups_of(r)
                     for h in [facts[r.name]["entry_host"], *fronts(facts[r.name])]}
        elsewhere |= {h for o in net.server if net.group_of(o) != g for h in cdns.server_hosts(net, o)}
        mine = {key: n for n, key in net.clients_of(g)}
        theirs = set(net.devices) - set(mine) | (elsewhere - here)
        pools = "\n".join(f"{p} {' '.join(ms)}" for p, kept in pools_kept.items()
                          if (ms := [mine.get(m, m) for m in kept if m not in theirs]))
        doc = {
            "parameters": {
                "servers": ",".join(["self", *others]),
                "name": g,
                "subscription": str(net.subscription).lower(),
                "cdn_hosts": ",".join(cdns.server_hosts(net, s)) or "none",
            },
            "secrets": {"vless_clients": vless(g), **keys},
        }
        # Only when the roster says: a server released before direct or
        # subscription_refresh refuses it.
        if (direct := net.direct_of(g)) is not None:
            doc["parameters"]["direct"] = str(direct).lower()
        if net.subscription_refresh is not None:
            doc["parameters"]["subscription_refresh"] = str(net.subscription_refresh)
        if extra is not None:
            doc["parameters"]["cdn_extra"] = "\n".join(f"{h} {json.dumps(x)}" for h, x in extra.items()) or "none"
        # The names of the CDNs its devices' links go through, its relays' and
        # its own, by host: only to a server whose release takes them (0.28),
        # as an older one refuses a document naming cdn_names whole.
        if s.name in cdn_named:
            carried = {h for r in listed for h in fronts(facts[r.name])} | set(cdns.server_hosts(net, s))
            doc["parameters"]["cdn_names"] = "\n".join(cdns.names(net, carried)) or "none"
        # The relays in the relays secret and, the same lines, in the parameter
        # that held them before 0.21, which a 0.21 server reads in the secret's
        # place while it holds a line. A server of 0.20 with 0.21 staged applies
        # the parameter now and keeps the secret for 0.21: unsetting the
        # parameter there would leave it no relays until it installs 0.21.
        # apply.documents drops the parameter again for a server whose fleet
        # row says 0.21 or later, and unsets it there.
        if relays:
            doc["secrets"]["relays"] = relays
        texts = (("relays", relays), ("relay_flags", flags), ("pools", pools))
        doc["parameters"].update({name: value for name, value in texts if value})
        if unset := [name for name, value in texts if not value]:
            doc["unset"] = {"parameters": unset}
        if not relays:
            doc.setdefault("unset", {})["secrets"] = ["relays"]
        # A REALITY key rotation (rotate): the second key beside reality_key,
        # and off again once it is done.
        if (two := rotate.second(state, g)) is not None:
            doc["parameters"]["reality_second_key"] = "true"
            doc["secrets"].update({f"{k}_second": v for k, v in two.items()})
        elif rotate.phase(state) == "done":
            doc["parameters"]["reality_second_key"] = "false"
            # The retired key out of the server's secret store, and so out of
            # its backups from then on, not only unused.
            doc.setdefault("unset", {}).setdefault("secrets", []).extend(f"{k}_second" for k in rotate.KEYS)
        if s.name in split:
            doc["parameters"]["hello_split"] = "true"
        elif s.name in state.get("split", []):
            doc["parameters"]["hello_split"] = "false"
        docs[s.name] = doc

    # client-config gives every server in servers its own server's ports, mKCP
    # header and opener and profiles (each present or not): where those
    # differ, its subscriptions carry dead links to the others.
    for g, rs in ready.items():
        differ = [k for k in SHARED if len({json.dumps(facts[s.name].get(k), sort_keys=True) for s in rs}) > 1]
        if differ:
            waiting.append(f"{g}'s servers differ in {', '.join(differ)}: each server's links name the others with its "
                           "own, so some are dead; give every server the same profiles and ports"
                           + (f"; relays take {facts[rs[0].name]['https_port']}, {rs[0].name}'s"
                              if "https_port" in differ else ""))
    for r in net.relay:
        # Its line, with its name and nonce, are in its facts: without them
        # it has no id on any group (waiting says why).
        if r.name not in lines:
            continue
        f, servers, hold = facts[r.name], [], False
        if r.link_name and r.name not in named and f["name"] != r.link_name:
            waiting.append(f"{r.name}: its devices' links keep {f['name']}, as its release takes no name from the "
                           f"manager (0.28 and later do): update it, or set name={r.link_name} on it")
        for g in net.groups_of(r):
            if ready[g]:
                keys = state["keys"][g]
                servers.append(server_line(g, [facts[s.name]["domain"] for s in ready[g]], facts[ready[g][0].name], keys,
                                           relay_id(keys["relay_seed"], f["name"], f["nonce"])))
            elif any(s.name in facts for s in net.servers_of(g)):
                # Its servers are changing keys (a rotation's swap, a server
                # joined on its own): a document without its line would drop
                # its devices from this relay until the next sync.
                hold = True
                waiting.append(f"{r.name}: waits for {g}'s servers to apply its keys")
            else:
                waiting.append(f"{r.name}: {g} has no server with facts yet")
        # via: the other relays' relay/1 lines. One before 0.29 on a borrowed
        # site has no XHTTP to go via.
        missing = [v for v in r.via if v not in lines]
        siteless = [v for v in r.via if r.via_link == "xhttp" and v in lines and "own_site" not in facts[v]]
        if missing:
            waiting.append(f"{r.name}: goes via {', '.join(missing)}, which has no relay/1 line in its facts yet")
        if siteless:
            waiting.append(f"{r.name}: goes via {', '.join(siteless)} by XHTTP, which a relay on a borrowed site "
                           "(before 0.29) lacks: point a domain at it, set installation.domains and update it")
        if hold or missing or siteless or not servers:
            continue
        doc = docs[r.name] = {
            "parameters": {"ipv6": r.ipv6 or net.ipv6, "server_link": r.server_link, "via_link": r.via_link,
                           "via_fingerprint": r.via_fingerprint},
            "secrets": {"servers": "\n".join(servers)},
        }
        if r.link_name and r.name in named:
            doc["parameters"]["name"] = r.link_name
        if r.name in relay_cdns:
            doc["parameters"]["cdn_hosts"] = ",".join(cdns.sni(net, r)) or "none"
            if (edges := cdns.edges(net, r)) is not None:
                doc["parameters"]["http_origin_from"] = edges
        if r.name in relay_fronts:
            f = facts.get(r.name) or {}
            doc["parameters"] |= {"http_origin_host": ",".join(cdns.origins(net, r, f)) or "none",
                                  "cdn_only": str(bool(f.get("cdn_only"))).lower()}
        if r.via:
            doc["secrets"]["via"] = "\n".join(lines[v] for v in r.via)
        else:
            doc["unset"] = {"secrets": ["via"]}
        if r.tunnel_group:
            doc["parameters"]["tunnel_group"] = ",".join(r.tunnel_group)
        else:
            doc.setdefault("unset", {})["parameters"] = ["tunnel_group"]

    for c in net.canary:
        # A canary before 0.24 checks one target, by dotdash_* names this
        # manager no longer sends: it would refuse targets, and judging goes
        # on from its facts (health.readings) until it is updated.
        if c.name in facts and "targets" not in facts[c.name]:
            waiting.append(f"{c.name}: its release predates targets, so it gets no document from this manager: update it")
            continue
        lines, says = [], []
        for name, group in net.targets_of(c):
            line, say = canary_line(net, state, facts, c.name, name, group, ready[group])
            lines += [line] if line else []
            says += say
        waiting += dict.fromkeys(says)
        if lines:
            docs[c.name] = {"secrets": {"targets": "\n".join(lines)}}
        elif not net.targets_of(c):
            waiting.append(f"{c.name}: watches nothing in a group with a server yet")

    # Every URL its device has, one a line, which the client's Xray tries in
    # turn: direct = false keeps the servers' domains out of what devices
    # hold, so then its relays alone, as a phone gets.
    for c in net.client:
        group = net.group_of(c.device)
        if not ready[group]:
            waiting.append(f"{c.name}: waits for a server of {group} that applied its keys")
            continue
        urls = subscription_urls(net, state, facts, c.device, ready[group], burnt, pools_kept)
        if not urls:
            waiting.append(f"{c.name}: waits for a relay that {c.device}'s pools give it, one not on a borrowed site "
                           "(before 0.29): direct = false keeps the servers' URL out")
            continue
        docs[c.name] = {"secrets": {"subscription_url": "\n".join(u for u, *_ in urls),
                                    "proxy_password": state["passwords"][c.name]}}

    # acme-dns's token for its /register. One released before 0.4.0 has no
    # facts and refuses the token, which it doesn't manage.
    for u in net.utility:
        if u.name in facts:
            docs[u.name] = {"secrets": {"register_token": state["passwords"][u.name]}}
        elif u.joined:
            waiting.append(f"{u.name}: waits for its facts, which acme-dns publishes from dotdash-utils 0.4.0 on")
    # A cover app's: its release alone (app.apply), which dotdash-utils' apps
    # take without managing a name.
    for a in net.app:
        if a.joined:
            docs[a.name] = {}
    return docs, waiting
