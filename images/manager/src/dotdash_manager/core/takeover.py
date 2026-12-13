"""takeover: a machine set up by hand starts following the manager and keeps
what it holds, so devices notice nothing: same links, same subscription URLs,
same relay ids.

Its script (core.join.takeover) prints, between BEGIN and END, each name its
bundle lets a document manage (MANAGED) that the machine has, as `parameter
<name> <base64>` or `secret <name> <base64>`, a relay's own name among them.
read() takes that back, reported() writes it as render writes a document, for
Apply to show the machine's first document against, and server(), relay()
and canary() fill the draft's roster from it:

- a server: its group (its name), the group's keys and relay_seed (so relays
  keep their ids there), its devices with their ids and desktops (so devices
  keep their links), its pools' members, the network's settings from the
  first server taken over, and each relay's standby, off= and split from its relay_flags, which
  become the relay's own, and the relays' order from its relays;
- a relay: the groups its servers lines name, server_link, ipv6,
  tunnel_group, via, via_link, via_fingerprint and cdn_only; each of its
  cdn_hosts an HTTPS CDN of it and each of its http_origin_host a door CDN of
  it, unnamed, and its http_origin_from its door CDNs' edges where they have
  none, so a document of 0.28 and later sets what it has. Its own keys,
  name and nonce stay where they are, so its relay/1 line does;
- a canary: its id, which the servers let it in by, in its one target's
  group (it watches what its ticket names);
- acme-dns: its register_token, the manager's from then on. Its zone,
  nameserver, address and api_tls, which its bundle doesn't let a document
  manage, come with its facts.

Relays first, then servers: a server's relays come from its relays' facts,
and its relay_flags pin relays already in the draft.
"""

import base64
import binascii
import json
import re
import uuid

from .. import Refused
from .cdns import made_id
from .keys import SHARED_KEYS, at_relay, new_id, public_key, xray_id
from .render import flags_line
from .roster import CDN_HOST, COVER_APPS, PRODUCTS, check_edge, device

BEGIN, END = "dotdash-read", "dotdash-read-end"
# Each bundle's managed lists (manifest.yaml), the names a takeover reads.
MANAGED = {
    "server": (("servers", "name", "relays", "relay_flags", "cdn_hosts", "cdn_extra", "cdn_names",
                "pools", "subscription", "subscription_refresh", "direct", "reality_second_key", "hello_split",
                "subscription_issued"),
               ("vless_clients", "reality_key", "vless_seed", "reality_short_id", "xhttp_path", "kcp_seed",
                "subscription_key", "relay_seed", "relays", "reality_key_second", "reality_short_id_second",
                "hysteria2_key", "hysteria2_seed", "acme_dns", "subscription_signing_key")),
    "relay": (("ipv6", "server_link", "via_link", "via_fingerprint", "tunnel_group", "name", "cdn_hosts",
               "http_origin_from", "http_origin_host", "cdn_only"), ("servers", "via", "acme_dns")),
    "canary": ((), ("targets",)),
    "utility": ((), ("register_token",)),
    # dotdash-utils' cover apps manage nothing yet: a takeover reads nothing.
    **{a: ((), ()) for a in COVER_APPS},
}
# Read with them (a relay before 0.28 manages no name, but has one) and kept
# out of the report: a relay's own name, which its relay/1 line and its id on
# the servers carry, and which its document names only once a rename sets its
# link_name.
OWN = {"relay": ("name",)}
# A server released before relay ids has no relay_seed, and one before
# Hysteria2 passwords no hysteria2_key or hysteria2_seed: the manager's own go.
OPTIONAL = ("relay_seed", "hysteria2_key", "hysteria2_seed")


