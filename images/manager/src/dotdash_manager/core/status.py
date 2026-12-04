"""What a machine's own fleet row and the newest document published for it say
of it, as the machines read model shows it (app.views). Pure, and says no
secret."""

from .health import BURN_AFTER


def document(published: int, sync: dict | None) -> tuple[str, str]:
    """What a machine did with the newest document published for it, and
    whether that is ok, pending or bad. The row keeps the last document
    applied and the last refused, so a refusal older than an apply is past."""
    if not published:
        return "none published", "ok"
    if sync is None:
        return "not following the manager", "bad"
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


def health(row: dict | None) -> tuple[str, bool]:
    """Its own fleet row's word on it, and whether that is bad: stale, or
    services down."""
    if row is None:
        return "no verified row", True
    age = row["age"].replace("m0s", "m")
    if row["stale"]:
        return f"STALE, row {age}", True
    services, running = row["services"], row["running"]
    if services is None or running is None:
        return f"not checked, row {age}", bool(row["problem"])
    return f"{running}/{services} up, row {age}", bool(row["problem"]) or running < services


def path(fails: int) -> str:
    """A path as its canaries found it: ok, off after BURN_AFTER failed
    readings in a row, else how many it failed so far."""
    return "ok" if fails == 0 else "off" if fails >= BURN_AFTER else f"failed {fails}x"
