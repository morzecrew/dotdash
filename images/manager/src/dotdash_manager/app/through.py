"""Through the manager: a kind whose line in Settings, Updates is set so
(Network.through) gets each new release its channel offers named as the
kind's release by the manager itself, in place of each machine's update
timer deciding (Nightly) or a release staying named (Stay).

Each observe round, for each such kind of the live roster with machines and
a newest release newer than the one it names:

- with auto-apply on, a release that installs unattended on each of its
  machines (needs) goes out at the kind's hour (core.join.SCHEDULES): once
  that hour has come since the release was pushed, it is named in live, and
  in the draft where the draft's was live's, as Publish would; more than one
  machine moving starts a rollout in waves (apply.planned), one at a time, so
  a night's kinds go out in their order;
- else (auto-apply off, or a release that needs you: one an update ticket
  installs) it is named in the draft, at once, and waits for Publish; a
  newer one replaces it there.

A line switched to it names the release its machines run (running), so the
Publish that switches it leaves their update timers nothing to install.

A kind's release only moves forward: an older one named by hand gives way to
the channel's newest, a machine's own release is never touched, and Hold
every update holds this too.

Not now on Apply sets a release the manager drafted aside (set_aside): the
draft names live's again, and the release is neither drafted nor sent until
Draft it (draft_it) or a newer one. It is kept as a dismissal of the
kind's, "release:<kind>", its version as its fingerprint (Aggregate.dismissed).

Update now's newest on a Nightly line is a one-off (Network.once): once every
machine of the kind runs it, the kind's release goes back to None, each
machine's update timer, as above: in live with auto-apply on, so the next
release installs at the kind's hour; else in the draft, for Publish (settle).
Pure, but for the copies and set-asides it replaces.
"""

import re

from ..core.join import SCHEDULES
from ..core.roster import COVER_APPS, Network, line
from . import apply, releases, rollout
from .aggregate import Activity, Aggregate, Copy, Dismissal, Observed
from .releases import Channel, ReleaseInfo

DAY = 86400
# Each kind's hour, in seconds past midnight UTC: its update timer's.
HOURS = {k: int(h) * 3600 + int(m) * 60 for k, s in {**SCHEDULES, "app": SCHEDULES[COVER_APPS[0]]}.items()
         if k not in COVER_APPS for h, m in [re.findall(r"\d\d", s.split()[1])[:2]]}
NAMES = {"server": "servers", "relay": "relays", "canary": "canaries", "utility": "acme-dns", "app": "cover apps"}


NONE = (-1, -1, -1)


def _v(text: str | None) -> tuple[int, int, int]:
    """A release's version, to compare; NONE for hold, none or a prerelease."""
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", text or "")
    return (int(m[1]), int(m[2]), int(m[3])) if m else NONE


def newest(kind: str, channels: dict[str, Channel],
           products: tuple[str, ...] | list[str] = COVER_APPS) -> ReleaseInfo | None:
    """The newest release a kind's channel offers: the cover apps' of the
    products given, as dotdash-utils releases them all under one version,
    which needs you where any of them does (uptime-kuma's, while
    vaultwarden's installs unattended), so none is sent to a gate that
    refuses it."""
    got = [c.newest for k in (products if kind == "app" else (kind,)) if (c := channels.get(k)) and c.newest
           and _v(c.newest.version) > NONE]
    return max(got, key=lambda r: (_v(r.version), not r.unattended), default=None)


def running(net: Aggregate, kind: str, channels: dict[str, Channel]) -> str | None:
    """The release a kind's line names as it goes through the manager, so
    that after Publish each machine's update timer has nothing to install:
    the lowest its machines following the line run, as their rows say, which
    moves none (morzer refuses a named release older than its own); with none
    known, the channel's newest where it installs unattended."""
    r = net.draft.roster
    known = [v for m in getattr(r, kind) if getattr(m, "release", None) is None
             and _v(v := (net.observed.rows.get(m.name) or {}).get("version")) > NONE]
    if known:
        return min(known, key=_v)
    info = newest(kind, channels, [a.product for a in r.app])
    return info.version if info and info.unattended else None


