"""Apply: what Publish would send, machine by machine, against the last
document each machine was sent, or for a machine taken over and never sent
one, against what it held (Observed.reported), with nothing secret in it; and
a device's links as its servers serve them.

A takeover's goal is an empty diff: the first document sets what the machine
has already. What it can't keep shows with the reason the manager owns it
(OWNED), and Publish waits while a machine taken over waits for facts: a
server rendered without a relay's facts would leave its line out.

Publish sends exactly the preview the operator saw: it names the draft's
revision and the preview's digest, and is refused when either has moved (new
facts can change a render between the preview and the click). The verdicts
are judged as the last observe round judged them, for the roster rendered:
judging again on a copy of the record changes nothing it read, as a reading
counts once.

Where the draft moves more than one machine to a named release, Publish
starts a rollout (planned, app.rollout): the preview, as every render, gives
the machines of its later waves the release they had (release_now), and says
the waves.

The diff never carries a secret. A document's secrets section is what each
bundle's secrets.schema.yaml declares, so every value there shows as a
fingerprint, but for the lines named in KEYED, which show by device, relay or
group name. Parameters show old → new.
"""

import copy
import hashlib
import json
import re
from typing import Literal

from pydantic import BaseModel

from ..adapters.morzer import KEEP
from ..core import cdns, health
from ..core.render import applied_keys, kept_pools, render, subscription_urls
from ..core.roster import Machine, Network
from . import acme, rollout
from .aggregate import Aggregate, Copy, Observed, Published, Registration, Rollout
from .views import carried

# Lines of a document's value, by the word naming each: a device in
# vless_clients, a relay in relays and via, a group in a relay's servers, a
# relay in relay_flags, a pool in pools, a CDN in cdn_extra.
KEYED = {"vless_clients": 1, "relays": 1, "via": 1, "servers": 1, "relay_flags": 0, "pools": 0, "cdn_extra": 0}
# Those whose lines hold names, flags and hosts alone, shown whole.
SHOWN = {"relay_flags", "pools", "cdn_extra"}


def digest(doc: dict) -> str:
    return hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()


def fingerprint(value: str) -> str:
    """Eight characters that tell a secret from another and say nothing of it:
    every secret a document carries is a key, an id or a token, too long to guess."""
    return hashlib.sha256(value.encode()).hexdigest()[:8]


# Why the first document changes what a machine taken over held: what the
# manager makes each of these from.
OWNED = {
    ("parameters", "servers"): "self, then the group's other servers, by the domains their facts give",
    ("parameters", "name"): "a server's group, or the name a relay's devices see, once Rename set it",
    ("parameters", "relays"): "sent in the parameter as well as the secret to a server of 0.20, which reads the "
                              "parameter alone, or one whose release isn't known yet",
    ("secrets", "relays"): "a line for each relay serving its group, from the relay's facts, in the draft's order: "
                           "a relay not taken over, or whose facts aren't in, has none",
    ("parameters", "relay_flags"): "each relay's standby, off= and split, as taken over or as its canaries find, "
                                   "and its via",
    ("secrets", "vless_clients"): "its group's devices and canaries, each with its id",
    ("parameters", "pools"): "the network's pools, as the first server taken over had them",
    ("parameters", "subscription"): "the network's, as the first server taken over had it",
    ("parameters", "direct"): "the network's, as the first server taken over had it",
    ("parameters", "subscription_refresh"): "the network's, as Settings, Network give it",
    ("parameters", "cdn_extra"): "the network's, as the first server taken over had it, and the CDNs' extras",
    ("parameters", "cdn_names"): "the names of the CDNs its devices' links go through, as CDNs gives them",
    ("parameters", "cdn_hosts"): "its CDNs' hosts, as CDNs gives them: a relay's, its HTTPS CDNs'",
    ("parameters", "http_origin_from"): "its door CDNs' edge addresses, as CDNs gives them",
    ("parameters", "http_origin_host"): "its door CDNs' hosts, as CDNs gives them",
    ("parameters", "cdn_only"): "the relay's cdn_only, as Machines sets it, else its own",
    ("secrets", "servers"): "a line for each group it serves, from the servers that applied the group's keys",
    ("secrets", "via"): "the relay/1 lines of the relays it goes through, from their facts",
    ("release", "release"): "its release as Machines sets it, else its kind's under Settings, Network, or every "
                            "machine's held there",
}
# A vless_clients line the draft holds no name for, by the name's prefix.
LINES = {"relay-": "a relay's client of a release before relay ids: relays come in by the ids the servers derive",
         "canary-": "a canary's: take the canary over to keep it"}


