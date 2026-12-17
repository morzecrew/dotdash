"""The observe loop. While the manager is unlocked, every
Settings.observe_every seconds (INTERVAL before setup), it reads
every joined machine's facts, fleet row and newest serial, judges what the
canaries found (core.health), publishes what that changes (auto-apply), and
signs again the documents nearing their expiry. And Publish, the operator's,
which sends the draft as Apply previewed it and makes it live: then a round
every FAST, until every machine sent a document says in its row that it
applied or refused it, or HURRY passes. A machine fetches within its own
sync.interval (15 minutes by default), which no document sets, so this is how
soon Apply and Machines show it picked up.

It reads outside the network's lock, as each read waits on the target, and
applies what it read under it. Auto-apply renders from live alone, which only
Publish changes, so an edit half made in the draft never goes out with it, nor
with a renewal. It publishes every live machine's document that differs from
the last one published for it: a relay burnt or back, a path off or on, the
hello split, a spare standing in, and the facts they follow (a server that
applied its keys, a relay's new line), as a timer's sync did. Off
(Settings.auto_apply), only Publish changes a document.

A rollout (app.rollout), the waves a Publish sends a release in, moves on at
each round before auto-apply renders: a wave done at two rounds running, the
next wave's machines get their last document with the release they go to,
sent as auto-apply sends, as a deployment of its own. Go on now and Stop do
the same at once, between rounds.

Renewals sign again the last document published for each live machine, as it
was, once it is RENEW_AFTER old: with auto-apply off too, so none expires
while documents wait for Publish. While the manager is locked or the laptop is
off, nothing renews. A machine whose document in force passes expires_at with
nothing newer published keeps running what it applied: morzer's sync cycle
then finds the newest serial is the one applied
(internal/lifecycle/ops/sync.go:259), calls it expired (currentOrExpired,
:373) and ends there (:152), before anything runs; it records the outcome
alone and notifies sync.expired once (recordFetch, :573), and doctor's
sync.authority warns (internal/lifecycle/ops/doctor.go:853). Only a new
document that has already expired is refused (:325). So documents are valid
for Settings.valid_days, 30 by default, and renewed every RENEW_AFTER.

With a Telegram bot's token and a chat set, each round ends by sending what
changed since the last alert (core.alerts) as one message, outside the lock.
A message that fails is logged and kept for Settings, and the next round
sends what still differs: never failing the round.

Each round also adds what it read to the history (points, adapters.history),
then keeps the checks that changed state in the activity log (app.activity)
and, in the background, reads each kind's newest release once it is due
(app.releases).
"""

import asyncio
import copy
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Literal

from forze.application.execution import ExecutionContext
from forze.application.execution.background import BackgroundLoopControl
from forze.base.exceptions import exc

from .. import Refused
from ..adapters import telegram
from ..adapters.morzer import Morzer
from ..core import addresses, alerts, health, keys, traffic
from ..core.roster import Canary, Network, Relay, Server
from . import acme, activity, apply, checks, deployments, draft, hint, rollout, through
from .aggregate import Aggregate, Kept, Observed, Published, Rollout
from .apply import Sent, digest
from .backups import Backups, Outcome
from .cleanip import Ips
from .releases import Releases
from .tickets import gather
from .vault import Vault
from .views import _typed, counted, exits

log = logging.getLogger(__name__)

INTERVAL = 60
FAST = 30
HURRY = 600
DAY = 86400
# An unchanged document is published again once it is this old, or half its
# validity where that is shorter. A machine has weeks left on its document
# whenever the laptop goes to sleep.
RENEW_AFTER = 3 * 86400


