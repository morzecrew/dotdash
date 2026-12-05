"""The CDNs in front of relays and servers (roster.Cdn), as the manager tells
devices of them. Pure: it reads nothing and writes nothing.

A relay's servers get its relay/1 line from its facts, its cdn=, origin= and
cdn-only words made here (advertised): the hosts its CDNs hold, each where
its kind puts it (a door's with its path), and the hosts its facts report
that no CDN holds, as the relay says them, so nothing changes until the
operator names them. A host no CDN of it holds that another CDN does is
that one's alone. A relay's facts as rewritten keep what it reported
(reported), so rewriting them again gives the same.

A CDN host the relay never reported is new: it goes out only once the
relay's facts carry its CDN path, which its links take, and off devices'
links (off=cdn:<host>) until a canary reads it through (trial); a paused
CDN's hosts are off too (off). A server's cdn_hosts are its CDNs' hosts,
a paused one's left out; cdn_extra is every host's extra, held or not.

A relay of 0.28 and later takes from them what its Caddy answers too: its
cdn_hosts, its HTTPS CDNs' hosts (sni), and where a door CDN of it has
edge addresses, its http_origin_from, theirs (edges); one of 0.29 and
later its door CDNs' hosts as its http_origin_host too (origins), so a host
taken out of a CDN leaves the relay's line.

Wire formats keep the host: the machines never learn a CDN's id.
"""

import hashlib
import re
from collections import Counter

from .roster import CDN_HOST, CDN_NAME, Cdn, Network, Relay, Server, check_edge


def fronts(f: dict) -> list[str]:
    """The CDN names in front of a relay, by its facts: its cdn_hosts, then its
    door's (origin_host), each without the path a gateway gives."""
    return [*f.get("cdn_hosts", []), *(o.split("/")[0] for o in doors(f))]


def doors(f: dict) -> list[str]:
    """A relay's door names by its facts, each <host>[/<path>]."""
    return [o for o in f.get("origin_host", "").split(",") if o]


def made_id(of: str, host: str) -> str:
    """The id of a CDN migration or takeover makes for one host: the same in
    the draft and live, which migrate apart."""
    return "cdn_" + hashlib.sha256(f"{of} {host.lower()}".encode()).hexdigest()[:8]


def held(net: Network) -> dict[str, tuple[str, Cdn]]:
    """Each host a CDN holds, lowercased, with that CDN's id and itself."""
    return {h.host.lower(): (i, c) for i, c in net.cdns.items() for h in c.hosts}


def entry(c: Cdn, h) -> str:
    """A host as a relay's line names it: a door's with its path."""
    return f"{h.host}/{h.path}" if c.kind == "door" and h.path else h.host


def _lists(net: Network, r: Relay, own: dict, path: str | None,
           holds: dict[str, tuple[str, Cdn]]) -> tuple[list[str], list[str]]:
    """A relay's cdn= and origin= entries: what it reports, in its order,
    that no CDN holds or one of its own of that kind does (a door's with the
    roster's path, else the one it reports), then the rest of its CDNs'
    hosts, a new one only with a CDN path to take."""
    mine = lambda h, kind: (x := holds.get(h.lower())) is None or (x[1].of == r.name and x[1].kind == kind)
    by = {h.host.lower(): entry(c, h) for c in net.cdns.values() if c.of == r.name for h in c.hosts
          if c.kind == "site" or h.path}
    cdn = [h for h in own.get("cdn_hosts", []) if mine(h, "site")]
    door = [by.get(o.split("/")[0].lower(), o) for o in doors(own) if mine(o.split("/")[0], "door")]
    reported = {h.lower() for h in fronts(own)}
    for c in net.cdns.values():
        if c.of != r.name:
            continue
        to = cdn if c.kind == "site" else door
        for h in c.hosts:
            if h.host.lower() not in {e.split("/")[0].lower() for e in to} and (path or h.host.lower() in reported):
                to.append(entry(c, h))
    return cdn, door