class Change(BaseModel):
    section: Literal["parameters", "secrets", "release"]
    # The document's name: subscription, reality_key, vless_clients.
    name: str
    # The device, relay, group, pool or CDN a line of it is about.
    item: str | None = None
    kind: Literal["added", "removed", "changed"]
    summary: str
    # Why the manager's value replaces what a machine taken over held.
    reason: str | None = None


class MachineChanges(BaseModel):
    name: str
    kind: str
    # first: its first document; changed: one that differs from the last it
    # was sent; unchanged: none to send; waiting: render waits for facts (see
    # waiting); not joined; removed: in live and not the draft, it keeps what
    # it applied and its document is no longer renewed.
    state: Literal["first", "changed", "unchanged", "waiting", "not joined", "removed"]
    # What changes shows against: the last document sent, or for a machine
    # taken over and sent none, what it held, so its first changes nothing
    # when nothing shows.
    against: Literal["last", "reported"] | None = None
    changes: list[Change] = []
    # The document Publish sends it, as a digest.
    digest: str | None = None


class Preview(BaseModel):
    revision: int
    # What Publish names: every document it sends, by machine.
    digest: str
    # Whether the draft differs from live, documents or not.
    edited: bool
    machines: list[MachineChanges]
    waiting: list[str]
    verdicts: list[str]
    # Why Publish would be refused now, whatever the preview.
    blocked: list[str]
    # The waves the release changes go out in (planned): empty, at once.
    waves: list[list[str]] = []


class Sent(BaseModel):
    """What publishing one machine's document came to: its serial, or why not."""
    name: str
    serial: int | None = None
    error: str | None = None


def facts(net: Aggregate) -> dict:
    """The facts the last round rendered from: each machine's last good, no
    older than KEEP, from the installation it has now (Morzer.gather)."""
    o, ids = net.observed, {m.name: m.id for m in net.machines()}
    return {n: k.facts for n, k in o.facts.items() if k.id == ids.get(n) and o.at - k.at <= KEEP}


def verdicts(roster: Network, facts: dict, o: Observed) -> tuple[set[str], dict, dict, set[str], dict, list[str]]:
    """The canaries' verdicts for roster as of the last round: the relays to
    leave out (burnt, and spares held), the paths off, the spares standing in,
    who gets the hello split, the relays hidden from some pools alone (each
    with its pools), and what to say. The paths off take the CDN hosts in
    trial too (cdns.trial): new to their relay's line, read through by no
    canary yet."""
    h = copy.deepcopy(o.health)
    burnt, said = health.judge(roster, facts, h, o.rows, o.at)
    hidden, more = health.pooled(roster, facts, h, burnt)
    said += more
    held, stands, more = health.spares(roster, facts, h, burnt, hidden)
    said += more
    off, more = health.blocked(roster, facts, h, burnt)
    said += more
    for r, hs in cdns.trial(roster, facts, h).items():
        off.setdefault(r, set()).update(f"cdn:{x}" for x in hs)
    split, more = health.splits(roster, h, burnt)
    return burnt | held, off, stands, split, hidden, said + more