def renew_after(valid_for: int) -> int:
    return min(RENEW_AFTER, valid_for // 2)


def when(t: int) -> str:
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%d %H:%M UTC")


def took(row: dict | None, serial: int) -> bool:
    """Whether a machine's fleet row says it applied or refused the document
    of serial, or a later one."""
    sync = (row or {}).get("sync") or {}
    return any((sync.get(k) or {}).get("serial", 0) >= serial for k in ("applied", "refused"))


def judge(net: Aggregate, o: Observed, facts: dict, now: int) -> tuple[list[str], list[list]]:
    """The canaries' new readings into o: health, events, stands, the relays
    devices don't get (out) and those some pools' don't (hidden), traffic and
    addresses, judged against live. Returns the warnings and the round's
    events; render judges the rest again (apply.documents), as a reading
    counts once."""
    live = net.live.roster
    before = copy.deepcopy(o.health)
    health.judge(live, facts, o.health, o.rows, now)
    out, _, stands, _, hidden, said = apply.verdicts(live, facts, o)
    fresh = health.events(before, o.health, o.stands, stands, now, {t.name for t in [*live.server, *live.relay]})
    o.events += fresh
    del o.events[:-health.EVENTS]
    o.stands, o.out, o.hidden = stands, sorted(out), hidden
    # Relays count devices by pseudonym, which names maps back.
    names = keys.pseudonyms(live, net.live.state())
    traffic.record(o.traffic, facts, now, names, {s.name: live.group_of(s) for s in live.server})
    # Yesterday's whole day and today's so far.
    said += traffic.unusual(o.traffic, since=traffic.day(now - 86400))
    addresses.record(o.addresses, facts, now, names)
    said += addresses.seen(o.addresses, since=now - 86400)
    said += health.certs(live, facts)
    return said, fresh


def alerting(net: Aggregate, o: Observed, facts: dict, now: int) -> tuple | None:
    """What a round alerts, under the lock: the token, the chat, the message
    and the changes it says. With alerts off, none, and what was alerted is
    forgotten, so turning them on says what is bad then."""
    s, live = net.settings, net.live.roster
    if not (s.telegram_token and s.telegram_chat):
        o.alerts = {}
        return None
    alerts.mark(o.alerts, [], {m.name for m in live.machines}, now)
    if not (changes := alerts.due(alerts.states(live, o, facts, o.alerts, s.update_minutes * 60), o.alerts, now)):
        return None
    return s.telegram_token, s.telegram_chat, "\n".join([when(now), *alerts.lines(live, changes)]), changes


def points(net: Aggregate, facts: dict, before: dict[str, Kept], problems: dict[str, str],
           rows: dict) -> dict[str, int]:
    """What a round adds to the history, by key:

    - canary/<target>/<canary>/path/<path>: 1 through, 0 not; .../ms/<path>,
      its latency; .../first/<path>, its first fetch, on a new connection;
      .../hop, the canary's connect to the target; .../cdn/<name>, 1 or 0:
      once per reading (its checked_at new since the last round), of a
      canary whose own network was up;
    - upstream/<server>/<tag>: 1 up, 0 down, and .../ms, its delay; and
      relay/<relay>/<group>/<host>: its leg to that server (or relay, with
      via) 1 live, 0 not, and .../ms, its time: while its facts were read
      this round;
    - row/<machine>/fresh: 1 while its own fleet row reads and isn't stale,
      every round, for every joined machine;
    - devices/<relay>/<group>: the devices on a relay's list for that group;
      connected/<machine>: a server's or relay's devices at an address, as
      the device-addresses profile counts them; traffic/<machine>: the bytes
      its devices moved since the facts read before, as the device-traffic
      profile counts them, so a step's total is its mean times its count:
      while its facts were read this round, and carry them;
    - cpu/<machine>, a server's, relay's or canary's host CPU busy, in %,
      .../si its softirq and .../steal its steal, and mem/<machine>, its
      memory in use: once per facts window (load)."""
    out = {}
    for c, key, r in health.readings(net.live.roster, facts):
        last = before.get(c)
        if r.get("internet") is False or (last and last.facts.get("checked_at") == r.get("checked_at")):
            continue
        at = f"canary/{key}/{c}"
        paths, ms, first, cdn = (r.get(k) if isinstance(r.get(k), dict) else {}
                                 for k in ("paths", "latency_ms", "first_ms", "cdn"))
        out |= {f"{at}/path/{p}": int(v) for p, v in paths.items() if type(v) is bool}
        out |= {f"{at}/ms/{p}": v for p, v in ms.items() if type(v) is int and v >= 0}
        out |= {f"{at}/first/{p}": v for p, v in first.items() if type(v) is int and v >= 0}
        if type(r.get("hop_ms")) is int and r["hop_ms"] >= 0:
            out[f"{at}/hop"] = r["hop_ms"]
        out |= {f"{at}/cdn/{h}": int(v) for h, v in cdn.items() if type(v) is bool}
    for m in net.machines():
        if not m.joined:
            continue
        row = rows.get(m.name)
        out[f"row/{m.name}/fresh"] = int(bool(row) and not row.get("stale"))
        f = facts.get(m.name) if m.name not in problems else None
        for tag, u in ((f or {}).get("upstreams") or {}).items():
            out[f"upstream/{m.name}/{tag}"] = int(u["alive"])
            if u.get("delay_ms") is not None:
                out[f"upstream/{m.name}/{tag}/ms"] = u["delay_ms"]
        for g, state in ((f or {}).get("groups") or {}).items():
            ms = state.get("ms") if isinstance(state.get("ms"), dict) else {}
            for host, ok in (state.get("servers") or {}).items():
                out[f"relay/{m.name}/{g}/{host}"] = int(ok)
                if type(ms.get(host)) is int and ms[host] >= 0:
                    out[f"relay/{m.name}/{g}/{host}/ms"] = ms[host]
            if type(state.get("devices")) is int:
                out[f"devices/{m.name}/{g}"] = state["devices"]
        if f and isinstance(m, (Server, Relay)):
            if c := counted(f.get("addresses"), "at"):
                out[f"connected/{m.name}"] = c.devices
            if (n := moved((last := before.get(m.name)) and last.facts.get("traffic"), f.get("traffic"))) is not None:
                out[f"traffic/{m.name}"] = n
        if f and isinstance(m, (Server, Relay, Canary)):
            out |= load(m.name, (last := before.get(m.name)) and last.facts.get("load"), f.get("load"))
    return out


def load(name: str, old, new) -> dict[str, int]:
    """A machine's history keys from the load of its facts kept (old) and its
    new ones: the window's CPU busy, softirq and steal and its memory in use,
    in % from 0 to 100. None without load in both, or where the CPU total
    didn't grow: the same facts read again, or a reboot. Malformed load
    records nothing, and never refuses the facts."""
    try:
        cpu, was = new["cpu"], old["cpu"]
        dt = cpu["total"] - was["total"]
        if dt <= 0:
            return {}
        got = {f"cpu/{name}": 100 * (dt - (cpu["idle"] - was["idle"])) / dt,
               f"cpu/{name}/si": 100 * (cpu["si"] - was["si"]) / dt,
               f"cpu/{name}/steal": 100 * (cpu["steal"] - was["steal"]) / dt,
               f"mem/{name}": 100 * (1 - new["mem"]["available"] / new["mem"]["total"])}
        return {k: min(100, max(0, round(v))) for k, v in got.items()}
    except (ArithmeticError, KeyError, TypeError, ValueError):
        return {}


def moved(old, new) -> int | None:
    """The bytes a machine's device counters moved from old to new, every
    device's summed, from zero where they started again (Xray restarted);
    None without counters in both."""
    if not (isinstance(old, dict) and isinstance(new, dict)
            and isinstance(old.get("devices"), dict) and isinstance(new.get("devices"), dict)):
        return None
    again = abs((new.get("started") or 0) - (old.get("started") or 0)) > 60
    was = {} if again else _typed(old["devices"], int)
    return sum(max(0, n - was.get(k, 0)) for k, n in _typed(new["devices"], int).items())


class Observer:
    def __init__(self, vault: Vault, morzer: Callable[..., Morzer] = Morzer, clock: Callable[[], float] = time.time,
                 backups: Backups | None = None, notify: Callable[..., Awaitable[None]] = telegram.send,
                 releases: Releases | None = None, origin: str | None = None, ips: Ips | None = None,
                 ipapi: Ips | None = None):
        self.vault, self.morzer, self.clock, self.backups, self.notify = vault, morzer, clock, backups, notify
        # The channels' newest releases, and the name the manager is served at
        # (api.app's --origin), which the checks read.
        self.releases, self.origin, self.ips, self.ipapi = releases, origin, ips, ipapi
        # The last alert sent, and the last that failed since: Settings shows them.
        self.alert_sent: Outcome | None = None
        self.alert_failed: Outcome | None = None
        self.control = BackgroundLoopControl(name="observe")
        # One round at a time: the loop's, and a refresh asked for meanwhile.
        self.round = asyncio.Lock()
        # The serial the last Publish sent each machine, until its row says
        # it took it; and until when the loop rounds every FAST for them.
        self.awaited: dict[str, int] = {}
        # How the sync hint's last change went (app.hint), for its card.
        self.hinted: Outcome | None = None
        self.hurry_until = 0.0

    def hurrying(self) -> bool:
        return bool(self.awaited) and self.clock() < self.hurry_until

    def every(self) -> int:
        """Seconds between rounds: the operator's setting, once unlocked."""
        net = self.vault.network
        return net.settings.observe_every if net is not None else INTERVAL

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
            last = self.clock()
            # Awake every FAST at most, so a Publish meanwhile hurries the next round.
            while (left := last + (FAST if self.hurrying() else self.every()) - self.clock()) > 0:
                if await self.control.sleep_or_stop(min(left, FAST)):
                    return

    async def observe(self) -> None:
        """One round, then a snapshot when it published something or the
        newest is a day old. Nothing before the authority is set."""
        async with self.round:
            sent = await self._observe()
        if sent:
            await self.nudge()
        if sent is not None and self.backups and (sent or self.backups.due(int(self.clock()))):
            await self.backups.snapshot("auto-apply" if sent else "daily")
            if not sent:
                # Once a day, the copies that went up read back and opened.
                await self.backups.verify()
        if sent is not None:
            await self.watch()
            net = self.vault.network
            if self.releases:
                # With the release each machine runs, for what a newer one needs there (through.needs).
                self.releases.kick(through.runs(net) if net else ())
            if net:
                for source, key in ((self.ips, net.settings.cleanip_key), (self.ipapi, net.settings.ipapi_key)):
                    if source:
                        source.kick(exits(net), key)

    async def watch(self) -> None:
        """The checks as they stand after the round, each that changed state
        kept in the activity log. The bucket's snapshots listed first, as
        the checks' page lists them, so a restart reads no change."""
        if self.backups:
            await asyncio.to_thread(self.backups.recall)
        b, now = self.backups, int(self.clock())
        async with self.vault.changes:
            net = self.vault.network
            cs = checks.checks(net, b and b.local, b and b.bucket, b and b.mirror, b and b.newest(), self.origin, now,
                               b.unlisted if b else {}, self.ips and self.ips.checks, self.ipapi and self.ipapi.checks)
            if activity.transitions(net.observed, cs, now):
                await self.vault.save()

    async def _observe(self) -> bool | None:
        net = self.vault.network
        if net is None or net.signer is None:
            return None
        mz = self.morzer(net.signer, net.machines())
        now = int(self.clock())
        kept = {n: k.model_dump() for n, k in net.observed.facts.items()}
        facts, problems = await asyncio.to_thread(mz.gather, kept, now)
        utilities = [m.name for m in net.machines() if m.kind == "utility" and m.name in facts]
        probes = await asyncio.to_thread(lambda: {n: acme.probe(facts[n], now) for n in utilities})
        regs = net.settings.registrations
        cnames = await asyncio.to_thread(lambda: {p: acme.challenge(p, (r := regs.get(p)) and r.fulldomain) for p in
                                                  {*acme.parents(net.live.roster, facts), *regs}})
        rows = await asyncio.to_thread(mz.rows)
        self.awaited = {n: serial for n, serial in self.awaited.items() if not took(rows.get(n), serial)}
        try:
            serials, said = await asyncio.to_thread(mz.published), []
        except Refused as e:
            serials, said = None, [str(e)]

        async with self.vault.changes:
            net = self.vault.network
            o = net.observed.model_copy(deep=True)
            # A machine whose row read failed keeps the row read before, as its
            # serial does: a read that got no answer is no news of the machine,
            # and without its release a document stops naming what it took
            # (apply.takes_release, takes_relay_cdns) until the next read.
            rows = {**{n: r for n, r in o.rows.items() if n in mz.unread}, **rows}
            since, o.at, o.problems, o.rows, o.newer = o.at, now, problems, rows, mz.newer
            o.probes, o.cnames = probes, cnames
            # A parent's registration its CNAME now points at: its machines get it from here on.
            if seen := {p: r.model_copy(update={"verified_at": now}) for p, r in net.settings.registrations.items()
                        if cnames.get(p) == "ok" and not r.verified_at}:
                net.settings = net.settings.model_copy(
                    update={"registrations": {**net.settings.registrations, **seen}})
            deployments.settle(o, rows, now)
            o.facts = {n: Kept(**k) for n, k in kept.items()}
            # A machine whose read failed keeps the serial read before.
            o.serials = {**o.serials, **(serials or {})}
            names = {m.name for m in net.machines()}
            o.published = {n: p for n, p in o.published.items() if n in names}
            o.reported = {n: r for n, r in o.reported.items() if n in names}
            live, valid = net.live.roster, net.settings.valid_days * DAY
            more, events = judge(net, o, facts, now)
            ceiling = net.settings.update_minutes * 60
            # A kind through the manager moved to its channel's newest, and Update now's one-offs back to Nightly
            # once their machines run them (app.through), so auto-apply sends either.
            channels, known = (self.releases.channels, self.releases.known) if self.releases else ({}, {})
            for line in [*through.step(net, o, channels, now, known),
                         *through.settle(net, o, now)]:
                activity.add(o, line)
            live = net.live.roster
            # A rollout's next wave first, so what auto-apply renders holds back only the waves after it.
            sent = await self.roll(mz, net, o, rollout.advance(
                o.rollout, rows, {n: p.serial for n, p in o.published.items()}, now, ceiling),
                now) if o.rollout else []
            # As Apply renders the preview, from live, with the release a rollout holds back.
            docs, o.waiting, _ = apply.documents(net.live, facts, o, ceiling, net.settings.registrations)
            docs = apply.changed(o, live, docs) if net.settings.auto_apply else {}
            sent += await self.send(mz, live, o, docs, valid, now, "auto-apply",
                                    reason=deployments.reason(o, live, docs, events, since))
            said += [f"{s.name}: publishing its document failed: {s.error}" for s in sent if s.error]
            o.verdicts = said + more + await self.renew(mz, live, o, valid, now)
            due = alerting(net, o, facts, now)
            kept = points(net, facts, net.observed.facts, problems, rows)
            net.observed = o
            # What a server or relay taken over held as acme_dns, once its facts name its parent.
            gather(net)
            await self.vault.save()
            try:
                await self.vault.history.append(now, kept)
            except Exception:
                log.exception("observe: the round's history was not kept")
        if due:
            await self.alert(*due, now)
        return any(s.serial for s in sent)

    async def alert(self, token: str, chat: str, text: str, changes: list[tuple], now: int) -> None:
        """Sends the round's message, then marks its changes alerted. One
        that fails marks nothing, so the next round tries again."""
        try:
            await self.notify(token, chat, text)
        except telegram.Failed as e:
            log.warning("alerts: not sent: %s", e)
            self.alert_failed = Outcome(at=now, ok=False, said=str(e))
            return
        self.alert_sent, self.alert_failed = Outcome(at=now, ok=True, said=f"{len(changes)} change(s)"), None
        async with self.vault.changes:
            net = self.vault.network
            alerts.mark(net.observed.alerts, changes, {m.name for m in net.live.roster.machines}, now)
            await self.vault.save()

    async def nudge(self) -> Outcome | None:
        """The sync hint changed, after documents went out, so machines that
        read it fetch now. A failure is kept for the card, never raised: the
        documents are in the bucket, and machines get them at their safety
        listing."""
        net = self.vault.network
        if net is None or (h := net.settings.hint) is None:
            return None
        try:
            ok, said = True, await asyncio.to_thread(hint.update, h)
        except Refused as e:
            ok, said = False, str(e)
            log.warning("sync hint: %s", said)
        self.hinted = Outcome(at=int(self.clock()), ok=ok, said=said)
        return self.hinted

    async def send(self, mz: Morzer, roster: Network, o: Observed, docs: dict[str, dict], valid: int,
                   now: int, cause: Literal["publish", "auto-apply", "rollout"], revision: int | None = None,
                   reason: str | None = None, moved: dict[str, tuple[str, str]] | None = None) -> list[Sent]:
        """Publishes each document, valid for valid seconds, keeps each that
        went out as its machine's last, and logs the deployment, with an
        auto-apply's or a rollout's reason; moved, the devices a Publish moves
        (apply.moves). Under the lock."""
        sent, log_ = [], []
        for m in roster.machines:
            if (doc := docs.get(m.name)) is None:
                continue
            last = apply.last(o, m)
            lines = deployments.changes(last and last.document, doc, moved)
            serial, why = await asyncio.to_thread(mz.publish, m, doc, valid)
            if serial:
                o.published[m.name] = Published(id=m.id, serial=serial, at=now, expires_at=now + valid,
                                                digest=digest(doc), document=doc)
                o.reported.pop(m.name, None)
            sent.append(Sent(name=m.name, serial=serial or None, error=why or None))
            log_.append(deployments.shipped(m, serial, why, lines))
        o.split = sorted(n for n, p in o.published.items() if "hello_split" in p.document.get("parameters", {}))
        deployments.record(o, cause, now, log_, revision, reason)
        return sent

    async def roll(self, mz: Morzer, net: Aggregate, o: Observed, r: Rollout | None, now: int,
                   by: str = "") -> list[Sent]:
        """o's rollout moved on to r: its new wave sent their documents, its
        pause or end kept in the activity log. by: what moved it on, said
        with the wave. Under the lock."""
        was, o.rollout = o.rollout, r
        if r is None:
            activity.add(o, rollout.line(now, was, "done", f"all {len(was.waves)} waves sent", sorted(was.to)))
            return []
        if r.paused and not was.paused:
            activity.add(o, rollout.line(now, r, "paused", r.paused, r.waves[r.wave], "warning"))
        if r.wave == was.wave:
            return []
        return await self.release(mz, net, o, r.waves[r.wave], now, r.revision,
                                  f"wave {r.wave + 1} of {len(r.waves)}{by}")

    async def release(self, mz: Morzer, net: Aggregate, o: Observed, names: list[str], now: int,
                      revision: int, reason: str) -> list[Sent]:
        """Sends each of names its last document with the release live and
        o's rollout give it now (apply.release_now), where that changed: a
        wave starting, or the machines a stopped rollout hadn't reached. The
        rest of each stays as it went out, as auto-apply may be off. Under
        the lock."""
        live, docs = net.live.roster, {}
        for n in names:
            m = live.find(n)
            if m is None or (last := apply.last(o, m)) is None or not apply.takes_release(o.rows.get(n)):
                continue
            if (want := apply.release_now(live, o, m)) != last.document.get("release"):
                docs[n] = {k: v for k, v in last.document.items() if k != "release"} | ({"release": want} if want else {})
        return await self.send(mz, live, o, docs, net.settings.valid_days * DAY, now, "rollout", revision,
                               reason=reason)

    async def go_on(self, wave: int) -> None:
        """Go on now: the rollout's next wave sent at once, whatever the one
        it stands at (wave, as the operator saw it) reads; after the last, it
        ends. Refused when none runs or it moved on since."""
        async with self.vault.changes:
            net = self.vault.network
            if (r := net.observed.rollout) is None or r.wave != wave:
                raise exc.conflict("The rollout moved on or ended since: look again", code="manager.stale")
            o, now = net.observed.model_copy(deep=True), int(self.clock())
            sent = await self.roll(self.morzer(net.signer, net.machines()), net, o, rollout.next_wave(r, now), now,
                                   ", by Go on now")
            net.observed = o
            await self.vault.save()
        if any(s.serial for s in sent):
            await self.nudge()

    async def stop(self) -> None:
        """Stop: the rollout ends, and the machines it hadn't reached keep the
        release they had (rollout.kept), written as their own in live and,
        where unedited, the draft (draft.keep), so the roster says what their
        documents do; one its update timer decided gets hold, sent at once."""
        async with self.vault.changes:
            net = self.vault.network
            if (r := net.observed.rollout) is None:
                raise exc.conflict("No rollout runs", code="manager.no_rollout")
            kept = rollout.kept(r)
            draft.keep(net, kept)
            o, now = net.observed.model_copy(deep=True), int(self.clock())
            o.rollout = None
            names = [n for w in r.waves for n in w if n in kept]
            sent = await self.release(self.morzer(net.signer, net.machines()), net, o, names, now, r.revision,
                                      "stopped")
            keep = "keeps its" if len(names) == 1 else "keep their"
            activity.add(o, rollout.line(now, r, "stopped", f"{', '.join(names)} {keep} release" if names
                                         else "every wave was sent", names))
            net.observed = o
            await self.vault.save()
        if any(s.serial for s in sent):
            await self.nudge()

    async def renew(self, mz: Morzer, live: Network, o: Observed, valid: int, now: int) -> list[str]:
        """Signs again the last document published for each live machine, as
        it was, once it is renew_after old, valid for valid seconds from now.
        Under the lock, as a publish is."""
        said, log_ = [], []
        for m in live.machines:
            last = apply.last(o, m)
            if not (m.joined and last and now - last.at >= renew_after(valid)):
                continue
            serial, why = await asyncio.to_thread(mz.publish, m, last.document, valid)
            if serial:
                o.published[m.name] = last.model_copy(update={"serial": serial, "at": now, "expires_at": now + valid})
            else:
                said.append(f"{m.name}: renewing its document failed, which expires {when(last.expires_at)}: {why}")
            log_.append(deployments.shipped(m, serial, why))
        deployments.record(o, "renewal", now, log_)
        return said

    async def rename(self, old: str, new: str, links: bool | str | None) -> None:
        """A machine renamed (app.draft.rename) between rounds: one reading
        meanwhile would keep its facts by the old name, and render live
        without them."""
        async with self.round, self.vault.changes:
            now = int(self.clock())
            if draft.rename(self.vault.network, old, new, links, now):
                activity.add(self.vault.network.observed, activity.renamed(now, old, new))
                await self.vault.save()
        self.awaited = {new if n == old else n: s for n, s in self.awaited.items()}

    async def publish(self, revision: int, preview: str) -> list[Sent]:
        """Publish: sends the documents Apply previewed at revision, whose
        digest is preview, and makes the draft live; refused when the
        draft or the facts moved since. Holds the lock throughout, so two
        publishes never interleave. Then a snapshot."""
        async with self.vault.changes:
            net = self.vault.network
            if net.signer is None:
                raise exc.conflict("No bucket and authority yet: set them up first", code="manager.no_authority")
            if net.settings.recovery is None:
                raise exc.conflict("No recovery kit yet: make one before the first publish", code="manager.recovery_kit")
            p, docs = apply.preview(net)
            if (revision, preview) != (net.revision, p.digest):
                raise exc.conflict("The draft or the facts changed since this preview: look at Apply again",
                                   code="manager.stale")
            if p.blocked:
                raise exc.conflict("; ".join(p.blocked), code="manager.waiting")
            o, now = net.observed.model_copy(deep=True), int(self.clock())
            plan = apply.planned(net, now)
            # A Publish that starts a rollout sends its first wave: logged as that, as the waves after it are.
            sent = await self.send(self.morzer(net.signer, net.machines()), net.draft.roster, o, docs,
                                   net.settings.valid_days * DAY, now, "publish", net.revision,
                                   f"wave {plan.wave + 1} of {len(plan.waves)}" if plan else None,
                                   moved=apply.moves(net))
            if plan:
                o.rollout = plan
                activity.add(o, rollout.line(now, plan, "started", f"in {len(plan.waves)} waves, {rollout.plan(plan)}",
                                             sorted(plan.to)))
            elif o.rollout:
                # A machine this Publish removes or released waits in no wave.
                o.rollout = rollout.within(o.rollout, {m.name for m in net.draft.roster.machines if m.joined})
            net.live, net.observed = net.draft.model_copy(deep=True), o
            await self.vault.save()
        self.awaited = {s.name: s.serial for s in sent if s.serial}
        self.hurry_until = self.clock() + HURRY
        if self.awaited:
            await self.nudge()
        if self.backups:
            await self.backups.snapshot("publish")
        return sent
