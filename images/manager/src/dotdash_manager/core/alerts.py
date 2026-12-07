"""What the observe loop alerts on (app.observe): each item bad now, by a key
of its machine and aspect, as a word; what changed since the last alert; and
the lines saying it. Once per change, and an item alerted waits HOLD before
its next, so one flapping back meanwhile is never sent.

Telegram's servers read every message: a line names a roster machine, its
kind, a path's kind and a verdict word, never an address, a domain, a key, an
id or anything else the facts carry. A CDN in front of a relay is by the
name the operator gave it (roster.Cdn), else "a CDN", and a path by any name
but PATHS "a path". Pure."""

from . import status
from .cdns import held
from .health import BURN_AFTER, CERT_DAYS, readings
from .roster import App, Network

# An item alerted is alerted again no sooner than this: what changes
# meanwhile waits, and one that flaps back to what was sent is never sent.
HOLD = 1800
# A message says this many changes at most (Telegram takes 4096 characters).
LINES = 50
# The paths a line names; a CDN in front is "a CDN", any other "a path".
PATHS = ("reality", "xhttp", "mkcp", "hysteria2")


def _through(r: dict) -> bool:
    """Whether a canary's reading of a target got any path or CDN through."""
    return any(v is True for d in (r.get("paths"), r.get("cdn")) if isinstance(d, dict) for v in d.values())


def states(net: Network, o, facts: dict, alerted: dict[str, list], ceiling: int = status.RUNNING) -> dict[str, str]:
    """Every item bad now, as {"<machine> <aspect>": word}, from live's
    roster, the observed (health, stands, rows, serials, a rollout) and this
    round's facts. What this round can't tell (no row read, a row written
    mid-update: status.busy, no facts) stays as last alerted, so a failed
    read alerts nothing; so do a burnt machine's paths, which its burnt says."""
    out: dict[str, str] = {}

    def keep(key: str) -> None:
        out.update({k: w for k, (w, _) in alerted.items() if w and (k == key or k.startswith(f"{key}:"))})

    for m in [*net.server, *net.relay]:
        h = o.health.get(m.name, {})
        if h.get("fails", 0) >= BURN_AFTER:
            out[f"{m.name} burnt"] = "burnt"
            keep(f"{m.name} path")
        else:
            out |= {f"{m.name} path:{p}": "off" for p, n in h.get("paths", {}).items() if n >= BURN_AFTER}
        if (f := facts.get(m.name)) is None:
            keep(f"{m.name} cert")
        elif isinstance(days := f.get("cert_days"), int) and days < CERT_DAYS:
            out[f"{m.name} cert"] = "expired" if days < 0 else "expiring"
    out |= {f"{s} stands": r for s, r in o.stands.items()}
    for m in net.machines:
        if not m.joined:
            continue
        if (row := o.rows.get(m.name)) is None:
            keep(f"{m.name} row")
            keep(f"{m.name} document")
            continue
        _, down, busy = status.health(row, ceiling=ceiling)
        if down:
            out[f"{m.name} row"] = "stale" if row["stale"] else "down"
        elif busy:
            # Mid-update: neither down nor back until its next row says.
            keep(f"{m.name} row")
        if status.document(serial := o.serials.get(m.name, 0), row["sync"])[0].startswith("REFUSED"):
            out[f"{m.name} document"] = f"refused {serial}"
    for c in net.canary:
        if not (f := facts.get(c.name)):
            keep(f"{c.name} canary")
        elif f.get("internet") is False:
            out[f"{c.name} canary"] = "offline"
        elif (rs := [r for _, _, r in readings(net, {c.name: f})]) and not any(map(_through, rs)):
            out[f"{c.name} canary"] = "none"
    # acme-dns as the manager found it (app.acme): what a round didn't probe stays as last alerted.
    for u in net.utility:
        if (p := o.probes.get(u.name)) is None:
            keep(f"{u.name} acme-dns")
            keep(f"{u.name} cert")
            continue
        if p.api != "ok" or p.dns not in ("ok", "skipped"):
            out[f"{u.name} acme-dns"] = "api" if p.api != "ok" else "zone"
        if p.cert_days is not None and p.cert_days < CERT_DAYS:
            out[f"{u.name} cert"] = "expired" if p.cert_days < 0 else "expiring"
    # A rollout paused (app.rollout), by the first machine of its wave in the roster.
    if (r := o.rollout) and r.paused and (at := [n for n in r.waves[r.wave] if net.find(n)]):
        out[f"{at[0]} rollout"] = "paused"
    return out