def command(kind: str) -> str:
    """What a takeover script runs to print its read section: every managed
    parameter morzer gives and every managed secret the machine has rendered."""
    product, (params, secrets) = PRODUCTS[kind], MANAGED[kind]
    return "\n".join([
        f"echo {BEGIN} {kind}",
        f"for n in {' '.join(params)}; do",
        f'  if v=$(morzer --product {product} config get "$n" 2>/dev/null); then',
        "    printf 'parameter %s %s\\n' \"$n\" \"$(printf %s \"$v\" | base64 | tr -d '\\n')\"",
        "  fi",
        "done",
        f"for n in {' '.join(secrets)}; do",
        f'  if [ -e "/run/{product}/secrets/$n" ]; then',
        f"    printf 'secret %s %s\\n' \"$n\" \"$(base64 <\"/run/{product}/secrets/$n\" | tr -d '\\n')\"",
        "  fi",
        "done",
        f"echo {END}",
    ])


def read(output: str, kind: str) -> dict[str, dict[str, str]]:
    """What a takeover script read, decoded: its parameters and secrets by
    name. Refused when its output has no read section for kind, or a line no
    script prints; the reason never names a value."""
    lines = output.splitlines()
    if f"{BEGIN} {kind}" not in lines:
        other = next((line.split()[1:2] for line in lines if line.startswith(f"{BEGIN} ")), None)
        raise Refused(f"the machine read as a {other[0]}, not a {kind}" if other else
                      "the script printed no read section: it stopped before it")
    start = lines.index(f"{BEGIN} {kind}")
    if END not in lines[start:]:
        raise Refused("the script stopped in its read section")
    end = lines.index(END, start)
    params, secrets = MANAGED[kind]
    allowed = {"parameter": params, "secret": secrets}
    got: dict[str, dict[str, str]] = {"parameters": {}, "secrets": {}}
    for line in lines[start + 1:end]:
        words = line.split(" ")
        if len(words) not in (2, 3) or words[1] not in allowed.get(words[0], ()):
            raise Refused(f"the read has a line no takeover script prints: {' '.join(words[:2])[:80]!r}")
        try:
            value = base64.b64decode(words[2] if len(words) == 3 else "", validate=True).decode()
        except (binascii.Error, UnicodeDecodeError):
            raise Refused(f"the read's {words[1]} is not base64 of text") from None
        got[f"{words[0]}s"][words[1]] = value
    return got


def _text(value: str) -> str:
    """A value as render writes one: comment and blank lines out, each line's
    words one space apart."""
    return "\n".join(" ".join(line.split()) for line in value.splitlines()
                     if line.strip() and not line.lstrip().startswith("#"))


def _hosts(value: str) -> list[str]:
    return [h for h in re.split(r"[\s,]+", value) if h and h != "none"]


def _words(value: str) -> list[list[str]]:
    return [line.split() for line in _text(value).splitlines()]


def extras(text: str) -> dict:
    """cdn_extra's objects by host, as "<host> <JSON object>" across lines if
    need be; one that isn't JSON ends it."""
    text, out, at, word = re.sub(r"(?m)^\s*#.*$", "", text), {}, 0, re.compile(r"\s*(\S+)\s*").match
    while m := word(text, at):
        if m[1] == "none":
            at = m.end()
            continue
        try:
            out[m[1]], at = json.JSONDecoder().raw_decode(text, m.end())
        except json.JSONDecodeError:
            break
    return out


def flag_words(text: str) -> dict[str, list[str]]:
    """relay_flags' well-formed flags by relay name, each once, in the order
    written, as client-config's flags_of and subscription.sh take them:
    standby, split, each off= path as off=<path> and each via= relay as
    via=<relay>."""
    out: dict[str, list[str]] = {}
    for f in (line.split() for line in re.sub("#.*", "", text).splitlines()):
        for w in f[1:]:
            if w in ("standby", "split"):
                words = [w]
            elif re.fullmatch(r"off=[A-Za-z0-9.:,-]+", w):
                words = [f"off={p}" for p in w[4:].split(",") if p]
            elif re.fullmatch(r"via=[A-Za-z0-9._,-]+", w):
                words = [f"via={v}" for v in w[4:].split(",") if v and v != f[0]]
            else:
                continue
            have = out.setdefault(f[0], [])
            have += [x for x in words if x not in have]
    return out