def documents(c: Copy, facts: dict, o: Observed, ceiling: int = health.RUNNING,
              registrations: dict[str, Registration] | None = None) -> tuple[dict, list[str], list[str]]:
    out, off, stands, split, hidden, said = verdicts(c.roster, facts, o)
    docs, waiting = render(c.roster, c.state(o.split), facts, out, off, stands, split,
                           health.failing(c.roster, o.health, o.rows, ceiling), hidden, takes_name(c.roster, o.rows),
                           takes_cdn_names(c.roster, o.rows), takes_relay_cdns(c.roster, o.rows),
                           takes_relay_fronts(c.roster, o.rows))
    # The relays go in the parameter too only for a server that may read it
    # alone (render): one whose fleet row says 0.21 or later reads the secret,
    # so it gets the parameter unset, which it would read in the secret's place.
    for s in c.roster.server:
        if (d := docs.get(s.name)) and reads_relays_secret(o.rows.get(s.name)) and d["parameters"].pop("relays", None):
            d.setdefault("unset", {}).setdefault("parameters", []).append("relays")
    # Each server's and relay's parent's acme-dns registration, once the
    # parent's CNAME was seen pointing at it (app.acme), where the manager
    # follows acme-dns: until then a machine keeps the acme_dns it has. A
    # machine still under another cert_issuer gets it too, so that switching
    # it to acme-dns finds the secret its Caddy needs in place: nothing reads
    # it until then. Only one whose facts name its cert_issuer (0.31 and
    # later), a release that declares the secret.
    for m in [*c.roster.server, *c.roster.relay] if c.roster.utility else []:
        if (d := docs.get(m.name)) is None or "cert_issuer" not in (f := facts.get(m.name) or {}):
            continue
        under = acme.parent_of(f, m.kind)
        parent = under or acme.parent(str(f.get("domain" if m.kind == "server" else "site") or ""))
        r = (registrations or {}).get(parent) if parent else None
        if r and r.verified_at:
            d.setdefault("secrets", {})["acme_dns"] = acme.secret(r)
        elif under:
            waiting.append(f"{m.name}: gets acme_dns once _acme-challenge.{parent} points at {r.fulldomain}" if r
                           else f"{m.name}: gets acme_dns once the manager holds a registration for {parent}: "
                                "acme-dns's page")
    for m in releasing(c.roster):
        if (d := docs.get(m.name)) is None or not (want := release_now(c.roster, o, m)):
            continue
        # A morzer before 0.21 refuses a document carrying release whole; with
        # no row read, the manager can't tell which it has.
        if takes_release(row := o.rows.get(m.name)):
            d["release"] = want
        else:
            who = f"{m.product} on {m.host}" if m.kind == "app" else m.name
            said.append(f"{who}: no fleet row of it read yet, so its release isn't sent: its own update timer decides "
                        "until one says its morzer is 0.21 or later" if row is None else
                        f"{who}: its morzer takes no release from the manager (0.21 and later do), so its own "
                        "update timer still decides: update morzer there")
    return docs, waiting, said


def releasing(roster: Network) -> list[Machine]:
    """The machines a document names a release for: servers, relays, canaries, acme-dns and cover apps."""
    return [*roster.server, *roster.relay, *roster.canary, *roster.utility, *roster.app]


def word(roster: Network, m: Machine, kind: str) -> str | None:
    """m's release as the roster says it: hold, for every machine while the
    network holds updates; else m's own, hold or a version; else its kind's;
    None, its own update timer decides."""
    return "hold" if roster.hold_updates else getattr(m, "release", None) or getattr(roster, f"{kind}_release", None)


def as_release(want: str | None) -> dict | None:
    """A release word as a document says it (morzer's `release`)."""
    return None if want is None else {"hold": True} if want == "hold" else {"version": want}


def release_of(roster: Network, m: Machine, kind: str) -> dict | None:
    """What m's document says of its release, as the roster has it (word)."""
    return as_release(word(roster, m, kind))


def release_now(roster: Network, o: Observed, m: Machine) -> dict | None:
    """What m's document says of its release now: as the roster has it, or
    the one it had while a rollout holds it back (rollout.held), hold where
    its update timer decided, which would otherwise install the newest release
    at night with the rest of its kind. Every document rendered names its
    release by this, so none goes out early."""
    if m.name in rollout.held(o.rollout):
        return as_release(o.rollout.was[m.name] or "hold")
    return release_of(roster, m, m.kind)


def planned(net: Aggregate, now: int = 0, o: Observed | None = None, live: Network | None = None,
            draft: Network | None = None) -> Rollout | None:
    """The rollout Publish starts at now: where the draft moves more than
    one machine to a named release, each one sent a document before whose
    morzer takes a release from it (takes_release), in waves
    (rollout.waves). None while one runs, and for one machine, a hold or the
    update timer, which go out at once. o, live and draft, in place of the
    network's: the round's, and a release the manager sends itself
    (app.through) from live as it was to live as it is."""
    o, live, draft = o or net.observed, live or net.live.roster, draft or net.draft.roster
    if o.rollout:
        return None
    moving = {}
    for m in releasing(draft):
        old = live.find(m.name)
        if old is None or last(o, old) is None or not takes_release(o.rows.get(m.name)):
            continue
        was, to = word(live, old, old.kind), word(draft, m, m.kind)
        if to not in (None, "hold", was):
            moving[m.name] = (m, was, to)
    if len(moving) < 2:
        return None
    order = [(m.name, m.kind, draft.group_of(m) if m.kind == "server" else None) for m, _, _ in moving.values()]
    return Rollout(at=now, revision=net.revision, waves=rollout.waves(order), wave=0, since=now,
                   was={n: w for n, (_, w, _) in moving.items()}, to={n: t for n, (_, _, t) in moving.items()})