def runs(net: Aggregate) -> set[tuple[str, str]]:
    """The release each machine runs, by its line, as its row says."""
    rows = net.observed.rows
    return {(line(m), v) for m in net.machines() if (v := (rows.get(m.name) or {}).get("version"))}


def needs(roster: Network, rows: dict, kind: str, info: ReleaseInfo,
          known: dict[tuple[str, str], ReleaseInfo]) -> bool:
    """Whether info, the kind's newest, needs you: it isn't unattended, or it
    needs one of the kind's machines that follows the line (no release of its
    own) and runs a release, judged by its own line's info (a cover app's,
    its product's) and the release it runs, as known (releases.needs)."""
    return not info.unattended or any(
        releases.needs(known.get((line(m), info.version), info), known.get((line(m), v)))
        for m in getattr(roster, kind)
        if getattr(m, "release", None) is None and (v := (rows.get(m.name) or {}).get("version")))


def hour(kind: str, now: int) -> int:
    """The kind's hour last come, at or before now."""
    return (now - HOURS[kind]) // DAY * DAY + HOURS[kind]


def _named(c: Copy, kind: str, version: str | None) -> Copy:
    """c with kind's release named version, and no longer a one-off."""
    roster = Network.model_validate({**c.roster.model_dump(), f"{kind}_release": version,
                                     "once": [k for k in c.roster.once if k != kind]})
    return Copy(roster=roster, keys=c.keys, ids=c.ids, passwords=c.passwords, rotation=c.rotation)


def drafted(net: Aggregate) -> dict[str, str]:
    """By kind through the manager, in live and the draft, the release the
    draft names ahead of live's: what Not now sets aside."""
    d, live = net.draft.roster, net.live.roster
    return {k: v for k in live.through if k in d.through
            and _v(v := getattr(d, f"{k}_release")) > _v(getattr(live, f"{k}_release"))}


def aside(net: Aggregate) -> dict[str, str]:
    """By kind, the release set aside with Not now."""
    return {k.removeprefix("release:"): d.fingerprint for k, d in net.dismissed.items() if k.startswith("release:")}


def _clear(net: Aggregate, kind: str) -> None:
    """The kind's set-aside dropped."""
    net.dismissed = {k: d for k, d in net.dismissed.items() if k != f"release:{kind}"}


def set_aside(net: Aggregate, kind: str, now: int, release: str) -> bool:
    """Not now: the release the manager drafted for kind back to live's in
    the draft, every other edit kept, and set aside, as above; release, the
    manager's. False when the draft names none."""
    if (v := drafted(net).get(kind)) is None:
        return False
    net.draft, net.revision = _named(net.draft, kind, getattr(net.live.roster, f"{kind}_release")), net.revision + 1
    net.dismissed = {**net.dismissed, f"release:{kind}": Dismissal(until="change", at=now, fingerprint=v,
                                                                   release=release)}
    return True


def draft_it(net: Aggregate, kind: str) -> bool:
    """Draft it: the release set aside for kind no longer, and named in the
    draft, unless it names one as new. False when none is set aside, or the
    draft's line no longer goes through the manager."""
    if kind not in net.draft.roster.through or (v := aside(net).get(kind)) is None:
        return False
    _clear(net, kind)
    if _v(getattr(net.draft.roster, f"{kind}_release")) < _v(v):
        net.draft, net.revision = _named(net.draft, kind, v), net.revision + 1
    return True