# Parameters render writes in a shape of its own.
WRITTEN = {
    "cdn_hosts": lambda v: ",".join(_hosts(v)) or "none",
    "http_origin_from": lambda v: ",".join(_hosts(v)) or "none",
    "http_origin_host": lambda v: ",".join(_hosts(v)) or "none",
    "cdn_extra": lambda v: "\n".join(f"{h} {json.dumps(x)}" for h, x in extras(v).items()) or "none",
    "relay_flags": lambda v: "\n".join(
        line for n, ws in flag_words(v).items()
        if (line := flags_line({"name": n}, {w[4:] for w in ws if w.startswith("off=")}, "split" in ws,
                               "standby" in ws, [w[4:] for w in ws if w.startswith("via=")]))),
}


def reported(kind: str, got: dict[str, dict[str, str]]) -> dict:
    """What the machine holds as a document, written as render writes one, so
    Apply shows only what its first document changes. A text parameter left
    at its default, comments alone, is left out, as one unset."""
    out: dict[str, dict[str, str]] = {}
    for section, values in got.items():
        for name, value in values.items():
            if name in OWN.get(kind, ()):
                continue
            value = (WRITTEN.get(name, _text) if section == "parameters" else _text)(value)
            if value:
                out.setdefault(section, {})[name] = value
    return out


def clients(text: str) -> tuple[dict[str, str], int, set[str]]:
    """vless_clients' ids by name, how many lines name nobody, and the names
    whose line says desktop."""
    ids, unnamed, desktops = {}, 0, set()
    for fields in _words(text):
        try:
            uuid.UUID(fields[0])
        except ValueError:
            raise Refused("a line of the server's vless_clients does not start with a UUID") from None
        if len(fields) < 2:
            unnamed += 1
        elif not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,31}", fields[1]):
            raise Refused(f"the server's vless_clients names {fields[1]!r}, which is not a name the draft can hold")
        elif fields[1] in ids:
            raise Refused(f"the server's vless_clients names {fields[1]} twice")
        else:
            ids[fields[1]] = fields[0]
            if fields[2:3] == ["desktop"]:
                desktops.add(fields[1])
    return ids, unnamed, desktops


def _group(r: dict, name: str) -> dict:
    """The roster's group of that name, added with no device if it lacks one;
    a server naming no group stays in the only one beside a second."""
    found = next((g for g in r["group"] if g["name"] == name), None)
    if found is None:
        if len(r["group"]) == 1:
            for s in r["server"]:
                s["group"] = s["group"] or r["group"][0]["name"]
        r["group"].append(found := {"name": name, "devices": []})
    return found


