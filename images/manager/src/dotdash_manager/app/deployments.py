"""The deployment log: each time documents went out, the operator's Publish,
auto-apply or a renewal, and what became of each machine's: published as
which serial or failed, then applied, refused or superseded by a later one,
as its fleet row says at the rounds after.

Publishing and applying are two facts: a document in the bucket is not one a
machine runs. A deployment keeps what Apply showed of each document, the
change lines alone (a secret as its fingerprint), never the document, and
the newest KEEP deployments, in Observed, under the observe loop's lock.
"""

from typing import Literal

from ..core.roster import Machine
from .aggregate import Deployment, Observed, Shipped
from .apply import diff
from .views import epoch

# ponytail: the log lives in network.sealed, rewritten whole each round: a
# hundred deployments of a few lines each. A store of its own if it must grow.
KEEP = 100
# Change lines kept per machine, then how many more.
LINES = 20


def changes(old: dict | None, new: dict) -> list[str]:
    """What new changes of old, as Apply's lines: '<section> <name>[ <item>]: <summary>'."""
    lines = [f"{c.section} {c.name}{f' {c.item}' if c.item else ''}: {c.summary}" for c in diff(old, new)]
    return lines[:LINES] + ([f"and {len(lines) - LINES} more"] if len(lines) > LINES else [])


def shipped(m: Machine, serial: int | None, why: str | None, lines: list[str] | None = None) -> Shipped:
    return Shipped(name=m.name, kind=m.kind, serial=serial or None, state="sent" if serial else "failed",
                   why=None if serial else why or "no serial", changes=lines or [])


def record(o: Observed, cause: Literal["publish", "auto-apply", "renewal"], at: int, machines: list[Shipped],
           revision: int | None = None) -> None:
    """A deployment of machines, the newest KEEP kept."""
    if machines:
        o.deployments = [*o.deployments, Deployment(at=at, cause=cause, revision=revision, machines=machines)][-KEEP:]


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