def _line(words: list[str], cdn: list[str], door: list[str], only: bool) -> list[str]:
    """A relay/1 line's words with its cdn=, origin= and cdn-only as given,
    each where the line had it, else where relay-entry puts it: cdn= before
    cdnpath=, origin= after it, cdn-only last."""
    want = {"cdn": f"cdn={','.join(cdn)}" if cdn else None, "origin": f"origin={','.join(door)}" if door else None,
            "cdn-only": "cdn-only" if only else None}
    out, seen = [], set()
    for w in words:
        k = w.split("=")[0] if "=" in w else w
        if k in want and (k != "cdn-only" or w == "cdn-only"):
            seen.add(k)
            out += [want[k]] if want[k] else []
        else:
            out.append(w)
    at = next((i for i, w in enumerate(out) if w.startswith("cdnpath=")), None)
    if want["cdn"] and "cdn" not in seen:
        out.insert(len(out) if at is None else at, want["cdn"])
        at = None if at is None else at + 1
    if want["origin"] and "origin" not in seen:
        out.insert(len(out) if at is None else at + 1, want["origin"])
    if want["cdn-only"] and "cdn-only" not in seen:
        out.append("cdn-only")
    return out


def advertised(net: Network, facts: dict) -> dict:
    """facts, each relay's CDNs as the manager tells its servers of them:
    its cdn_hosts, origin_host and cdn_only, and those words in its line,
    from its CDNs and what it reports that none holds (_lists); cdn-only as
    the roster's cdn_only says, else as it does, and never with no CDN left,
    which would leave its devices no link through it. What it reported stays
    in reported."""
    out, holds = dict(facts), held(net)
    for r in net.relay:
        if not (f := facts.get(r.name)):
            continue
        own = f.get("reported", f)
        cdn, door = _lists(net, r, own, f.get("cdn_path"), holds)
        only = (bool(own.get("cdn_only")) if r.cdn_only is None else r.cdn_only) and bool(cdn or door)
        if (cdn, door, only) == (own.get("cdn_hosts", []), doors(own), bool(own.get("cdn_only"))):
            continue
        new = {k: v for k, v in f.items() if k not in ("cdn_hosts", "origin_host", "cdn_only")}
        new["reported"] = {k: own[k] for k in ("cdn_hosts", "origin_host", "cdn_only") if k in own}
        new |= ({"cdn_hosts": cdn} if cdn else {}) | ({"origin_host": ",".join(door)} if door else {}) | (
            {"cdn_only": True} if only else {})
        if isinstance(f.get("line"), list):
            new["line"] = _line(f["line"], cdn, door, only)
        out[r.name] = new
    return out


def new_hosts(f: dict) -> set[str]:
    """The hosts a relay's advertised facts name that it never reported."""
    return set(fronts(f)) - set(fronts(f["reported"])) if "reported" in f else set()


def trial(net: Network, facts: dict, health: dict) -> dict[str, set[str]]:
    """Each relay's new CDN hosts (new_hosts) no canary has read through yet
    (its health's cdn_ok), which go out off devices' links."""
    facts = advertised(net, facts)
    return {r.name: hs for r in net.relay if r.name in facts
            and (hs := new_hosts(facts[r.name]) - set(health.get(r.name, {}).get("cdn_ok", [])))}


def paused(net: Network, facts: dict) -> dict[str, set[str]]:
    """The off= words each relay's paused CDNs give it: cdn:<host> for each
    of their hosts its line names."""
    facts, out = advertised(net, facts), {}
    for c in net.cdns.values():
        if c.paused and c.of in facts and isinstance(net.find(c.of), Relay):
            named = set(fronts(facts[c.of]))
            out.setdefault(c.of, set()).update(f"cdn:{h.host}" for h in c.hosts if h.host in named)
    return {r: ws for r, ws in out.items() if ws}


def server_hosts(net: Network, s: Server) -> list[str]:
    """A server's cdn_hosts: its CDNs' hosts, a paused one's left out."""
    return [h.host for c in net.cdns.values() if c.of == s.name and not c.paused for h in c.hosts]


def sni(net: Network, r: Relay) -> list[str]:
    """A relay's cdn_hosts as the manager sets them (0.28 and later): its
    HTTPS CDNs' hosts, a paused one's too, which its canaries still read
    through. A host it reports that no CDN holds isn't among them."""
    return [h.host for c in net.cdns.values() if c.of == r.name and c.kind == "site" for h in c.hosts]


def edges(net: Network, r: Relay) -> str | None:
    """A relay's http_origin_from as the manager sets it (0.28 and later): its
    door CDNs' edge addresses, each once, any if one says any. None while
    none of them has any, which leaves the relay's own."""
    got = [c.edges for c in net.cdns.values() if c.of == r.name and c.kind == "door" and c.edges is not None]
    if not got:
        return None
    return "any" if "any" in got else ",".join(dict.fromkeys(e for es in got for e in es))


