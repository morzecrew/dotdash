"""Updates in waves. A Publish that moves more than one machine to a named
release (apply.planned) starts a rollout, Observed.rollout, in place of
sending the release to them all at once: with the sync hint every one would
fetch within a minute, every server of a group and every relay recreating
together, and a relay syncing through its tunnel would fail its own backup
while its servers update.

The waves are planned once, at Publish (waves): one server of each group at a
time, the groups side by side; then the relays, half of them at a time; then
the canaries and clients together. A machine of a wave still to come (held)
gets every document with the release it had (apply.release_now), wherever one
is rendered, until its wave starts: hold where its update timer decided, so a
rollout paused overnight doesn't turn into every relay updating at 04:00.

The observe round moves it on (advance): a wave is done once each of its
machines' rows says it runs its new release, fresh, every service up and
nothing under way; after one more round, to settle, the next wave's documents
go out. It pauses, sending nothing more, when one of them fails its update or
refuses its document after the wave went out, or the wave runs past
Settings.update_minutes. Go on now (next) starts the next wave whatever the
state; Stop leaves the machines it hadn't reached on the release they had
(kept), in the roster as in their documents. Pure.
"""

from ..core import status
from .aggregate import Activity, Rollout

# How a machine's last operation ended, as morzer's journal says, that stops the rollout.
FAILED = {"failed", "compensated", "interrupted", "requires-manual-intervention"}


def waves(machines: list[tuple[str, str, str | None]]) -> list[list[str]]:
    """The waves machines go in, each given as (name, kind, its group: a
    server's), in their order: a server of each group per wave; then the
    relays, half of them rounded up per wave; then the canaries and clients."""
    groups: dict[str | None, list[str]] = {}
    for name, kind, group in machines:
        if kind == "server":
            groups.setdefault(group, []).append(name)
    out = [[g[i] for g in groups.values() if i < len(g)] for i in range(max(map(len, groups.values()), default=0))]
    relays = [name for name, kind, _ in machines if kind == "relay"]
    size = max(1, (len(relays) + 1) // 2)
    out += [relays[i:i + size] for i in range(0, len(relays), size)]
    rest = [name for name, kind, _ in machines if kind in ("canary", "client", "utility", "app")]
    return out + ([rest] if rest else [])


def held(r: Rollout | None) -> set[str]:
    """The machines of the waves still to come, whose documents keep the release they had."""
    return {n for w in r.waves[r.wave + 1:] for n in w} if r else set()


def done(row: dict | None, version: str, ceiling: int, settled: int = status.SETTLED) -> bool:
    """Whether a machine's fleet row says its update is over: not stale, on
    version, every service running and no operation under way or just over
    (status.busy, within ceiling seconds of its start, or settled seconds of
    its success: a wave waits that out, a machine's own page doesn't)."""
    return (bool(row) and not row["stale"] and row.get("version") == version and row["services"] is not None
            and row["running"] == row["services"] and not status.busy(row, ceiling, settled))


def failed(name: str, row: dict | None, since: int, serial: int | None) -> str | None:
    """Why name's row stops the rollout, or None: an update or apply of its
    that failed since since, or a refusal of serial, the last document sent it."""
    op = (row or {}).get("operation") or {}
    if op.get("kind") in ("update", "apply") and op.get("outcome") in FAILED and (status.epoch(op.get("at")) or 0) >= since:
        return f"{name}'s {op['kind']} ended {op['outcome']}"
    if serial and (row or {}).get("sync") and status.document(serial, row["sync"])[0].startswith("REFUSED"):
        return f"{name} refused its document"
    return None


def advance(r: Rollout, rows: dict, serials: dict[str, int], now: int, ceiling: int) -> Rollout | None:
    """r after a round that read rows, with serials, the last document sent
    each machine: paused, saying why, when a machine of its wave failed or
    refused (failed), or the wave ran ceiling seconds without being done; at
    a wave done at two rounds running, the next one (next); paused, as it was."""
    if r.paused:
        return r
    wave = r.waves[r.wave]
    if why := next((w for n in wave if (w := failed(n, rows.get(n), r.since, serials.get(n)))), None):
        return r.model_copy(update={"paused": why, "settled": False})
    if all(done(rows.get(n), r.to[n], ceiling) for n in wave):
        return next_wave(r, now) if r.settled else r.model_copy(update={"settled": True})
    if now - r.since > ceiling:
        left = [n for n in wave if not done(rows.get(n), r.to[n], ceiling)]
        return r.model_copy(update={"paused": f"wave {r.wave + 1} ran past {ceiling // 60} minutes: "
                                              f"{', '.join(left)} not done", "settled": False})
    return r.model_copy(update={"settled": False})


def next_wave(r: Rollout, now: int) -> Rollout | None:
    """The next wave, sent now, the one before as it is; None after the last."""
    if r.wave + 1 >= len(r.waves):
        return None
    return r.model_copy(update={"wave": r.wave + 1, "since": now, "settled": False, "paused": None})


def kept(r: Rollout) -> dict[str, str]:
    """What Stop writes as each held machine's own release: the one it had,
    or hold for one its update timer decided, which would otherwise install
    the newest release at night."""
    return {n: r.was[n] or "hold" for n in held(r)}


def within(r: Rollout, names: set[str]) -> Rollout:
    """r with the machines in names alone: a wave left empty reads done."""
    return r.model_copy(update={"waves": [[n for n in w if n in names] for w in r.waves]})


def plan(r: Rollout) -> str:
    """The waves in a line: "a1 b1 · a2 · r1 r2 · c1"."""
    return " · ".join(" ".join(w) for w in r.waves)


def line(at: int, r: Rollout, what: str, said: str, machines: list[str], outcome: str = "ok") -> Activity:
    """A rollout's turn in the activity log (started, paused, stopped, done):
    "Rollout of <version>[ <what>]: <said>"."""
    to = ", ".join(sorted(set(r.to.values())))
    return Activity(at=at, kind="rollout", what=what, outcome=outcome, machines=machines,
                    said=f"Rollout of {to}{'' if what == 'started' else f' {what}'}: {said}")