def takes_release(row: dict | None) -> bool:
    """Whether a fleet row's morzer is 0.21 or later, which takes a document
    naming its release; False when there is no row or it doesn't say."""
    return at_least((row or {}).get("morzer"), (0, 21))


def reads_relays_secret(row: dict | None) -> bool:
    """Whether a fleet row's release (version) is 0.21 or later, which reads
    the relays secret; False when there is no row or no version to tell."""
    return at_least((row or {}).get("version"), (0, 21))


def takes_name(roster: Network, rows: dict) -> set[str]:
    """The relays whose fleet row's release is 0.28 or later, which lets a
    document set its name (render): an older one refuses such a document whole."""
    return {r.name for r in roster.relay if at_least((rows.get(r.name) or {}).get("version"), (0, 28))}


def takes_relay_cdns(roster: Network, rows: dict) -> set[str]:
    """The relays whose fleet row's release is 0.28 or later, which let a
    document set cdn_hosts and http_origin_from (render): an older one refuses
    such a document whole, and keeps its own."""
    return {r.name for r in roster.relay if at_least((rows.get(r.name) or {}).get("version"), (0, 28))}


def takes_relay_fronts(roster: Network, rows: dict) -> set[str]:
    """The relays whose fleet row's release is 0.29 or later, which let a
    document set http_origin_host and cdn_only (render): an older one refuses
    such a document whole, and keeps its own."""
    return {r.name for r in roster.relay if at_least((rows.get(r.name) or {}).get("version"), (0, 29))}


def takes_cdn_names(roster: Network, rows: dict) -> set[str]:
    """The servers whose fleet row's release is 0.28 or later, which take
    cdn_names (render): an older one refuses a document naming it whole."""
    return {s.name for s in roster.server if at_least((rows.get(s.name) or {}).get("version"), (0, 28))}


def at_least(version: str | None, want: tuple[int, int]) -> bool:
    """Whether a version a fleet row gives is want or later; False without one."""
    m = re.match(r"(\d+)\.(\d+)\.", version or "")
    return bool(m) and (int(m[1]), int(m[2])) >= want


def last(o: Observed, m: Machine) -> Published | None:
    """The last document published for m's installation."""
    p = o.published.get(m.name)
    return p if p and p.id == m.id else None


def held(o: Observed, m: Machine) -> dict | None:
    """What m's installation held when it was taken over, if it has been sent
    no document since."""
    r = o.reported.get(m.name)
    return r.document if r and r.id == m.id and last(o, m) is None else None


def from_report(old: dict, new: dict) -> list[Change]:
    """What new changes of what a machine taken over held: the names new sets
    or unsets alone, as one it leaves out keeps the machine's value, each
    with why the manager owns it."""
    sections = ("parameters", "secrets")
    sent = {sec: {*new.get(sec, {}), *new.get("unset", {}).get(sec, [])} for sec in sections}
    # What it lacks is as unset.
    old = {**{sec: {k: v for k, v in old.get(sec, {}).items() if k in sent[sec]} for sec in sections},
           "unset": {sec: [n for n in new.get("unset", {}).get(sec, []) if n not in old.get(sec, {})] for sec in sections}}
    return [c.model_copy(update={"reason": next((why for pre, why in LINES.items() if (c.item or "").startswith(pre)),
                                                OWNED.get((c.section, c.name), "a name its document manages"))})
            for c in diff(old, new)]


def changed(o: Observed, roster: Network, docs: dict) -> dict[str, dict]:
    """The documents that would go out: each joined machine's that differs
    from the last one published for it, or its first."""
    return {m.name: docs[m.name] for m in roster.machines
            if m.joined and m.name in docs and ((p := last(o, m)) is None or p.digest != digest(docs[m.name]))}


def moves(net: Aggregate) -> dict[str, tuple[str, str]]:
    """The devices the draft moves to another group, by their id: the key
    live has, and the draft's (views.carried)."""
    return {net.live.ids[was]: (was, now) for now, was in carried(net).items()
            if was.rpartition("@")[2] != now.rpartition("@")[2]}