def server(r: dict, keys: dict, ids: dict, name: str, got: dict, group: str | None,
           live: dict[str, dict]) -> tuple[dict, list[str]]:
    """The server's [[server]], with its group, keys and devices into r, keys
    and ids, and what to say. live: the live groups' keys, which a server
    taken over must hold, as another taken over of its group must."""
    p, s = got["parameters"], got["secrets"]
    own = _text(p.get("name", ""))
    group = group or (own if own not in ("", "none") else None)
    if group is None:
        raise Refused(f"{name}'s name is none, which names no group: give the ticket its group")
    taken = {k: s[k].strip() for k in SHARED_KEYS if k in s}
    if lacking := [k for k in SHARED_KEYS if k not in taken and k not in OPTIONAL]:
        raise Refused(f"{name} holds no {', '.join(lacking)}: is it a dotdash server?")
    if bad := [k for k, v in taken.items() if not v or any(c.isspace() for c in v)]:
        raise Refused(f"{name}'s {', '.join(bad)} is empty or more than one word")
    try:
        public_key(taken["reality_key"])
    except (ValueError, binascii.Error):
        raise Refused(f"{name}'s reality_key is not an X25519 private key") from None
    g, said = _group(r, group), []
    first_group = r["group"][0]["name"]
    others = [x["name"] for x in r["server"] if x["name"] != name and x.get("id") and (x["group"] or first_group) == group]
    held, by = (live[group], "are live") if group in live else (keys.get(group), f"{others[0]} holds") if others else (None, "")
    if held and any(held.get(k) != v for k, v in taken.items()):
        raise Refused(f"{name}'s keys differ from {group}'s, which {by}: a group's servers share its keys")
    keys[group] = {**keys.get(group, {}), **taken}

    found, unnamed, desktops = clients(s.get("vless_clients", ""))
    canaries = {c["name"] for c in r["canary"]}
    for d, i in found.items():
        if d.startswith(("relay-", "canary-")):
            continue
        key = device(d, group)
        if held and d in g["devices"] and ids.get(key) != i:
            raise Refused(f"{d} has one id on {name} and another where {group}'s keys came from: renew it on one first")
        # One id twice would be one device twice to a relay serving both, which refuses it.
        if twin := next((k for k, v in ids.items() if k != key and xray_id(v) == xray_id(i)), None):
            raise Refused(f"{name} lets in {d} by the id of {twin}, which a relay serving both refuses: renew it on "
                          "one first")
        if d not in g["devices"]:
            g["devices"].append(d)
        ids[key] = i
        if d in desktops and key not in r["desktops"]:
            r["desktops"].append(key)
    if new := [d for d in g["devices"] if d not in found]:
        said.append(f"new to {name}, so its links through it are new: {', '.join(new)}")
    if relays := [d for d in found if d.startswith("relay-")]:
        said.append("a relay's client of a release before relay ids, which goes: relays come in by the ids the "
                    f"servers derive: {', '.join(relays)}")
    if lost := [d for d in found if d.startswith("canary-") and d[7:] not in canaries]:
        said.append(f"a canary not taken over yet, whose line goes unless it is: {', '.join(lost)}")
    if unnamed:
        said.append(f"{unnamed} line(s) of its vless_clients name no device, and go")

    # The network's settings, from the first server taken over.
    first = not any(x.get("id") for x in r["server"] if x["name"] != name)
    # Its pools name its own devices, which are this group's: each group's
    # servers' members join the network's pools.
    if "pools" in p:
        for f in _words(p["pools"]):
            members = r["pools"].setdefault(f[0], [])
            members += [m for m in (device(m, group) if m in found else m for m in f[1:]) if m not in members]
    for key, value in (("subscription", {"true": True, "false": False}.get(_text(p.get("subscription", "")))),
                       ("direct", {"true": True, "false": False}.get(_text(p.get("direct", "")))),
                       ("cdn_extra", extras(p["cdn_extra"]) if "cdn_extra" in p else None)):
        if value is None:
            continue
        if first:
            r[key] = value
        elif key == "direct":
            # A group may differ: its own, or none where it matches.
            g["direct"] = None if value == r["direct"] else value
        elif r[key] != value:
            said.append(f"{key}: {name}'s differs from the network's, which the first server taken over gave and "
                        "Publish sets on it")

    # Each relay of its group: its pins from relay_flags, and the order it lists them in, which devices' links follow.
    flags = flag_words(p.get("relay_flags", ""))
    order = [w[1] for w in _words(s.get("relays") or p.get("relays", "")) if w[0] == "relay/1" and len(w) > 1]
    mine = {x["name"]: x for x in r["relay"]}
    for n in {*order, *flags} & set(mine):
        ws = flags.get(n, [])
        # Standby per group, as each group's servers have it: true where it is
        # in every group the relay serves.
        served = set(mine[n].get("groups") or [x["name"] for x in r["group"]])
        was = mine[n].get("standby", False)
        standby = set(served) if was is True else set(was or ())
        (standby.add if "standby" in ws else standby.discard)(group)
        mine[n].update(standby=True if standby >= served else sorted(standby) or False, split="split" in ws,
                       off=sorted(w[4:] for w in ws if w.startswith("off=")))
    if missing := [n for n in dict.fromkeys([*order, *flags]) if n not in mine]:
        said.append(f"relays not taken over yet, which leave {group}'s relays and relay_flags at Publish: "
                    f"{', '.join(missing)}: take them over first, then {name} again")
    r["relay"].sort(key=lambda x: order.index(x["name"]) if x["name"] in order else len(order))
    # Its cdn_hosts, each a CDN of it, unnamed, where no CDN holds it yet.
    held = {h["host"].lower() for c in r["cdns"].values() for h in c["hosts"]}
    for h in _hosts(p.get("cdn_hosts", "")):
        if h.lower() not in held and re.fullmatch(CDN_HOST, h):
            r["cdns"][made_id(name, h)] = {"kind": "site", "of": name, "hosts": [{"host": h}]}
            held.add(h.lower())
        elif h.lower() not in held:
            said.append(f"its cdn_hosts names {h!r}, which is no host name: it goes")
    return {"name": name, "group": group}, said


