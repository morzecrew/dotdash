"""Which servers and relays the canaries find burnt: every canary's every
reading of one got none of its paths through, while reaching the internet on
its own, in BURN_AFTER readings in a row. A canary reads each of its targets,
a machine checked as one group's device (roster.targets_of), round after
round, and its facts, refreshed before every fleet publish, give the latest
of each, so a reading is its target's measured_at (its facts' checked_at
from a canary before 0.25, which read them all then), and the same one read
again counts once. A target it has not read (measured_at null, paths {})
counts neither way."""

import time
from datetime import datetime

from .cdns import advertised, fronts
from .roster import Network, device

BURN_AFTER = 3
# A canary's blocked_by, as the verdicts say it.
CAUSES = {"ip": "its canaries' network reaches no TCP port of it: its address is blocked",
          "sni": "its canaries' network blocks its name by SNI",
          "tls": "its canaries' network lets TCP through but not its TLS or REALITY",
          "freeze": "its canaries' network freezes its connections partway",
          "burst": "its canaries' network freezes REALITY once a page opens several connections at once"}
# The event log keeps this many, the newest.
EVENTS = 2000
# Each machine keeps this many of its readings' latencies per path, the newest.
LATENCIES = 24
# A canary's reading counts beside the newest of the others watching the same
# machine only this many seconds older: canaries publish hourly, each at a
# moment of its own, so one that missed a publish, or went quiet, falls out
# rather than holding an old success against a fresh failure.
FRESH = 90 * 60
# A canary's clock may run this far ahead of the manager's. A reading from
# further on is dropped: it would make every honest one look old (FRESH), and
# until real time caught up, keep the verdict it gave (a reading counts once).
AHEAD = 600
# A site's certificate with fewer days left than this is said (certs).
CERT_DAYS = 14


# What a canary's facts say for all its targets at once, beside each reading.
TOP = ("checked_at", "internet", "direct_ms")


def readings(net: Network, facts: dict) -> list[tuple[str, str, dict]]:
    """Every canary's readings, as (canary, target key, reading): each of its
    facts' targets, by its key (<machine>@<group>), with TOP beside it, its
    checked_at its own measured_at where it has one. A canary before 0.24,
    whose facts are one reading at their top, as one of its first target, in
    the group it was a device of."""
    out = []
    for c in net.canary:
        f = facts.get(c.name)
        if not f:
            continue
        if isinstance(f.get("targets"), dict):
            top = {k: f[k] for k in TOP if k in f}
            for key, r in f["targets"].items():
                if isinstance(r, dict):
                    at = {"checked_at": r["measured_at"]} if type(r.get("measured_at")) is int else {}
                    out.append((c.name, key, {**r, **top, **at}))
        elif targets := net.targets_of(c):
            out.append((c.name, device(*targets[0]), f))
    return out


def leg(f: dict, group: str) -> bool:
    """Whether a relay's facts say it reaches a group's servers (its gateway's
    state there, live), so that a canary's reading through it there tells of
    the relay. A relay from before they carried groups can't say: it counts."""
    return "groups" not in f or (f["groups"].get(group) or {}).get("state") == "live"


def _watched(f: dict, kind: str) -> tuple[str, str]:
    """The server name and address a canary watching this machine is given."""
    return (f["domain"], f["domain"]) if kind == "server" else (f["site"], f["entry_host"])


def got(f: dict, target: dict) -> dict:
    """What a canary's facts say got through to a target, by the target's
    facts: the paths, and each CDN in front that the relay names now, as
    cdn:<name>. A cdn-only relay's canaries check its own address too, which
    no device gets: its CDNs alone count."""
    mine = fronts(target)
    cdn = {f"cdn:{h}": ok for h, ok in (f.get("cdn") or {}).items() if h in mine}
    return cdn if target.get("cdn_only") else {**f["paths"], **cdn}