def preview(net: Aggregate) -> tuple[Preview, dict[str, dict]]:
    """The draft's documents against the last published, and those Publish
    would send."""
    o, draft, moved, plan = net.observed, net.draft, moves(net), planned(net)
    # The machines of its later waves keep their release in what Publish sends.
    o = o.model_copy(update={"rollout": plan}) if plan else o
    docs, waiting, said = documents(draft, facts(net), o, net.settings.update_minutes * 60, net.settings.registrations)
    send = changed(o, draft.roster, docs)
    trial = cdns.trial(draft.roster, facts(net), o.health)
    machines = []
    for m in draft.roster.machines:
        p, doc, report = last(o, m), send.get(m.name), held(o, m)
        state = ("not joined" if not m.joined else "waiting" if m.name not in docs
                 else "unchanged" if doc is None else "first" if p is None else "changed")
        # A cover app's document is empty while its update timer decides its release: still one to send.
        changes = [] if doc is None else from_report(report, doc) if report is not None else diff(p and p.document,
                                                                                                   doc, moved)
        changes = [on_trial(c, trial, net.settings.auto_apply) for c in changes]
        machines.append(MachineChanges(name=m.name, kind=m.kind, state=state, changes=changes,
                                       against="last" if p else "reported" if report is not None else None,
                                       digest=None if doc is None else digest(doc)))
    machines += [MachineChanges(name=m.name, kind=m.kind, state="removed")
                 for m in net.live.roster.machines if draft.roster.find(m.name) is None]
    blocked = (["no bucket and authority yet: set them up first"] if net.signer is None else []) + \
              (["no recovery kit yet: make one first"] if net.settings.recovery is None else []) + \
              [f"{m.name} was taken over and waits for its facts: the documents rendered without them would leave it "
               "out" for m in machines if m.state == "waiting" and m.against == "reported"]
    if (r := net.observed.rollout) and (names := released(net)):
        blocked.append(f"a release goes out in waves (wave {r.wave + 1} of {len(r.waves)}): to change "
                       f"{', '.join(names)}'s release, let it finish, or Stop it, first")
    return Preview(revision=net.revision, digest=digest({n: digest(d) for n, d in send.items()}),
                   edited=draft != net.live, machines=machines, waiting=waiting, verdicts=said,
                   blocked=blocked, waves=plan.waves if plan else []), send


def released(net: Aggregate) -> list[str]:
    """The machines whose release the draft changes from live's."""
    live = net.live.roster
    return [m.name for m in releasing(net.draft.roster)
            if (old := live.find(m.name)) and word(net.draft.roster, m, m.kind) != word(live, old, old.kind)]


def on_trial(c: Change, trial: dict[str, set[str]], auto: bool) -> Change:
    """A relay_flags line that takes a CDN host in trial off (cdns.trial),
    with why: the host is new, and goes on devices' links once a canary reads
    it through, by itself under auto-apply, else at the next Publish."""
    if c.reason or c.name != "relay_flags" or not any(f"off=cdn:{h}" in c.summary for h in trial.get(c.item or "", ())):
        return c
    then = "then on by itself" if auto else "then on at the next Publish"
    return c.model_copy(update={"reason": f"a new CDN host stays off devices' links until a canary reads it through, {then}"})


