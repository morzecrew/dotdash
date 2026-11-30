"""The observe loop. While the manager is unlocked, every INTERVAL, it reads
every joined machine's facts, fleet row and newest serial, judges what the
canaries found (core.health), and renews the documents nearing their expiry.

It reads outside the network's lock, as each read waits on the target, and
applies what it read under it. Renewals render from live alone, so an edit
half made in the draft never leaks out with one, and publish only a document
unchanged from the last one published: one that changed is a publish, the
operator's or auto-apply's.

While the manager is locked or the laptop is off, nothing renews. A machine
whose document in force passes expires_at with nothing newer published keeps
running what it applied: morzer's sync cycle then finds the newest serial is
the one applied (internal/lifecycle/ops/sync.go:259), calls it expired
(currentOrExpired, :373) and ends there (:152), before anything runs; it
records the outcome alone and notifies sync.expired once (recordFetch, :573),
and doctor's sync.authority warns (internal/lifecycle/ops/doctor.go:853). Only
a new document that has already expired is refused (:325). So documents are
valid for Settings.valid_days, 30 by default, and renewed every RENEW_AFTER.
"""

import asyncio
import copy
import hashlib
import json
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime

from forze.application.execution import ExecutionContext
from forze.application.execution.background import BackgroundLoopControl

from .. import Refused
from ..adapters.morzer import Morzer
from ..core import addresses, health, keys, traffic
from ..core.render import render
from .aggregate import Aggregate, Kept, Observed
from .vault import Vault

log = logging.getLogger(__name__)

INTERVAL = 600
# An unchanged document is published again once it is this old, or half its
# validity where that is shorter. A machine has weeks left on its document
# whenever the laptop goes to sleep.
RENEW_AFTER = 3 * 86400


def digest(doc: dict) -> str:
    return hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()


def renew_after(valid_for: int) -> int:
    return min(RENEW_AFTER, valid_for // 2)


def when(t: int) -> str:
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%d %H:%M UTC")


def judge(net: Aggregate, o: Observed, facts: dict, now: int) -> tuple[set[str], dict, dict, set[str], list[str]]:
    """The canaries' new readings into o: health, events, stands, the relays
    devices don't get (out), traffic and addresses, judged against live.
    Returns the relays to leave out, the paths off, the spares standing in,
    who gets the hello split, and the warnings."""
    live = net.live.roster
    before = copy.deepcopy(o.health)
    burnt, said = health.judge(live, facts, o.health, o.rows, now)
    held, stands, more = health.spares(live, facts, o.health, burnt)
    said += more
    off, more = health.blocked(live, facts, o.health, burnt)
    said += more
    split, more = health.splits(live, o.health, burnt)
    said += more
    o.events += health.events(before, o.health, o.stands, stands, now, {t.name for t in [*live.server, *live.relay]})
    del o.events[:-health.EVENTS]
    o.stands, o.out = stands, sorted(burnt | held)
    # Relays count devices by pseudonym, which names maps back.
    names = keys.pseudonyms(live, net.live.state())
    traffic.record(o.traffic, facts, now, names)
    # Yesterday's whole day and today's so far.
    said += traffic.unusual(o.traffic, since=traffic.day(now - 86400))
    addresses.record(o.addresses, facts, now, names)
    said += addresses.seen(o.addresses, since=now - 86400)
    said += health.certs(live, facts)
    return burnt | held, off, stands, split, said


class Observer:
    def __init__(self, vault: Vault, morzer: Callable[..., Morzer] = Morzer, clock: Callable[[], float] = time.time):
        self.vault, self.morzer, self.clock = vault, morzer, clock
        self.control = BackgroundLoopControl(name="observe")

    def start(self, ctx: ExecutionContext) -> None:
        """Starts the loop, at setup or unlock, with a round at once. The
        runtime stops it at shutdown; locking exits."""
        if self.control.running:
            return
        self.control.arm()
        self.control.task = asyncio.create_task(self._loop(), name="observe")
        ctx.drainables.register(self.control)

    async def _loop(self) -> None:
        while True:
            try:
                await self.observe()
            except Exception:
                log.exception("observe: the round failed")
            if await self.control.sleep_or_stop(INTERVAL):
                return

    async def observe(self) -> None:
        """One round. Nothing before the authority is set."""
        net = self.vault.network
        if net is None or net.authority is None:
            return
        mz = self.morzer(net.authority, net.machines())
        now = int(self.clock())
        kept = {n: k.model_dump() for n, k in net.observed.facts.items()}
        facts, problems = await asyncio.to_thread(mz.gather, kept, now)
        rows = await asyncio.to_thread(mz.rows)
        try:
            serials, said = await asyncio.to_thread(mz.published), []
        except Refused as e:
            serials, said = None, [str(e)]

        async with self.vault.changes:
            net = self.vault.network
            o = net.observed.model_copy(deep=True)
            o.at, o.problems, o.rows = now, problems, rows
            o.facts = {n: Kept(**k) for n, k in kept.items()}
            o.serials = o.serials if serials is None else serials
            names = {m.name for m in net.machines()}
            o.published = {n: p for n, p in o.published.items() if n in names}
            out, off, stands, split, more = judge(net, o, facts, now)
            docs, o.waiting = render(net.live.roster, net.live.state(o.split), facts, out, off, stands, split)
            o.verdicts = said + more + await self.renew(mz, net, o, docs, now)
            net.observed = o
            await self.vault.save()

    async def renew(self, mz: Morzer, net: Aggregate, o: Observed, docs: dict, now: int) -> list[str]:
        """Publishes again each live machine's document that is unchanged from
        the last one it was sent and older than renew_after, valid for
        valid_days from now. Under the lock, as a publish is."""
        valid = net.settings.valid_days * 86400
        said = []
        for m in net.live.roster.machines:
            last, doc = o.published.get(m.name), docs.get(m.name)
            if not (m.joined and doc and last and last.id == m.id and last.digest == digest(doc)
                    and now - last.at >= renew_after(valid)):
                continue
            serial, why = await asyncio.to_thread(mz.publish, m, doc, valid)
            if serial:
                o.published[m.name] = last.model_copy(update={"serial": serial, "at": now, "expires_at": now + valid})
            else:
                said.append(f"{m.name}: renewing its document failed, which expires {when(last.expires_at)}: {why}")
        return said