# The operations that take a machine's services down and bring them back, as
# morzer's journal types them: config is a document's or a setting's change.
RECREATE = {"update", "config", "apply", "rollback", "restart", "start", "restore"}
# A row written while one ran (its outcome running, at its start), or this
# soon after one succeeded (at its end), counts its services mid-change: its
# count short or missing is no verdict, and the next row settles it. Past
# these, or after one that failed, its row says down as before. RUNNING is
# the default of Settings.update_minutes, which sets it.
RUNNING = 1800
SETTLED = 300


def epoch(at: str | None) -> int | None:
    """An RFC 3339 time a row carries ("2026-11-26T09:58:00Z") as Unix time."""
    try:
        return int(datetime.fromisoformat(at).timestamp()) if at else None
    except (TypeError, ValueError):
        return None


def busy(row: dict, ceiling: int = RUNNING, settled: int = SETTLED) -> str | None:
    """The operation in RECREATE its row was written during (within ceiling
    seconds of its start), or just after (within settled seconds of it, 0
    for none): its kind, or None."""
    op = row.get("operation") or {}
    at, written = epoch(op.get("at")), epoch(row.get("published_at"))
    within = {"running": ceiling, "succeeded": settled}.get(op.get("outcome") or "")
    if op.get("kind") in RECREATE and within and at is not None and written is not None and written - at <= within:
        return op["kind"]
    return None


def alive(row: dict | None) -> tuple[str, str]:
    """What a machine's own fleet row says of it, when one verifies, as
    (blocked | down | "", why): running while its canaries get nothing through
    is blocked on the way; a row gone quiet, or services down, is likelier the
    machine itself."""
    if not row:
        return "", ""
    if row["stale"]:
        return "down", f"its own fleet row is from {_ago(row['age'])}, so it may be down rather than blocked: check it first"
    services, running = row["services"], row["running"]
    if row["problem"] or (services is not None and running is not None and running < services):
        return "down", (f"its own fleet row says {'?' if running is None else running} of "
                        f"{'?' if services is None else services} services run: likelier down than blocked, fix it first")
    return "blocked", f"its own fleet row (from {_ago(row['age'])}) says it runs: blocked on the way, not down"


def failing(net: Network, health: dict, rows: dict, ceiling: int = RUNNING) -> set[str]:
    """The servers likelier down than up: burnt by their canaries, or whose
    own fleet row says down (alive). None of them leads its group while
    another can (render.applied_keys). A row written mid-update (busy, within
    ceiling seconds of its start) keeps its place: moving it would send every
    relay of its group a document, and another once it is back, while the
    relays' own balancers go round a server that doesn't answer meanwhile."""
    return {s.name for s in net.server if health.get(s.name, {}).get("fails", 0) >= BURN_AFTER
            or ((row := rows.get(s.name)) and "stale" in row and alive(row)[0] == "down"
                and (row["stale"] or not busy(row, ceiling)))}


def _ago(age: str) -> str:
    """morzer's age of a row, "40m0s ago", as "40m ago"; one without "ago" gets it."""
    age = age.replace("m0s", "m")
    return age if age.endswith(" ago") else f"{age} ago"