def relay(r: dict, name: str, got: dict) -> tuple[dict, list[str]]:
    """The relay's [[relay]], its groups into r, and what to say."""
    p, s = got["parameters"], got["secrets"]
    own = _text(p.get("name", ""))
    if own != name:
        raise Refused(f"this relay names itself {own}: take it over as {own}, the name its relay/1 line and its id on "
                      "the servers carry" if own else f"{name} has no name: is it a relay of 0.19 or later?")
    groups = [w[1] for w in _words(s.get("servers", "")) if w[0] == "server/1" and len(w) > 1]
    for g in groups:
        _group(r, g)
    if not r["group"]:
        raise Refused(f"{name} serves no group yet (its servers is empty), and the draft has none: take over a server "
                      "first")
    names, said = {x["name"] for x in r["relay"]}, []
    via = [w[1] for w in _words(s.get("via", "")) if w[0] == "relay/1" and len(w) > 1]
    if missing := [v for v in via if v not in names]:
        said.append(f"goes via {', '.join(missing)}, not taken over yet: take them over first, then {name} again, or "
                    "its via changes at Publish")
    ipv6 = _text(p.get("ipv6", "")) or "allow"
    if not any(x.get("id") for x in r["relay"] if x["name"] != name):
        r["ipv6"] = ipv6
    # Its cdn_hosts, each an HTTPS CDN of it, unnamed, and its
    # http_origin_host each a door CDN of it, its path staying the relay's,
    # where no CDN holds it yet; and its http_origin_from its door CDNs'
    # edges where they have none: a relay of 0.28 takes cdn_hosts and
    # http_origin_from from them, one of 0.29 http_origin_host too.
    held = {h["host"].lower() for c in r["cdns"].values() for h in c["hosts"]}
    for kind, key, h in [*(("site", "cdn_hosts", h) for h in _hosts(p.get("cdn_hosts", ""))),
                         *(("door", "http_origin_host", o.split("/")[0]) for o in _hosts(p.get("http_origin_host", "")))]:
        if h.lower() not in held and re.fullmatch(CDN_HOST, h):
            r["cdns"][made_id(name, h)] = {"kind": kind, "of": name, "hosts": [{"host": h}]}
            held.add(h.lower())
        elif h.lower() not in held:
            said.append(f"its {key} names {h!r}, which is no host name: it goes")
    edges = _hosts(p.get("http_origin_from", ""))
    try:
        edges = None if not edges else "any" if edges == ["any"] else [check_edge(e) for e in edges]
    except ValueError:
        said.append("its http_origin_from is not any, none or addresses: its door CDNs keep their edges")
        edges = None
    for c in r["cdns"].values():
        if edges and c["of"] == name and c["kind"] == "door" and c.get("edges") is None:
            c["edges"] = edges
    return {"name": name, "groups": groups or None, "server_link": _text(p.get("server_link", "")) or "xhttp-reality",
            "tunnel_group": [g for g in _text(p.get("tunnel_group", "")).split(",") if g] or None, "ipv6": None if ipv6 == r["ipv6"] else ipv6,
            "via": [v for v in via if v in names], "via_link": _text(p.get("via_link", "")) or "reality",
            "via_fingerprint": _text(p.get("via_fingerprint", "")) or "chrome",
            # Its cdn_only on: off, a pin the roster has stays.
            **({"cdn_only": True} if _text(p.get("cdn_only", "")) == "true" else {})}, said