def origins(net: Network, r: Relay, f: dict) -> list[str]:
    """A relay's http_origin_host as the manager sets it (0.28 and later),
    by its advertised facts f: its door CDNs' entries there, each with the
    roster's path, else the one the relay reports; a host it reports that no
    CDN holds isn't among them, as sni."""
    holds = held(net)
    return [o for o in doors(f) if (x := holds.get(o.split("/")[0].lower())) and x[1].of == r.name
            and x[1].kind == "door"]


def extras(net: Network) -> dict[str, dict] | None:
    """The servers' cdn_extra by host, sorted: the CDNs' hosts' extras and
    the roster's own for the hosts none holds. None, as the roster's own is,
    while no host has one: each server keeps its own."""
    mine = {h.host: h.extra for c in net.cdns.values() for h in c.hosts if h.extra is not None}
    if net.cdn_extra is None and not mine:
        return None
    return dict(sorted(({**(net.cdn_extra or {}), **mine}).items()))


def expand(net: Network, members: list[str]) -> list[str]:
    """A pool's members as the servers take them: a CDN as its hosts, but a
    paused server CDN's, in no cdn_hosts, as none."""
    out = []
    for m in members:
        if (c := net.cdns.get(m)) is None:
            hosts = [m]
        else:
            hosts = [] if c.paused and not isinstance(net.find(c.of), Relay) else [h.host for h in c.hosts]
        out += [h for h in hosts if h not in out]
    return out


def names(net: Network, hosts: set[str]) -> list[str]:
    """cdn_names' lines for the hosts given: each a named CDN holds, with
    that name, in the CDNs' order."""
    return [f"{h.host} {c.name}" for c in net.cdns.values() if c.name for h in c.hosts if h.host in hosts]


def warnings(net: Network, facts: dict, managed: set[str] | frozenset[str] = frozenset(),
             origin_relays: set[str] | frozenset[str] = frozenset()) -> dict[str, list[str]]:
    """What to say of each CDN, by its id, and of a relay, by its name: a
    door on a relay whose facts show no door; a host the relay's SNI names
    (its cdn_hosts) lack; a new host waiting for the relay's CDN path; one no
    canary covers; a relay with cdn_only and no CDN left; and a host a relay
    in managed (0.28 and later, whose cdn_hosts the manager sets) reports
    that no HTTPS CDN of it holds, or one in origin_relays (0.29 and later, whose
    http_origin_host it sets too) that no door CDN of it holds, which its
    next document drops."""
    adv, out, holds = advertised(net, facts), {}, held(net)
    watched = {w for c in net.canary for w in c.watches}
    for i, c in net.cdns.items():
        say, label, f = [], f"CDN {c.name or 'unnamed'} in front of {c.of}", facts.get(c.of)
        if c.of not in watched:
            say.append(f"{label}: no canary watches {c.of}, so nothing checks it")
        if f and isinstance(net.find(c.of), Relay):
            own, named = f.get("reported", f), set(fronts(adv[c.of]))
            if c.kind == "door" and "door" not in f and not own.get("origin_host"):
                say.append(f"{label}: {c.of}'s facts show no door (the http-origin profile): turn it on there")
            for h in c.hosts:
                if c.kind == "site" and h.host not in own.get("cdn_hosts", []):
                    say.append(f"{label}: {h.host} is not among {c.of}'s SNI names yet: the manager sets them, so it "
                               f"is once {c.of} applies its document" if c.of in managed else
                               f"{label}: {h.host} is not among {c.of}'s SNI names: have the CDN send the relay's "
                               "domain, or add it to the relay's cdn_hosts")
                if h.host not in named:
                    say.append(f"{label}: {h.host} waits for {c.of}'s CDN path in its facts, which its links take: "
                               f"{c.of} is on a borrowed site (a relay before 0.29): point a domain at it, set "
                               "installation.domains and update it")
        if say:
            out[i] = say
    for r in net.relay:
        if r.cdn_only and r.name in adv and not fronts(adv[r.name]):
            out[r.name] = [f"relay {r.name}: cdn_only, with no CDN to reach it through: devices get its own address "
                           "until one is added"]
        if r.name in managed and (f := facts.get(r.name)):
            mine = lambda h, kind: (x := holds.get(h.lower())) and x[1].of == r.name and x[1].kind == kind
            own = f.get("reported", f)
            for h, kind in [*((h, "site") for h in own.get("cdn_hosts", [])),
                            *((o.split("/")[0], "door") for o in doors(own) if r.name in origin_relays)]:
                if not mine(h, kind):
                    names = "accepted" if kind == "site" else "door's"
                    out.setdefault(r.name, []).append(f"the next Publish drops {h} from {r.name}'s {names} names "
                                                      "unless you make it a CDN")
    return out