def due(now: dict[str, str], alerted: dict[str, list], at: int) -> list[tuple[str, str | None, str | None]]:
    """What changed since last alerted, as (key, was, is): an item whose last
    alert is younger than HOLD waits."""
    out = []
    for k in sorted(set(now) | set(alerted)):
        was, when = alerted.get(k, (None, 0))
        if now.get(k) != was and at - when >= HOLD:
            out.append((k, was, now.get(k)))
    return out


def mark(alerted: dict[str, list], sent: list[tuple], names: set[str], at: int) -> None:
    """The changes sent, into alerted, as [word, when]; drops a machine's that
    left the roster, and an item back to fine once HOLD has passed."""
    for k, _, word in sent:
        alerted[k] = [word, at]
    for k in [k for k, (w, when) in alerted.items() if k.split()[0] not in names or (w is None and at - when >= HOLD)]:
        del alerted[k]


def said(aspect: str, was: str | None, now: str | None, cdns: dict[str, str] | None = None) -> str:
    """cdns: each named CDN's name, by its hosts lowercased."""
    what, _, path = aspect.partition(":")
    if what == "path":
        cdn = path.startswith("cdn:") and (cdns or {}).get(path[4:].lower())
        name = path if path in PATHS else f"CDN {cdn}" if cdn else "a CDN" if path.startswith("cdn:") else "a path"
        return f"{name} {'off' if now else 'on'}"
    if what == "stands":
        return f"stands in for {now}" if now else "waits again"
    if what == "document":
        return f"REFUSED document {now.split()[1]}" if now else "refuses no document"
    return {("burnt", "burnt"): "burnt", ("burnt", None): "back",
            ("row", "stale"): "its row went stale: down or cut off", ("row", "down"): "services down",
            ("row", None): "up again",
            ("canary", "offline"): "its own network lost the internet",
            ("canary", "none"): "gets through to none of its targets", ("canary", None): "gets through again",
            ("cert", "expiring"): f"its certificate runs out in under {CERT_DAYS} days",
            ("cert", "expired"): "its certificate ran out", ("cert", None): "its certificate was renewed",
            ("acme-dns", "api"): "its API doesn't answer: certificates under acme-dns don't renew",
            ("acme-dns", "zone"): "its zone doesn't answer: certificates under acme-dns don't renew",
            ("acme-dns", None): "answers again",
            ("rollout", "paused"): "the release rollout paused at its wave: see the manager",
            ("rollout", None): "the release rollout is paused no more"}[what, now]


def lines(net: Network, changes: list[tuple]) -> list[str]:
    """One line per change, "<kind> <machine>: <word>", LINES at most; a
    cover app's as "cover app <product> on <host>", whose site a down app
    answers with 502, itself a sign."""
    out, named = [], {h: c.name for h, (_, c) in held(net).items() if c.name}
    for key, was, now in changes:
        name, aspect = key.split(" ", 1)
        m, word = net.find(name), said(aspect, was, now, named)
        if isinstance(m, App):
            out.append(f"cover app {m.product} on {m.host}: {word}" +
                       (": its site answers visitors with 502" if aspect == "row" and now else ""))
        else:
            out.append(f"{m.kind} {name}: {word}")
    return out[:LINES] + [f"and {len(out) - LINES} more: see the manager"] * (len(out) > LINES)
