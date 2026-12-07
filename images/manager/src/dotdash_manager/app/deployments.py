"""The deployment log: each time documents went out, the operator's Publish,
auto-apply, a rollout's wave or a renewal, and what became of each machine's: published as
which serial or failed, then applied, refused or superseded by a later one,
as its fleet row says at the rounds after.

Publishing and applying are two facts: a document in the bucket is not one a
machine runs. A deployment keeps what Apply showed of each document, the
change lines alone (a secret as its fingerprint), never the document, and
the newest KEEP deployments, in Observed, under the observe loop's lock.
"""

from typing import Literal

from ..core.roster import Machine, Network
from .aggregate import Deployment, Observed, Shipped
from .apply import diff, last
from .views import epoch, renames

# ponytail: the log lives in network.sealed, rewritten whole each round: a
# hundred deployments of a few lines each. A store of its own if it must grow.
KEEP = 100
# Change lines kept per machine, then how many more.
LINES = 20
# What an auto-apply's reason names, then how many more.
REASONS = 5


def changes(old: dict | None, new: dict, moved: dict[str, tuple[str, str]] | None = None) -> list[str]:
    """What new changes of old, as Apply's lines: '<section> <name>[ <item>]: <summary>', the name once where
    it is its section's own ('release: 0.31.0', not 'release release: 0.31.0')."""
    lines = [f"{c.section}{f' {c.name}' if c.name != c.section else ''}{f' {c.item}' if c.item else ''}: {c.summary}"
             for c in diff(old, new, moved)]
    return lines[:LINES] + ([f"and {len(lines) - LINES} more"] if len(lines) > LINES else [])


def event(machine: str, what: str) -> str:
    """A health.events entry in words."""
    kind, _, x = what.partition(":")
    said = {"off": f"{machine}'s {x} off", "on": f"{machine}'s {x} back on",
            "stands-in": f"{machine} stands in for {x}", "waits": f"{machine} stands in no more"}
    return said.get(kind, f"{machine} {what}")


def reason(o: Observed, roster: Network, docs: dict[str, dict], events: list[list], since: int) -> str | None:
    """What set an auto-apply of docs off, as far as its round tells: the
    canaries' verdicts that changed (events, health.events), the machines
    renamed since the round before (at since), the machines getting their
    first document; else the facts and rows its documents follow, by the
    names they change. None with nothing to send."""
    if not docs:
        return None
    said = [event(m, what) for _, m, what in events]
    said += [f"{r.was} renamed {r.name}" for rs in renames(o.former, o.former_at).values() for r in rs
             if r.at is not None and r.at >= since]
    first = [n for n in docs if last(o, roster.find(n)) is None]
    said += [f"first document for {', '.join(first)}"] if first else []
    if not said:
        names = dict.fromkeys(f"{c.name} {c.item}" if c.item else c.name
                              for n, d in docs.items() for c in diff(last(o, roster.find(n)).document, d))
        said = ["new facts" + (f": {', '.join(names)}" if names else "")]
    return "; ".join(said[:REASONS] + ([f"{len(said) - REASONS} more"] if len(said) > REASONS else []))


def shipped(m: Machine, serial: int | None, why: str | None, lines: list[str] | None = None) -> Shipped:
    return Shipped(name=m.name, kind=m.kind, serial=serial or None, state="sent" if serial else "failed",
                   why=None if serial else why or "no serial", changes=lines or [])


def record(o: Observed, cause: Literal["publish", "auto-apply", "rollout", "renewal"], at: int,
           machines: list[Shipped], revision: int | None = None, reason: str | None = None) -> None:
    """A deployment of machines, the newest KEEP kept, with an auto-apply's or a rollout's reason."""
    if machines:
        o.deployments = [*o.deployments, Deployment(at=at, cause=cause, revision=revision, machines=machines,
                                                    reason=reason)][-KEEP:]


def settle(o: Observed, rows: dict[str, dict], now: int) -> None:
    """What each machine sent a document and not heard of since did with
    it, by its row: applied (it, or a later one first: superseded), or
    refused at a step for a reason. A row that says neither leaves it sent."""
    for d in o.deployments:
        for s in d.machines:
            if s.state != "sent" or s.serial is None:
                continue
            sync = (rows.get(s.name) or {}).get("sync") or {}
            applied, refused = sync.get("applied") or {}, sync.get("refused") or {}
            if refused.get("serial") == s.serial:
                s.state, s.at = "refused", epoch(refused.get("at")) or now
                s.why = " ".join(w for w in (refused.get("step"), refused.get("class")) if w) or None
            elif (applied.get("serial") or 0) >= s.serial:
                s.state = "applied" if applied["serial"] == s.serial else "superseded"
                s.at = epoch(applied.get("at")) or now
            elif (refused.get("serial") or 0) > s.serial:
                s.state, s.at = "superseded", epoch(refused.get("at")) or now