def canary(r: dict, ids: dict, name: str, got: dict, watches: str | list[str] | None,
           held: dict[str, str] | None = None) -> tuple[dict, list[str]]:
    """The canary's [[canary]], its id into ids, and what to say: the id of
    its targets' first line (canary-config's or relay-entry's), as
    canary-<name>, which the copy keeps as canary-<name>@<group> of its
    target's group (app.aggregate.Copy). A relay's line carries the id at its
    group's relays (keys.at_relay) of one in held (an id: the relay_seed it
    derives under): that one. A relay's line whose id is none in held and
    derives from none gets a new id, as no server may ever take an id relays
    held. A device whose id is the canary's was its line on the servers: it
    goes, and the servers name the id canary-<name> from then on."""
    if not watches:
        raise Refused(f"give the ticket what {name} watches: a server or relay's name")
    line = next((w for w in _words(got["secrets"].get("targets", "")) if w[0] == "canary/1" and len(w) > 8), [""] * 9)
    i, said = line[8], []
    try:
        uuid.UUID(i)
    except ValueError:
        raise Refused(f"{name} holds no targets line with an id: is it a dotdash canary of 0.24 or later?") from None
    held = held or {}
    if i.lower() not in {o.lower() for o in held}:
        if own := next((o for o, seed in held.items() if at_relay(seed, o) == i.lower()), None):
            i = own
        elif (at := line[1].rpartition("@")[0]) in {x["name"].lower().replace(".", "-").replace("_", "-") for x in r["relay"]}:
            i = new_id(ids)
            said.append(f"{name}'s line for {at} carries an id at relays that derives from no id its servers reported: "
                        "it gets a new one at Publish")
    for g in r["group"]:
        for d in list(g["devices"]):
            if (k := device(d, g["name"])) not in ids or xray_id(ids[k]) != xray_id(i):
                continue
            g["devices"].remove(d)
            r["desktops"] = [x for x in r["desktops"] if x != k]
            r["pools"] = {p: [m for m in ms if m != k] for p, ms in r["pools"].items()}
            said.append(f"{d}, a device of {g['name']}, has {name}'s id: it goes, and the servers know the id as "
                        f"canary-{name} from Publish on")
    ids[f"canary-{name}"] = i
    return {"name": name, "watches": watches}, said


def utility(passwords: dict, name: str, got: dict) -> tuple[dict, list[str]]:
    """acme-dns's [[utility]], and what to say: the register_token it holds
    into passwords, the manager's from then on, so its first document changes
    nothing and whatever registers with it goes on; one unset, or shorter
    than the 32 characters its bundle asks of one set by hand, gives way to
    the manager's own (keys.fill). A release before dotdash-utils 0.4.0
    renders no register_token, and publishes no facts."""
    if "register_token" not in got["secrets"]:
        return {"name": name}, [("it runs a dotdash-utils release before 0.4.0, which publishes no facts and takes no "
                                 "token: update it, and the manager follows it from then on")]
    held = got["secrets"]["register_token"].strip()
    if re.fullmatch(r"\S{32,}", held):
        passwords[name] = held
        return {"name": name}, []
    return {"name": name}, [("its register_token is shorter than 32 characters or more than one word: its first "
                             "document brings the manager's own")] if held else []
