"""What a machine's own fleet row and the newest document published for it say
of it, as the machines read model shows it (app.views). Pure, and says no
secret."""

from datetime import datetime

from .health import BURN_AFTER

# A machine whose fleet row a newer morzer wrote: the manager's refuses the
# row whole, and won't publish to it or read its facts.
OLDER = "the manager's morzer is older than this machine's: update the manager"


def document(published: int, sync: dict | None, newer: str | None = None) -> tuple[str, str]:
    """What a machine did with the newest document published for it, and
    whether that is ok, pending or bad. The row keeps the last document
    applied and the last refused, so a refusal older than an apply is past.
    newer: a newer morzer than the manager's (this release) wrote its row."""
    if not published:
        return "none published", "ok"
    if sync is None:
        return OLDER if newer else "not following the manager", "bad"
    if not sync["enabled"]:
        return "sync off", "bad"
    applied, refused = sync["applied"] or {}, sync["refused"] or {}
    if applied.get("serial", 0) >= published:
        waits = f"; for the update: {', '.join(sync['pending'])}" if sync["pending"] else ""
        return f"applied {published}{waits}", "ok"
    if refused.get("serial", 0) >= published:
        why = refused["class"] or refused["step"] or "refused"
        return f"REFUSED {published} {why}" + (f": {', '.join(refused['names'])}" if refused["names"] else ""), "bad"
    # current: morzer's word for "the newest document is the one applied already", as well as ok.
    fetch = f", last fetch {sync['fetch']}" if sync["fetch"] not in (None, "ok", "current") else ""
    return f"pending {published}{fetch}", "pending"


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


def busy(row: dict, ceiling: int = RUNNING) -> str | None:
    """The operation in RECREATE its row was written during (within ceiling
    seconds of its start), or just after (SETTLED): its kind, or None."""
    op = row.get("operation") or {}
    at, written = epoch(op.get("at")), epoch(row.get("published_at"))
    within = {"running": ceiling, "succeeded": SETTLED}.get(op.get("outcome") or "")
    if op.get("kind") in RECREATE and within and at is not None and written is not None and written - at <= within:
        return op["kind"]
    return None


def health(row: dict | None, newer: str | None = None, ceiling: int = RUNNING) -> tuple[str, bool, str | None]:
    """Its own fleet row's word on it, whether that is bad (stale, or services
    down; or that a newer morzer wrote it: newer, as document), and the
    operation it was written during (busy) where that alone made it bad,
    which is then not bad."""
    if row is None:
        return (f"its fleet row comes from a newer morzer than the manager's ({newer}): update the manager" if newer
                else "no verified row"), True, None
    age = row["age"].replace("m0s", "m")
    if row["stale"]:
        return f"STALE, row {age}", True, None
    services, running = row["services"], row["running"]
    counted = services is not None and running is not None
    said = f"{running}/{services} up, row {age}" if counted else f"not checked, row {age}"
    down = bool(row["problem"]) or (counted and running < services)
    kind = busy(row, ceiling) if down else None
    return said, down and not kind, kind


def path(fails: int) -> str:
    """A path as its canaries found it: ok, off after BURN_AFTER failed
    readings in a row, else how many it failed so far."""
    return "ok" if fails == 0 else "off" if fails >= BURN_AFTER else f"failed {fails}x"