def _median(values: list) -> int:
    values = sorted(values)
    return values[(len(values) - 1) // 2]


def record(h: dict, seen: list[dict]) -> None:
    """One reading's latencies into a machine's record: per path, the
    median of what its canaries took through it (latency_ms), and
    "direct", the median of their own network's leg (direct_ms); the
    newest LATENCIES of each. Canaries from before facts carried them add
    nothing."""
    got: dict[str, list] = {}
    for f in seen:
        for p, ms in (f.get("latency_ms") or {}).items():
            if isinstance(ms, int) and ms >= 0:
                got.setdefault(p, []).append(ms)
        if isinstance(f.get("direct_ms"), int) and f["direct_ms"] >= 0:
            got.setdefault("direct", []).append(f["direct_ms"])
    for p, values in got.items():
        h.setdefault("latency", {}).setdefault(p, []).append(_median(values))
        del h["latency"][p][:-LATENCIES]


def judge(net: Network, facts: dict, health: dict, rows: dict | None = None,
          now: float | None = None) -> tuple[set[str], list[str]]:
    """Read the canaries' new verdicts into health, the state's record per
    machine, and return the burnt relays to leave out and what to say. rows,
    the machines' own fleet rows (Morzer.rows), say whether each looks
    blocked or down. A reading from more than AHEAD past now is dropped.
    A relay's record keeps a count per pool beside its own (pools: fails,
    at), of the canaries speaking for that pool alone (pooled), and the CDN
    hosts its line names that a canary has read through once (cdn_ok),
    which ends their trial (cdns.trial). Its CDNs as the manager tells of
    them (cdns.advertised)."""
    rows = rows or {}
    now = time.time() if now is None else now
    facts = advertised(net, facts)
    targets = [*net.server, *net.relay]
    for gone in set(health) - {t.name for t in targets}:
        del health[gone]
    # A pool's counters go with the last canary speaking for it there: one
    # left behind would keep the relay from that pool's devices for good.
    for t in targets:
        if h := health.get(t.name):
            speak = {p for c in net.canary if t.name in c.watches for p in c.pools}
            if pools := {p: n for p, n in h.get("pools", {}).items() if p in speak}:
                h["pools"] = pools
            else:
                h.pop("pools", None)
    heard, legs = readings(net, facts), []
    pools_of = {c.name: c.pools for c in net.canary}
    for t in targets:
        if t.name not in facts:
            continue
        tf = facts[t.name]
        only = tf.get("cdn_only")
        expect = _watched(tf, t.kind)
        # Every canary's readings keyed <its name>@<any group>. Those about
        # another address are from before the canary was pointed here.
        named = [(c, key.rpartition("@")[2], r) for c, key, r in heard if key.rpartition("@")[0] == t.name
                 and (r.get("server"), r.get("address")) == expect and isinstance(r.get("paths"), dict)]
        watching = [(c, g, r) for c, g, r in named if got(r, tf)]
        # A cdn-only relay none of whose canaries checks its CDNs is not judged;
        # one whose canary has not read it yet keeps its record meanwhile.
        if only and not watching:
            if not any(r["paths"] == {} for _, _, r in named):
                health.pop(t.name, None)
            continue
        # A canary offline itself says nothing about its target.
        seen = [(c, g, r) for c, g, r in watching if r.get("internet") is not False
                and isinstance(r.get("checked_at"), int) and r["checked_at"] <= now + AHEAD]
        if not seen:
            continue
        at = max(r["checked_at"] for _, _, r in seen)
        seen = [(c, g, r) for c, g, r in seen if at - r["checked_at"] <= FRESH]
        # Through a relay to a group it says it reaches no server of, a
        # reading tells of that group's servers or the relay's leg to them,
        # not of the relay: it neither burns it nor takes a path off, and is
        # said instead. A group it says it reaches where nothing got through,
        # while another got through, is said too: the relay answers, so its
        # leg there is down.
        down = sorted({g for _, g, _ in seen if t.kind == "relay" and not leg(tf, g)})
        seen = [(c, g, r) for c, g, r in seen if g not in down]
        through = {g for _, g, r in seen if any(got(r, tf).values())}
        failed = sorted({g for _, g, _ in seen} - through)
        legs += [f"leg: relay {t.name}: reaches no server of {g} (its own facts say so): its canaries' readings there "
                 "are not held against it" for g in down]
        if through and failed:
            legs.append(f"leg: relay {t.name}: gets its canaries through in {', '.join(sorted(through))} but not in "
                        f"{', '.join(failed)}, though its own facts don't say it reaches no server there: its leg to "
                        "those servers is likely down; reported only")
        by, seen = seen, [r for _, _, r in seen]
        if not seen:
            continue
        h = health.setdefault(t.name, {"fails": 0, "at": 0})
        # A relay's per pool too, beside every canary's count: from the
        # readings of the canaries speaking for it alone, the newest of
        # theirs once. A server's burnt is reported only, so it has none.
        for p in sorted({p for c, _, _ in by for p in pools_of[c]} if t.kind == "relay" else ()):
            theirs = [r for c, _, r in by if p in pools_of[c]]
            hp = h.setdefault("pools", {}).setdefault(p, {"fails": 0, "at": 0})
            if (newest := max(r["checked_at"] for r in theirs)) > hp["at"]:
                hp["at"] = newest
                ok = any(any(got(r, tf).values()) or (not only and r.get("reality_split") is True) for r in theirs)
                hp["fails"] = 0 if ok else hp["fails"] + 1
        if at <= h["at"]:
            continue
        h["at"] = at
        # Per path too, a CDN in front as one: up when any canary got through
        # it this reading.
        ups = {p for f in seen for p, ok in got(f, facts[t.name]).items() if ok}
        # A CDN host read through once, while its line names it, is out of trial.
        if t.kind == "relay" and (ok := sorted(x for x in fronts(tf) if f"cdn:{x}" in ups or x in h.get("cdn_ok", []))):
            h["cdn_ok"] = ok
        else:
            h.pop("cdn_ok", None)
        # What the canaries found of the relay's own address, REALITY's
        # included, which says nothing of a cdn-only relay.
        own = [] if only else seen
        record(h, own)
        h["paths"] = {p: 0 if p in ups else h.get("paths", {}).get(p, 0) + 1
                      for f in seen for p in got(f, facts[t.name])}
        # REALITY with its hello split (a canary's reality_split): up this
        # reading when any canary got through so, else readings in a row it hasn't.
        # What the canaries' network finds stopping REALITY (a canary's
        # blocked_by: ip, sni, tls or freeze), the commonest this reading.
        causes = [f["blocked_by"] for f in own if f.get("blocked_by") in CAUSES]
        if causes:
            h["cause"] = max(set(causes), key=causes.count)
        else:
            h.pop("cause", None)
        said = [f["reality_split"] for f in own if isinstance(f.get("reality_split"), bool)]
        if said:
            h["split"] = 0 if any(said) else h.get("split", 0) + 1
        else:
            h.pop("split", None)
        # A relay that gets through only with its hello split is reachable:
        # devices' Xray configs split it (splits), so it is not burnt.
        if ups or h.get("split") == 0:
            h["fails"] = 0
            h.pop("since", None)
        else:
            h["fails"] += 1
            h.setdefault("since", at)

    burnt = {t.name for t in targets if health.get(t.name, {}).get("fails", 0) >= BURN_AFTER}
    def note(name: str, advice: str = "") -> str:
        """What blocks it, as its canaries' network finds, the row's word on
        it, then the advice unless the row says it is down."""
        verdict, why = alive(rows.get(name))
        cause = CAUSES.get(health.get(name, {}).get("cause", ""), "")
        return ((f"; {cause}" if cause else "") + (f"; {why}" if why else "")
                + (f"; {advice}" if advice and verdict != "down" else ""))

    say = legs + [f"burnt: server {s.name}: its canaries got through none of its paths in {health[s.name]['fails']} "
                  f"readings; reported only, as relays reach the servers{note(s.name)}" for s in net.server if s.name in burnt]
    relays = {r.name for r in net.relay if r.name in facts and (not facts[r.name].get("cdn_only") or r.name in health)}
    out = {r.name for r in net.relay if r.name in burnt}
    if out and out >= relays:
        # Every relay down at once is likelier the canaries' own network than
        # every relay burnt in the same hour: devices keep them all. With one
        # relay there is no telling the two apart, and leaving it out would
        # change nothing for devices.
        if len(out) == 1:
            r = next(iter(out))
            say.append(f"burnt: relay {r}, the only one: kept, as leaving it out gains devices nothing; it is blocked, "
                       f"or the canaries' network is down{note(r, 'add a relay or a spare, so one can stand in')}")
        else:
            say.append(f"burnt: every relay ({', '.join(sorted(out))}) at once; all kept, check the canaries' network")
        return set(), say
    say += [f"burnt: relay {r}: its canaries got through none of its paths in {health[r]['fails']} readings; "
            f"devices get none of its links, and it leaves the pools, until a canary gets through again{note(r, 'replace it')}"
            for r in sorted(out)]
    return out, say


def burnt_for(h: dict, pool: str) -> bool:
    """Whether a relay's record (health's) says it is burnt for a pool alone:
    every canary speaking for it got through none of its paths in BURN_AFTER
    readings in a row, while the relay is not burnt for every canary, which
    wins."""
    return h.get("fails", 0) < BURN_AFTER <= h.get("pools", {}).get(pool, {}).get("fails", 0)


def pooled(net: Network, facts: dict, health: dict, burnt: set[str]) -> tuple[dict[str, list[str]], list[str]]:
    """The relays burnt for a pool alone (burnt_for), each with the pools
    whose devices stop getting it, and what to say. Those of other pools,
    and devices in none, keep it: render moves its hosts in the servers'
    pools (kept_pools), and its paths stay on. One that pool's devices
    don't get anyway changes nothing, and isn't said. Every relay a pool's
    devices get burnt for it at once, with no spare to stand in, is likelier
    that network down than every relay lost to it in the same hour: they
    keep them all, as every device does for judge's."""
    facts = advertised(net, facts)
    held, stands, _ = spares(net, facts, health, burnt)
    out, listed = burnt | held, {m for ms in net.pools.values() for m in ms}
    hidden: dict[str, list[str]] = {}
    say = []
    for p, ms in net.pools.items():
        groups = {net.group_of(m) for m in ms if "@" in m}
        # What its devices get, as the servers' pools give it: a relay of
        # their groups in this pool or in none, a spare standing in where its
        # burnt relay is; and the spares that could stand in for one.
        where = lambda r: facts.get(stands.get(r.name, r.name), {}).get("entry_host")
        get = [r.name for r in net.relay if r.name in facts and r.name not in out and groups & set(net.groups_of(r))
               and (where(r) in ms or where(r) not in listed)
               and (not facts[r.name].get("cdn_only") or r.name in health)]
        could = [r.name for r in net.relay if r.name in held and not facts[r.name].get("cdn_only")
                 and groups & set(net.groups_of(r))]
        lost = [r for r in get if burnt_for(health.get(r, {}), p)]
        if lost and all(burnt_for(health.get(r, {}), p) for r in get + could):
            say.append(f"burnt: relay {lost[0]}, the only one {p}'s devices get, for pool {p}: kept, as leaving it out "
                       f"gains them nothing; it is blocked on their network, or the network of {p}'s canaries is down; "
                       "add a relay or a spare, so one can stand in" if len(get + could) == 1 else
                       f"burnt: every relay {p}'s devices get ({', '.join(sorted(lost))}), for pool {p}, at once; all "
                       f"kept, check the network of {p}'s canaries")
            continue
        for r in lost:
            hidden.setdefault(r, []).append(p)
            say.append(f"burnt: relay {r}, for pool {p}: the canaries speaking for {p} got through none of its paths "
                       f"in {health[r]['pools'][p]['fails']} readings; devices in {p} stop getting it, until a canary "
                       f"of {p} gets through again")
    return hidden, say


def spares(net: Network, facts: dict, health: dict, burnt: set[str],
           hidden: dict[str, list[str]] | None = None) -> tuple[set[str], dict[str, str], list[str]]:
    """Spare relays (spare = true) stand in for burnt ones at the next sync,
    rather than when someone notices. Each burnt relay, in roster order, gets
    the first spare not burnt itself that serves every group it served, those
    its canaries got through to first, and the spare takes its place in the
    pools. One that serves only some of them stands in where none covers them
    all, and says which groups go without. A spare stands in only while
    the relay it replaces is burnt: one that comes back sends it back to
    waiting. Then, from the spares left, each relay burnt for some pools
    alone (hidden: relay, its pools; pooled) gets one the canaries of those
    pools don't find burnt too, which joins those pools alone. Returns the
    spares held back (kept from devices, as burnt relays are), each standing
    spare's relay, and what to say."""
    hidden, facts = hidden or {}, advertised(net, facts)

    def warm(name: str) -> bool:
        h = health.get(name, {})
        return bool(h.get("at")) and h.get("fails", 0) == 0

    ready = [r.name for r in net.relay
             if r.spare and r.name in facts and r.name not in burnt and not facts[r.name].get("cdn_only")]
    ready.sort(key=lambda name: not warm(name))
    stands, say = {}, []
    groups = {r.name: set(net.groups_of(r)) for r in net.relay}
    for r in [*(r.name for r in net.relay if not r.spare and r.name in burnt),
              *(r.name for r in net.relay if not r.spare and r.name in hidden)]:
        ps = ", ".join(hidden.get(r, []))
        # One serving none of its groups would take its place in pools whose
        # devices it can't carry; one those pools' canaries find burnt too
        # would give them nothing.
        fits = [s for s in ready if groups[s] & groups[r]
                and not any(burnt_for(health.get(s, {}), p) for p in hidden.get(r, []))]
        if not fits:
            say.append(f"spare: none left for relay {r}, burnt for pool {ps}, that serves its groups; add a relay with "
                       "spare = true" if ps else
                       f"spare: none left for burnt relay {r} that serves its groups; add a relay with spare = true, "
                       f"or replace {r}")
            continue
        s = next((s for s in fits if groups[s] >= groups[r]), fits[0])
        ready.remove(s)
        stands[s] = r
        unchecked = "" if warm(s) else " (no canary has got through to it yet: check it)"
        short = sorted(groups[r] - groups[s])
        without = f"; {', '.join(short)} go without, as {s} doesn't serve them" if short else ""
        say.append(f"spare: {s} stands in for relay {r}, for pool {ps}: its devices get {s} until a canary of it gets "
                   f"through {r} again{unchecked}{without}" if ps else
                   f"spare: {s} stands in for burnt relay {r}, in its pools{unchecked}{without}; replace {r}, "
                   f"then make {s} a regular relay (spare = false) and add a new spare")
    # Every spare not standing in waits, a cdn-only one too, which never stands in.
    held = {r.name for r in net.relay if r.spare and r.name in facts} - set(stands) - burnt
    return held, stands, say


def blocked(net: Network, facts: dict, health: dict, burnt: set[str]) -> tuple[dict[str, set[str]], list[str]]:
    """The paths (reality, xhttp, mkcp, hysteria2) each relay's canaries got through none
    of in BURN_AFTER readings in a row while another path, or REALITY with its
    hello split, got through: devices
    stop getting those through it, and keep the rest. A path blocked on every
    relay that has it is likelier the canaries' network refusing that transport
    than every relay losing it in the same hour: kept everywhere, and said.
    A server's are reported only, as for a burnt server. A CDN in front of a
    relay (cdn:<name>) goes in relay_flags' off= as such, and devices lose that CDN's
    links alone; being one relay's, it is never kept for being blocked
    everywhere it is."""
    def out(name: str) -> set[str]:
        h = health.get(name, {})
        paths = h.get("paths", {})
        gone = {p for p, n in paths.items() if n >= BURN_AFTER}
        # Every path blocked burns it instead, unless its split hello gets
        # through: then off= takes them from share links, and split keeps
        # REALITY in devices' Xray configs.
        return gone if gone != set(paths) or h.get("split") == 0 else set()

    judged = [r.name for r in net.relay if r.name not in burnt and r.name in facts]
    off = {r: gone for r in judged if (gone := out(r))}
    say = []
    for p in sorted({p for gone in off.values() for p in gone if not p.startswith("cdn:")}):
        having = [r for r in judged if p in health.get(r, {}).get("paths", {})]
        if all(p in off.get(r, set()) for r in having):
            for r in having:
                off[r].discard(p)
            say.append(f"blocked: {p} on every relay that has it ({', '.join(having)}); kept, check whether the canaries' network blocks {p}")
    off = {r: gone for r, gone in off.items() if gone}
    say += [f"blocked: relay {r}: {', '.join(sorted(gone))} got through for none of its canaries in {BURN_AFTER} readings; "
            "devices get its other paths until one gets through again" for r, gone in sorted(off.items())]
    say += [f"blocked: server {s.name}: {', '.join(sorted(gone))} in {BURN_AFTER} readings; reported only"
            for s in net.server if s.name not in burnt and (gone := out(s.name))]
    return off, say


def certs(net: Network, facts: dict) -> list[str]:
    """A line for each server and relay whose site's certificate runs out in
    under CERT_DAYS, by its facts' cert_days (absent: unknown, nothing said).
    Renewal starts well before (a month ahead, for a 90-day certificate), so
    this is renewal failing; once it runs out, XHTTP on the site, Hysteria2
    and the CDN paths break while REALITY works, which canaries read as
    censorship."""
    out = []
    for m in [*net.server, *net.relay]:
        days = facts.get(m.name, {}).get("cert_days")
        if isinstance(days, int) and days < CERT_DAYS:
            left = f"ran out {-days} day(s) ago" if days < 0 else f"runs out in {days} day(s)"
            out.append(f"certificate: {m.kind} {m.name}: its site's certificate {left}: renewal is failing, check its "
                       "ACME (for acme-dns, that it runs and answers)")
    return out


def splits(net: Network, health: dict, burnt: set[str] | frozenset[str] = frozenset()) -> tuple[set[str], list[str]]:
    """The servers and relays devices should reach with their REALITY hello
    split into TLS records: REALITY got through for none of their canaries in
    BURN_AFTER readings, while the split hello did in the last one. That is a
    box blocking the name by SNI, reassembling TCP but not TLS records
    (dotdash-lab #50). It holds while that stays so: REALITY back, or the split
    failing too, turns it off. A server gets hello_split; a relay split in the
    servers' relay_flags, beside off=reality, which keeps the link out of share links (they
    can't split) while devices' Xray configs keep it, split. A burnt relay
    stays out."""
    def on(name: str) -> bool:
        h = health.get(name, {})
        return h.get("paths", {}).get("reality", 0) >= BURN_AFTER and h.get("split") == 0
    servers = {s.name for s in net.server if on(s.name)}
    relays = {r.name for r in net.relay if on(r.name) and r.name not in burnt}
    say = [f"split: server {n}: REALITY gets through only with its hello split into TLS records, a block on its name by SNI; "
           "devices' Xray configs split it (hello_split), share links can't" for n in sorted(servers)]
    say += [f"split: relay {n}: REALITY gets through only with its hello split into TLS records, a block on its site's name "
            "by SNI; devices' Xray configs split it through the relay, share links lose it (off=reality)" for n in sorted(relays)]
    return servers | relays, say


def events(before: dict, after: dict, stood: dict, stands: dict, now: int,
           roster: set[str] | frozenset[str] = frozenset()) -> list[list]:
    """What changed between two health records (judge's, before and after a
    sync), as [at, machine, what], for report: watched (its canaries' first
    reading), burnt, back, gone (out of the roster), unwatched (in the roster,
    its servers' and relays' names, but judged no more: turned cdn-only with
    no canary checking its CDNs), off:<path> and on:<path>, a CDN in front as
    cdn:<name>; and for a spare, stands-in:<relay> and waits,
    from health.spares' stands before (stood) and now. at is the reading's
    checked_at, else now."""
    out = []
    for name in sorted(set(before) | set(after)):
        b, a = before.get(name), after.get(name)
        if a is None:
            out.append([now, name, "unwatched" if name in roster else "gone"])
            continue
        at = a.get("at") or now
        if b is None:
            out.append([at, name, "watched"])
            b = {}
        was, fails = b.get("fails", 0), a.get("fails", 0)
        if was < BURN_AFTER <= fails:
            out.append([at, name, "burnt"])
        elif was >= BURN_AFTER > fails:
            out.append([at, name, "back"])
        for p, n in sorted(a.get("paths", {}).items()):
            m = b.get("paths", {}).get(p, 0)
            if m < BURN_AFTER <= n:
                out.append([at, name, f"off:{p}"])
            elif m >= BURN_AFTER > n:
                out.append([at, name, f"on:{p}"])
    out += [[now, s, f"stands-in:{r}"] for s, r in sorted(stands.items()) if stood.get(s) != r]
    out += [[now, s, "waits"] for s in sorted(stood) if s not in stands]
    return out
