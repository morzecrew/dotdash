"""The activity log: what happened to the network, newest first, each line
with its time, kind, outcome, a short text and the machines it names.

Deployments are read from the deployment log (app.deployments), so their
outcome follows what each machine did since. The rest is kept here, in
Observed.activity, under the network's lock: each snapshot and Verify
(app.backups), each machine rename (the observe loop's), a rollout's start,
pause, stop and end (app.rollout), and each check
going between pass, warning and fail (app.checks), as the observe loop
computes them after its round. The newest KEEP lines of the last DAYS days.
"""

from ..core.roster import Machine
from .aggregate import Activity, Deployment, Observed, Outcome
from .checks import Check

KEEP = 500
DAYS = 30
DAY = 86400
CAUSES = {"publish": "Published revision {revision}", "auto-apply": "Auto-apply", "rollout": "Rollout {reason}",
          "renewal": "Documents renewed"}
OUTCOMES = {"pass": "ok", "warning": "warning", "fail": "failed"}


def add(o: Observed, line: Activity) -> None:
    o.activity = [*(a for a in o.activity if a.at > line.at - DAYS * DAY), line][-KEEP:]


def deployment(d: Deployment) -> Activity:
    """A deployment as a line: failed once a machine failed or refused its
    document, pending while one has not taken it, ok once every one has."""
    states = [s.state for s in d.machines]
    bad = [s.name for s in d.machines if s.state in ("failed", "refused")]
    took = sum(s in ("applied", "superseded") for s in states)
    head = CAUSES[d.cause].format(revision=d.revision, reason=d.reason)
    # A Publish that starts a rollout: its first wave.
    head += f", {d.reason}" if d.cause == "publish" and d.reason else ""
    said = f"{head}: {took} of {len(states)} applied"
    return Activity(at=d.at, kind="deployment", what=d.cause, said=said + (f"; not {', '.join(bad)}" if bad else ""),
                    outcome="failed" if bad else "pending" if "sent" in states else "ok",
                    machines=[s.name for s in d.machines])


def timeline(o: Observed, machines: list[Machine], now: int) -> list[Activity]:
    """Every line of the last DAYS days, newest first, the newest KEEP. A
    machine renamed since a line is named by the name it has now."""
    names = {m.name for m in machines}
    now_named = lambda n: n if n in names else o.former.get(n, n)
    # A stopped rollout's documents are its stopped line's (app.rollout): one line for one event.
    sent = [deployment(d) for d in o.deployments if (d.cause, d.reason) != ("rollout", "stopped")]
    # Each kept oldest first: reversed, lines of one second stay newest first.
    lines = sorted([*o.activity, *sent][::-1], key=lambda a: a.at, reverse=True)  # noqa: C415
    return [a.model_copy(update={"machines": list(dict.fromkeys(map(now_named, a.machines)))})
            for a in lines if a.at > now - DAYS * DAY][:KEEP]


def snapshot(at: int, reason: str, local: Outcome, bucket: Outcome, mirror: Outcome | None) -> Activity:
    """A snapshot's line: failed when it wasn't kept here, a warning when a
    copy off the machine was refused."""
    where = {"here": local, "the bucket": bucket} | ({"the mirror": mirror} if mirror else {})
    kept = [w for w, o in where.items() if o.ok]
    said = "; ".join([f"kept {', '.join(kept)}" if kept else "not kept",
                      *(f"{w}: {o.said}" for w, o in where.items() if not o.ok)])
    return Activity(at=at, kind="snapshot", what=reason, said=f"Snapshot: {said}",
                    outcome="failed" if not local.ok else "ok" if len(kept) == len(where) else "warning")


def verified(at: int, got: dict[str, Outcome]) -> Activity:
    return Activity(at=at, kind="verify", said="; ".join(o.said for o in got.values()),
                    outcome="ok" if all(o.ok for o in got.values()) else "failed")


def renamed(at: int, old: str, new: str) -> Activity:
    return Activity(at=at, kind="rename", what=old, outcome="ok", said=f"Renamed {old} to {new}", machines=[new])


def transitions(o: Observed, checks: list[Check], at: int) -> bool:
    """A line for each check now in another state of pass, warning and fail
    than the last it was in; one seen for the first time, unknown or with
    nothing to check changes nothing. Returns whether anything was kept."""
    changed = False
    for c in checks:
        if c.state not in OUTCOMES or o.checks.get(c.key) == c.state:
            continue
        if c.key in o.checks:
            add(o, Activity(at=at, kind="check", what=c.key, outcome=OUTCOMES[c.state], said=f"{c.title}: {c.said}",
                            machines=c.machines))
        o.checks = {**o.checks, c.key: c.state}
        changed = True
    return changed