def step(net: Aggregate, o: Observed, channels: dict[str, Channel], now: int,
         known: dict[tuple[str, str], ReleaseInfo] | None = None) -> list[Activity]:
    """Each kind through the manager moved to its channel's newest, as above,
    into net's copies and o's rollout; known, the releases read by line and
    version (Releases.known). Returns the activity it makes."""
    live, out = net.live.roster, []
    # A line no longer through the manager keeps no set-aside, so one coming back drafts its newest.
    for kind in aside(net).keys() - set(live.through):
        _clear(net, kind)
    if live.hold_updates:
        return out
    for kind in live.through:
        if not getattr(live, kind) or (info := newest(kind, channels, [a.product for a in live.app])) is None:
            continue
        v, key = info.version, f"{kind}_release"
        # Set aside: neither drafted nor sent, until live names it or a newer one is out.
        if put := aside(net).get(kind):
            if _v(getattr(live, key)) >= _v(put) or _v(v) > _v(put):
                _clear(net, kind)
            elif v == put:
                continue
        need = needs(live, o.rows, kind, info, known or {})
        sends = net.settings.auto_apply and not need
        named = getattr(live if sends else net.draft.roster, key)
        if _v(named) >= _v(v):
            continue
        if sends:
            if o.rollout or (info.released_at or 0) > hour(kind, now):
                continue
            was, drafted = net.live, getattr(net.draft.roster, key)
            net.live = _named(was, kind, v)
            # The draft's too, unless it was edited since: but one the manager drafted before, older, gives way.
            if drafted == getattr(was.roster, key) or NONE < _v(drafted) < _v(v):
                net.draft = _named(net.draft, kind, v)
            net.revision += 1
            if plan := apply.planned(net, now, o, was.roster, net.live.roster):
                o.rollout = plan
                out.append(rollout.line(now, plan, "started", f"by the manager at the {NAMES[kind]}' hour, in "
                                        f"{len(plan.waves)} waves, {rollout.plan(plan)}", sorted(plan.to)))
            else:
                out.append(Activity(at=now, kind="rollout", what="sent", outcome="ok",
                                    machines=[m.name for m in getattr(live, kind)],
                                    said=f"Release {v} for {NAMES[kind]}: sent by the manager at their hour"))
        else:
            net.draft, net.revision = _named(net.draft, kind, v), net.revision + 1
            out.append(Activity(at=now, kind="rollout", what="drafted", outcome="warning" if need else "ok",
                                machines=[m.name for m in getattr(live, kind)],
                                said=f"Release {v} for {NAMES[kind]}: drafted by the manager, " +
                                ("for Publish; it needs you: then each machine's Update to on its page" if need
                                 else "for Publish")))
    return out


def settle(net: Aggregate, o: Observed, now: int) -> list[Activity]:
    """Each one-off of live's (Network.once) back to Nightly once every
    machine of its kind following it (no release of its own) whose morzer
    takes a release from its document runs it, as above: in live, and in the
    draft where the draft's was live's, with auto-apply on, so this round's
    documents say it; else in the draft alone. Not while every update is
    held or a rollout runs. Returns the activity it makes."""
    live, out = net.live.roster, []
    if live.hold_updates or o.rollout:
        return out
    for kind in live.once:
        key = f"{kind}_release"
        if kind in live.through or _v(v := getattr(live, key)) == NONE:
            continue
        mine = [m for m in getattr(live, kind)
                if getattr(m, "release", None) is None and apply.takes_release(o.rows.get(m.name))]
        if any(o.rows[m.name].get("version") != v for m in mine):
            continue
        sends, drafted = net.settings.auto_apply, getattr(net.draft.roster, key) == v
        if sends:
            net.live = _named(net.live, kind, None)
        elif not drafted or kind not in net.draft.roster.once:
            continue
        if drafted:
            net.draft = _named(net.draft, kind, None)
        net.revision += 1
        out.append(Activity(at=now, kind="rollout", what="sent" if sends else "drafted", outcome="ok",
                            machines=[m.name for m in mine],
                            said=f"Release {v} for {NAMES[kind]}: each runs it, so back to Nightly"
                            + ("" if sends else " at the next Publish")))
    return out