def _clean(name: str, taken: set[str]) -> str | None:
    """A name from before 0.28, which any characters made, as cdn_names takes
    one, unlike any taken (lowercased); None if nothing of it is left."""
    base = re.sub(r"[^A-Za-z0-9._ -]", "-", name).strip()[:32].strip()
    for n in range(1, 100):
        got = base if n == 1 else f"{base[:29].strip()} {n}"
        if re.fullmatch(CDN_NAME, got) and got.lower() not in taken:
            return got
    return None


def normalize(r: dict) -> None:
    """A roster, as a dict, with what a CDN's hosts held moved to it: their
    extras out of cdn_extra, their pool places to the CDN, and a relay's
    off=cdn:<host> to its CDN's pause. So naming a host as a CDN keeps all."""
    holds = {h["host"].lower(): (i, c, h) for i, c in r.get("cdns", {}).items() for h in c.get("hosts", [])}
    for h in list(r.get("cdn_extra") or {}):
        if x := holds.get(h.lower()):
            extra = r["cdn_extra"].pop(h)
            x[2]["extra"] = extra if x[2].get("extra") is None else x[2]["extra"]
    r["pools"] = {p: list(dict.fromkeys(holds[m.lower()][0] if m.lower() in holds else m for m in ms))
                  for p, ms in r.get("pools", {}).items()}
    for x in r.get("relay", []):
        kept = []
        for w in x.get("off", []):
            if w.startswith("cdn:") and (c := holds.get(w[4:].lower())) and c[1]["of"] == x["name"]:
                c[1]["paused"] = True
            else:
                kept.append(w)
        x["off"] = kept


def _seed(door) -> list[str] | str | None:
    """A door CDN's edge addresses as its relay's facts give its door's (from):
    any, or each address; None for none, or for any the roster refuses."""
    got = door.get("from") if isinstance(door, dict) else None
    if got == "any":
        return "any"
    try:
        return [check_edge(e) for e in got] or None if isinstance(got, list) else None
    except (TypeError, ValueError):
        return None


def upgrade(r: dict, facts: dict[str, dict]) -> dict:
    """A roster from before 0.28, as a dict, with CDNs, by the facts kept for
    its relays: each server's cdn_hosts a CDN of it each, unnamed; each host a
    relay reports a CDN of it of that one host, named as its cdn_names named
    it, a door where its facts name the host after origin=, its edges the
    door's (from), else HTTPS. A relay of 0.28 then takes its cdn_hosts and
    http_origin_from from them as it had them. A door's path stays the
    relay's (none of the roster's). A host two relays' facts report, or one
    reports both ways, is left out, its name too: render would give devices
    something else. Then normalize. One of 0.28, which has cdns, comes back
    as it was: a host reported since stays out of every CDN, for the
    operator to name."""
    first, cdns = "cdns" not in r, r.setdefault("cdns", {})
    hosts = {h["host"].lower() for c in cdns.values() for h in c.get("hosts", [])}
    for s in r.get("server", []):
        for h in s.pop("cdn_hosts", None) or []:
            if h.lower() not in hosts and re.fullmatch(CDN_HOST, h):
                cdns[made_id(s["name"], h)] = {"kind": "site", "of": s["name"], "hosts": [{"host": h}]}
                hosts.add(h.lower())
    relays = [x["name"] for x in r.get("relay", [])]
    reporters = Counter(h.lower() for n in relays for h in set(fronts(facts.get(n) or {})))
    taken = {c["name"].lower() for c in cdns.values() if c.get("name")}
    for x in r.get("relay", []):
        f = facts.get(x["name"]) or {}
        sites, gates = {h.lower() for h in f.get("cdn_hosts", [])}, {o.split("/")[0].lower() for o in doors(f)}
        names = {h.lower(): n for h, n in (x.pop("cdn_names", None) or {}).items()}
        for h in fronts(f) if first else []:
            k = h.lower()
            if k in hosts or reporters[k] != 1 or (k in sites) == (k in gates) or not re.fullmatch(CDN_HOST, h):
                continue
            name = _clean(names[k], taken) if k in names else None
            taken |= {name.lower()} if name else set()
            c = cdns[made_id(x["name"], h)] = {"name": name, "kind": "site" if k in sites else "door", "of": x["name"],
                                               "hosts": [{"host": h}]}
            if c["kind"] == "door" and (e := _seed(f.get("door"))):
                c["edges"] = e
            hosts.add(k)
    normalize(r)
    return r