def diff(old: dict | None, new: dict, moved: dict[str, tuple[str, str]] | None = None) -> list[Change]:
    """What changes from old to new, a document's parameters and secrets by
    name: a name left out of a document keeps the machine's value, an unset
    one removes it. moved: the devices moved to another group (moves)."""
    old = old or {}
    out = []
    for section in ("parameters", "secrets"):
        a, b = old.get(section, {}), new.get(section, {})
        was, unset = set(old.get("unset", {}).get(section, [])), set(new.get("unset", {}).get(section, []))
        for name in sorted(a.keys() | b.keys() | (unset - was)):
            x, y = a.get(name), b.get(name)
            if x == y and name not in unset - was:
                continue
            if y is None:
                out.append(Change(section=section, name=name, kind="removed",
                                  summary="unset" if name in unset else "no longer sent: the machine keeps its value"))
            # A server's servers parameter is one line of domains, not a relay's lines by group.
            elif name in KEYED and (section, name) != ("parameters", "servers"):
                out += lines(section, name, x, y, moved)
            elif section == "secrets":
                out.append(Change(section=section, name=name, kind="added" if x is None else "changed",
                                  summary=fingerprint(y) if x is None else f"{fingerprint(x)} → {fingerprint(y)}"))
            else:
                # A door's gateway path is often a token: its hosts alone.
                show = (lambda v: ",".join(o.split("/")[0] for o in v.split(","))) if name == "http_origin_host" \
                    else str
                out.append(Change(section=section, name=name, kind="added" if x is None else "changed",
                                  summary=show(y) if x is None else f"{show(x)} → {show(y)}"))
    if (x := old.get("release")) != (y := new.get("release")):
        said = lambda r: "hold" if r.get("hold") else r["version"]
        if y is None:
            out.append(Change(section="release", name="release", kind="removed", summary="its update timer decides again"))
        else:
            out.append(Change(section="release", name="release", kind="added" if x is None else "changed",
                              summary=said(y) if x is None else f"{said(x)} → {said(y)}"))
    return out


def lines(section: str, name: str, old: str | None, new: str,
          moved: dict[str, tuple[str, str]] | None = None) -> list[Change]:
    """A value of lines, line by line, by the word naming each (KEYED). A
    device moved to another group (moved, by its id: its live key and the
    draft's) leaves one group's servers and comes to the other's: each line
    says where to, or from."""
    def keyed(value: str | None) -> dict[str, list[str]]:
        return {w[KEYED[name]]: w for line in (value or "").splitlines() if len(w := line.split()) > KEYED[name]}

    a, b = keyed(old), keyed(new)
    # A device or canary renamed keeps its id: its new line by the old one's name, one change.
    ids = {a[n][0]: n for n in a.keys() - b.keys()} if name == "vless_clients" else {}
    was = {n: ids[b[n][0]] for n in b.keys() - a.keys() if b[n][0] in ids}
    out = []
    for item in sorted(a.keys() - set(was.values()) | b.keys()):
        x, y = a.get(was.get(item, item)), b.get(item)
        if x == y:
            continue
        kind = "added" if x is None else "removed" if y is None else "changed"
        if name in SHOWN:
            summary = " ".join(y or x) if kind != "changed" else f"{' '.join(x)} → {' '.join(y)}"
        elif name == "vless_clients" and kind != "changed" and (m := (moved or {}).get((y or x)[0])):
            (had, _, left), (has, _, to) = (k.rpartition("@") for k in m)
            summary = (f"moved from {left}{f', renamed from {had}' if had != has else ''}" if kind == "added"
                       else f"moved to {to}{f' as {has}' if had != has else ''}")
        elif name == "vless_clients" and kind == "changed":
            # id name [desktop]
            summary = ", ".join([*([f"renamed from {was[item]}"] if item in was else []),
                                 *(["a new id"] if x[0] != y[0] else []),
                                 *([f"desktop {'on' if 'desktop' in y[2:] else 'off'}"] if x[2:] != y[2:] else [])])
        else:
            summary = kind
        out.append(Change(section=section, name=name, item=item, kind=kind, summary=summary))
    return out


def links(net: Aggregate, device: str) -> list[tuple[str, bool, str]]:
    """A device's subscription URLs as live's servers serve them, from the
    last round's facts, relays left out and spares standing in, each with
    whether it goes through a relay and the machine it enters by name.
    ValueError says why there are none."""
    live, o = net.live.roster, net.observed
    if device not in live.devices:
        raise ValueError(f"{device} is not live yet: its links come after Publish, once its servers applied it")
    if not live.subscription:
        raise ValueError("subscription is off: run client-config on a server for its links")
    f, state = facts(net), net.live.state(o.split)
    group = live.group_of(device)
    servers = applied_keys(live, state, f, group,
                           health.failing(live, o.health, o.rows, net.settings.update_minutes * 60))
    if not servers:
        raise ValueError(f"no server of {group} has applied the manager's keys yet")
    out = set(o.out)
    urls = subscription_urls(live, state, f, device, servers, out, kept_pools(live, f, out, o.stands, o.hidden)[0])
    if not urls:
        raise ValueError(f"direct is off, which keeps the servers' URL out, and {device}'s pools give it no relay to "
                         "serve it (one on a borrowed site, before 0.29, serves none until it has a domain)")
    return urls
