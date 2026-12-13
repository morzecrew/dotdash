"""Checks: the fleet's security and recovery posture in one place, as fixed
rules over what the manager holds already (the roster, the last observe
round's rows and facts, the snapshots and their last Verify), each with its
evidence, the machines it names, a fix, and when it was seen. Read-only: it
asks nothing of any machine, and never shows a credential, only whether one
is set.

A state is pass, warning, fail, unknown (nothing to judge by, such as a row
not read yet) or na (nothing to check). What only the operator's
configuration claims, such as a machine's own credential being scoped to its
own prefix, is said as a claim, never as verified. Pure: it reads nothing and
writes nothing.
"""

import hashlib
import json
import re
from collections import Counter, defaultdict
from collections.abc import Sequence
from typing import Literal

from pydantic import BaseModel

from ..core import cdns
from ..core.health import CERT_DAYS
from ..core.roster import App, Machine, Target
from . import acme
from .aggregate import Aggregate, Dismissal, Outcome
from .apply import takes_relay_cdns, takes_relay_fronts
from .cleanip import IpCheck
from .ipapi import IpapiCheck
from .views import epoch, exits_by, site

State = Literal["pass", "warning", "fail", "unknown", "na"]
Area = Literal["documents", "recovery", "machines", "manager"]
DAY = 86400
# A snapshot or a machine's backup older than this is said.
BACKUP_AGE = 2 * DAY
# A Verify older than this is said: the observe loop runs one daily.
VERIFY_AGE = 8 * DAY
# A document expiring within this is said: the observe loop renews them long before.
EXPIRY = 7 * DAY
# The first morzer that takes a release from the manager and reads the sync hint.
MORZER = (0, 21)
WORST: tuple[State, ...] = ("fail", "warning", "unknown", "pass", "na")
# How long "for 7 days" sets a check aside.
WEEK = 7 * DAY
Until = Literal["change", "release", "week"]


class Dismissed(BaseModel):
    """How a check is set aside, while it is (holds)."""
    until: Until
    at: int


class Check(BaseModel):
    key: str
    area: Area
    state: State
    # What it checks, and what it found.
    title: str
    said: str
    # The machines it names, by roster name.
    machines: list[str] = []
    fix: str | None = None
    # When what it judged was seen: a round, a snapshot, a Verify.
    at: int | None = None
    # Set aside by the operator, while that holds (mark).
    dismissed: Dismissed | None = None


def _version(text: str | None) -> tuple[int, int] | None:
    m = re.match(r"(\d+)\.(\d+)\.", text or "")
    return (int(m[1]), int(m[2])) if m else None


def _named(names: list[str]) -> str:
    return ", ".join(names[:8]) + (f" and {len(names) - 8} more" if len(names) > 8 else "")


def _sentence(text: str) -> str:
    return text[:1].upper() + text[1:]


def _copy(key: str, title: str, last: Outcome | None, where: str, unlisted: str | None, now: int) -> Check:
    """How the last snapshot went to an off-machine copy, or the newest it
    lists (Backups.recall); unlisted: why it couldn't be listed."""
    if last is None:
        return Check(key=key, area="recovery", state="unknown" if unlisted else "warning", title=title,
                     said=f"{_sentence(where)} can't be listed: {unlisted}" if unlisted else f"No snapshot in {where}",
                     fix="Settings, Backups: Take a snapshot")
    old = last.ok and now - last.at > BACKUP_AGE
    return Check(key=key, area="recovery", state="warning" if old else "pass" if last.ok else "fail", title=title,
                 said=last.said, at=last.at,
                 fix="Keep the manager running unlocked: it takes one daily" if old else None if last.ok
                 else "Give the manager's credential write access under backups/manager/")


def _verified(key: str, where: str, v: Outcome | None, now: int) -> Check:
    title = f"The newest snapshot in {where} restores"
    if v is None:
        return Check(key=key, area="recovery", state="warning", title=title, said="Never verified",
                     fix="Settings, Backups: Verify")
    if not v.ok:
        return Check(key=key, area="recovery", state="fail", title=title, said=v.said, at=v.at,
                     fix="Settings, Backups: Take a snapshot, then Verify")
    old = now - v.at > VERIFY_AGE
    return Check(key=key, area="recovery", state="warning" if old else "pass", title=title, said=v.said, at=v.at,
                 fix="Settings, Backups: Verify" if old else None)


def documents(net: Aggregate, now: int) -> list[Check]:
    o, joined = net.observed, [m for m in net.machines() if m.joined]
    out = [Check(key="authority", area="documents", state="pass" if net.signer else "fail",
                 title="Documents are signed and sent",
                 said=f"Signed by the authority's key, sent to {net.signer.target}" if net.signer
                 else "No bucket and authority yet: no document goes out",
                 fix=None if net.signer else "Settings, Network: set up the bucket and the authority")]
    if not joined:
        return out
    unread = [m.name for m in joined if m.name not in o.rows]
    out.append(Check(key="rows", area="documents", state="warning" if unread else "pass",
                     title="Every machine's row verifies",
                     said=f"No row signed by its key read for {_named(unread)}" if unread
                     else f"All {len(joined)} machines' rows are signed by their keys", machines=unread,
                     fix="Look at the machine: a row signed by another key, or none, is a rebuilt or silent machine"
                     if unread else None, at=o.at or None))
    stale = [m.name for m in joined if (o.rows.get(m.name) or {}).get("stale")]
    out.append(Check(key="stale", area="documents", state="warning" if stale else "pass", title="Rows are fresh",
                     said=f"Quiet for 3 hours or more: {_named(stale)}" if stale else "Every row read is fresh",
                     machines=stale, fix="Is it up? `sudo morzer fleet publish` there says why not" if stale else None,
                     at=o.at or None))
    refused = []
    for m in joined:
        sync = (o.rows.get(m.name) or {}).get("sync") or {}
        r, a = sync.get("refused"), sync.get("applied")
        if r and r["serial"] > ((a or {}).get("serial") or 0):
            refused.append(m.name)
    out.append(Check(key="refused", area="documents", state="fail" if refused else "pass",
                     title="Machines apply their documents",
                     said=f"Refused its newest document: {_named(refused)}" if refused
                     else "No machine refuses its newest document", machines=refused,
                     fix="Its page says the step and why; `sudo morzer sync status` there says more" if refused else None,
                     at=o.at or None))
    # Only while paused: a running one says itself on Apply and the Overview, and in Activity.
    if (r := o.rollout) and r.paused:
        out.append(Check(key="rollout", area="documents", state="fail", title="An update in waves goes on",
                         said=f"Paused at wave {r.wave + 1} of {len(r.waves)}: {r.paused}", machines=r.waves[r.wave],
                         fix="Apply: Go on now sends the next wave; Stop keeps the rest on the release they had",
                         at=o.at or None))
    sent = {m.name: o.published[m.name] for m in joined if m.name in o.published and o.published[m.name].id == m.id}
    if sent:
        soon = sorted(n for n, p in sent.items() if p.expires_at - now < EXPIRY)
        first = min(p.expires_at for p in sent.values())
        out.append(Check(key="expiry", area="documents",
                         state="fail" if first <= now + DAY else "warning" if soon else "pass",
                         title="Documents are renewed before they expire",
                         said=f"Expiring within {EXPIRY // DAY} days: {_named(soon)}" if soon
                         else f"The first expires in {(first - now) // DAY} days", machines=soon,
                         fix="Keep the manager running unlocked: it renews them; a machine past its document's expiry "
                         "keeps what it applied and takes nothing new" if soon else None))
    return out


def recovery(net: Aggregate, local: Outcome | None, bucket: Outcome | None, mirror: Outcome | None,
             newest: int | None, now: int, unlisted: dict[str, str]) -> list[Check]:
    s, o = net.settings, net.observed
    out = [Check(key="recovery-kit", area="recovery", state="pass" if s.recovery else "fail",
                 title="Snapshots carry a recovery kit",
                 said="Each snapshot carries a kit to your offline recovery identity" if s.recovery
                 else "No recovery recipient: a lost passphrase loses the network, and Publish waits for one",
                 fix=None if s.recovery else "Settings, Backups: make a recovery kit")]
    if local is not None and not local.ok:
        out.append(Check(key="snapshot", area="recovery", state="fail", title="Snapshots are taken", said=local.said,
                         at=local.at, fix="Free the data directory, then take a snapshot"))
    elif newest is None:
        out.append(Check(key="snapshot", area="recovery", state="warning", title="Snapshots are taken",
                         said="No snapshot yet", fix="Settings, Backups: Take a snapshot"))
    else:
        old = now - newest > BACKUP_AGE
        out.append(Check(key="snapshot", area="recovery", state="warning" if old else "pass",
                         title="Snapshots are taken", said=f"The newest is {(now - newest) // 3600} hours old",
                         at=newest, fix="Keep the manager running unlocked: it takes one daily" if old else None))
    out.append(_copy("bucket", "Snapshots reach the bucket", bucket, "the bucket", unlisted.get("bucket"), now))
    if s.mirror:
        out.append(_copy("mirror", "Snapshots reach the mirror", mirror, "the mirror", unlisted.get("mirror"), now))
    else:
        out.append(Check(key="mirror", area="recovery", state="warning", title="A second copy at another provider",
                         said="No mirror: the bucket alone holds every snapshot and every machine's backups",
                         fix="Settings, Backups: add a mirror at another provider or in another jurisdiction"))
    if net.authority and net.authority.target:
        out.append(_verified("verified-bucket", "the bucket", net.verified.get("bucket"), now))
    if s.mirror:
        out.append(_verified("verified-mirror", "the mirror", net.verified.get("mirror"), now))
    # A canary or a client machine holds nothing a restore needs: its ticket makes it again.
    joined = [m for m in net.machines() if m.joined and m.kind in ("server", "relay")]
    if joined:
        by: dict[State, list[str]] = defaultdict(list)
        for m in joined:
            b = (o.rows.get(m.name) or {}).get("backup")
            last = epoch(b.get("last_at")) if b else None
            if m.name not in o.rows:
                by["unknown"].append(m.name)
            elif not b or b.get("problem") or not b.get("targets"):
                by["fail"].append(m.name)
            elif last is None or now - last > BACKUP_AGE:
                by["warning"].append(m.name)
            else:
                by["pass"].append(m.name)
        said = [f"no backup target, or its last backup failed: {_named(by['fail'])}" if by["fail"] else "",
                f"no backup in {BACKUP_AGE // DAY} days: {_named(by['warning'])}" if by["warning"] else "",
                f"no row to tell by: {_named(by['unknown'])}" if by["unknown"] else ""]
        named = by["fail"] + by["warning"] + by["unknown"]
        out.append(Check(key="machine-backups", area="recovery", state=next(w for w in WORST if by[w]),
                         title="Machines back up", machines=named, at=o.at or None,
                         said=_sentence("; ".join(p for p in said if p))
                         or f"All {len(joined)} machines backed up within {BACKUP_AGE // DAY} days",
                         fix="Its page shows the backup's problem; `sudo morzer backup status` there says more"
                         if by["fail"] or by["warning"] else None))
    # A machine that keeps every attestation, here (retention.attestations unset) or on its backup targets
    # (retention.attestations_remote unset), piles them up for good: judged only where its row says, which a
    # morzer before 0.24 never does.
    told = {m.name: (b["attestations_kept"], b["attestations_kept_remote"]) for m in net.machines() if m.joined
            and isinstance(b := (o.rows.get(m.name) or {}).get("backup"), dict) and "attestations_kept" in b}
    if told:
        every = sorted(n for n, kept in told.items() if None in kept)
        out.append(Check(key="attestations", area="recovery", state="warning" if every else "pass",
                         title="Machines keep a bounded number of attestations", machines=every, at=o.at or None,
                         said=f"Keep every one, here or on a backup target, which piles up for good: {_named(every)}"
                         if every else f"All {len(told)} machines that say keep a bounded number",
                         fix="On each: `sudo morzer config set retention.attestations=500 "
                         "retention.attestations_remote=500`" if every else None))
    return out


def credential(net: Aggregate, m: Machine) -> str | None:
    """m's own credential document, a cover app's its host's."""
    if isinstance(m, App):
        host = net.draft.roster.find(m.host) or net.live.roster.find(m.host)
        return host and host.credentials
    return m.credentials


def machines(net: Aggregate) -> list[Check]:
    o, out = net.observed, []
    joined = [m for m in net.machines() if m.joined]
    if not joined:
        return out
    # A cover app's credential is its host's (roster.App).
    shared = sorted(m.name for m in joined if credential(net, m) is None)
    if net.authority and net.authority.credentials:
        out.append(Check(
            key="credentials", area="machines", state="warning" if shared else "pass",
            title="Each machine has its own bucket credential",
            said=f"Using the manager's credential, which reaches the documents and every machine's backups: "
                 f"{_named(shared)}" if shared else "Each has its own (that it reaches only its own prefix is your "
                 "configuration's claim, not checked here)",
            machines=shared,
            fix="Give each a credential limited to backups/<name>/ in its settings, then take it over again"
            if shared else None))
    certs = {}
    for m in joined:
        kept = o.facts.get(m.name)
        # acme-dns's API's, as the manager found it (app.acme).
        days = (p := o.probes.get(m.name)) and p.cert_days if m.kind == "utility" else (
            kept.facts if kept else {}).get("cert_days")
        if type(days) is int and days < CERT_DAYS:
            certs[m.name] = days
    out.append(Check(key="certificates", area="machines",
                     state="fail" if any(d < 7 for d in certs.values()) else "warning" if certs else "pass",
                     title="Certificates renew",
                     said=", ".join(f"{n}: {d} days left" for n, d in sorted(certs.items()))
                     or f"None expires within {CERT_DAYS} days", machines=sorted(certs),
                     fix="Renewal failed: `sudo morzer logs` there says why" if certs else None, at=o.at or None))
    for u in (m for m in joined if m.kind == "utility"):
        p = o.probes.get(u.name)
        bad = p and [f"its {what} {said}" for what, said in (("API", p.api), ("zone", p.dns))
                     if said not in ("ok", "skipped")]
        out.append(Check(
            key="acme-dns", area="machines", state="unknown" if p is None else "fail" if bad else "pass",
            title="acme-dns answers", machines=[u.name] if bad or p is None else [],
            said="Not looked at yet: it needs its facts, from dotdash-utils 0.4.0 on" if p is None
            else f"{u.name}: {'; '.join(bad)}" if bad
            else f"{u.name}: its API and zone answer" + (" (the zone not checked behind the manager's proxy)"
                                                         if p.dns == "skipped" else ""),
            fix="Certificates under acme-dns don't renew meanwhile: `sudo morzer doctor` there, and check that "
                "ports 53 and 443 reach it" if bad else None, at=p and p.at))
    if net.live.roster.utility:
        out.append(_parents(net))
    problems = sorted({*o.problems, *(m.name for m in joined if (o.rows.get(m.name) or {}).get("facts_problem"))}
                      & {m.name for m in joined})
    out.append(Check(key="facts", area="machines", state="warning" if problems else "pass", title="Facts are read",
                     said=f"Facts not read, or refused: {_named(problems)}" if problems else "Every machine's facts read",
                     machines=problems, fix="Its page says why" if problems else None, at=o.at or None))
    drift = sorted(m.name for m in joined if ((o.rows.get(m.name) or {}).get("drift") or 0) > 0)
    out.append(Check(key="drift", area="machines", state="warning" if drift else "pass",
                     title="Files are as their release renders them",
                     said=f"Files changed by hand: {_named(drift)}" if drift else "No machine's files drifted",
                     machines=drift, fix="`sudo morzer drift` there shows them; `morzer apply` puts them back"
                     if drift else None, at=o.at or None))
    kinds: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    for m in joined:
        if v := (o.rows.get(m.name) or {}).get("version"):
            kinds[m.kind][v].append(m.name)
    mixed = {k: v for k, v in kinds.items() if len(v) > 1}
    out.append(Check(key="releases", area="machines", state="warning" if mixed else "pass",
                     title="Machines of a kind run one release",
                     said="; ".join(f"{k}s run " + ", ".join(f"{v} ({_named(ns)})" for v, ns in sorted(vs.items()))
                                    for k, vs in sorted(mixed.items())) or "Each kind runs one release",
                     machines=sorted({n for vs in mixed.values() for ns in vs.values() for n in ns}),
                     fix="An update the timer held back waits on its page: Update to …" if mixed else None,
                     at=o.at or None))
    old, unsaid = [], []
    for m in joined:
        if (row := o.rows.get(m.name)) is None:
            continue
        v = _version(row.get("morzer"))
        (unsaid if v is None else old if v < MORZER else []).append(m.name)
    out.append(Check(key="morzer", area="machines", state="warning" if old else "unknown" if unsaid else "pass",
                     title="Machines run morzer 0.21 or later",
                     said=f"Older: {_named(old)}: the manager can't hold or name their release, and they read no "
                          "sync hint" if old else f"Their rows don't say: {_named(unsaid)}" if unsaid
                     else "Every machine's morzer takes a release from the manager", machines=old or unsaid,
                     fix="Update morzer there (install.sh --version), then take it over again" if old else None,
                     at=o.at or None))
    deaf = sorted(m.name for m in joined if ((((o.rows.get(m.name) or {}).get("sync") or {}).get("release") or {})
                                             .get("why")) == "not-allowed")
    held = net.live.roster.hold_updates
    out.append(Check(key="release-control", area="machines", state="warning" if deaf or held else "pass",
                     title="The manager decides releases where it should",
                     said="; ".join(p for p in ("Every machine's updates are held (Settings, Network)" if held else "",
                                                f"Refuse a release from the manager: {_named(deaf)}" if deaf else "")
                                    if p) or "No machine refuses the release its document names",
                     machines=deaf, fix="Take each over again, which lets the manager decide" if deaf
                     else "Turn the hold off once the release is fixed" if held else None, at=o.at or None))
    live = net.live.roster
    warned = cdns.warnings(live, {n: k.facts for n, k in o.facts.items()}, takes_relay_cdns(live, o.rows),
                           takes_relay_fronts(live, o.rows))
    if live.cdns or any(r.cdn_only for r in live.relay) or warned:
        said = [w for ws in warned.values() for w in ws]
        out.append(Check(key="cdns", area="machines", state="warning" if said else "pass",
                         title="Each CDN is set up and checked", said="; ".join(said) or "Every CDN is",
                         machines=sorted({live.cdns[k].of if k in live.cdns else k for k in warned}),
                         fix="CDNs: its page's checklist" if said else None, at=o.at or None))
    return out + covers(net)


def covers(net: Aggregate) -> list[Check]:
    """What each site serves past its own files, as its facts say (0.31 and
    later): the bundled page, which every site without an app shares, says
    the sites belong together; and one app on most of three or more says it
    too, more slowly."""
    o = net.observed
    sites = {m.name: s for m in net.live.roster.machines if m.kind in ("server", "relay") and m.joined
             and (k := o.facts.get(m.name)) and (s := site(k.facts))}
    if not sites:
        return []
    bare = sorted(n for n, s in sites.items() if s.serves == "pages")
    out = [Check(key="cover-apps", area="machines", state="warning" if bare else "pass",
                 title="Every site serves a cover app",
                 said=f"Serve the bundled page, the same on every site without an app: {_named(bare)}" if bare
                 else "None serves the bundled page", machines=bare,
                 fix="Add a cover app from each one's Cover card" if bare else None, at=o.at or None)]
    if len(sites) >= 3:
        top, n = (Counter(s.app for s in sites.values() if s.serves == "app").most_common(1) or [(None, 0)])[0]
        lean = n * 2 > len(sites)
        out.append(Check(key="cover-variety", area="machines", state="warning" if lean else "pass",
                         title="Sites vary in what they serve",
                         said=f"{top} serves {n} of {len(sites)} sites" if lean else "No one app serves most sites",
                         machines=sorted(x for x, s in sites.items() if s.app == top) if lean else [],
                         fix="Swap it for another on some of them, from each one's Cover card" if lean else None,
                         at=o.at or None))
    return out


def _parents(net: Aggregate) -> Check:
    """Each parent of servers and relays under acme-dns has a registration
    its _acme-challenge CNAME points at (app.acme): one that pointed and no
    longer does fails, as renewals fail with it."""
    o, regs = net.observed, net.settings.registrations
    under = acme.parents(net.live.roster, {n: k.facts for n, k in o.facts.items()})
    lost, unset, bare = [], [], []
    for p in sorted({*under, *regs}):
        r = regs.get(p)
        if r is None:
            bare.append(p)
        elif o.cnames.get(p, "ok") != "ok":
            (lost if r.verified_at else unset).append(f"_acme-challenge.{p} {o.cnames[p]}, not {r.fulldomain}")
    said = [*(f"no longer points at its registration: {x}" for x in lost), *(f"to add: {x}" for x in unset),
            *(f"{p} has no registration" for p in bare)]
    return Check(key="acme-dns-parents", area="machines", state="fail" if lost else "warning" if said else "pass",
                 title="Each acme-dns parent's CNAME points at its registration",
                 said="; ".join(said) or f"Every parent's does ({len(under)})",
                 machines=sorted({n for p, ns in under.items() if p not in regs or o.cnames.get(p, "ok") != "ok"
                                  for n in ns}),
                 fix="acme-dns's page: Register or paste a parent's registration, then add its CNAME at your DNS host"
                 if said else None, at=o.at or None)


def _provider(key: str, title: str, of: Sequence[Target], many: str, fix: str) -> Check | None:
    """Whether the labelled ones of `of` share a provider: their labels
    trimmed and case-folded; none below two labelled."""
    labelled = {m.name: p for m in of if (p := (m.provider or "").strip())}
    if len(labelled) < 2:
        return None
    seen = {p.casefold() for p in labelled.values()}
    shared = len(seen) == 1
    bare = sorted(m.name for m in of if m.name not in labelled)
    said = (f"All {len(labelled)} labelled {many} are at {next(iter(labelled.values()))}: when it fails, they fail "
            "together" if shared else f"{len(labelled)} labelled {many} are at {len(seen)} providers")
    return Check(key=key, area="machines", state="warning" if shared else "pass", title=title,
                 said=said + (f"; not compared, with no provider: {_named(bare)}" if bare else ""),
                 machines=sorted(labelled) if shared else [], fix=fix if shared else None)


def domains(net: Aggregate, cleanip: dict[str, IpCheck], ipapi: dict[str, IpapiCheck]) -> list[Check]:
    """What every server, or every relay of a group, shares, so that one
    failure takes them all: an exit, an exit's network (as CleanIP or
    ipapi.is read it, while its key is set), a provider (the operator's own
    labels, as published). It looks nothing up: what app.cleanip read, it
    reads."""
    o, live, out = net.observed, net.live.roster, []
    by = exits_by(net)
    ips = set(by.values())
    if len(by) >= 2:
        one = len(ips) == 1
        out.append(Check(key="one-exit", area="machines", state="warning" if one else "pass",
                         title="Servers leave through more than one exit",
                         said=f"Every server leaves through one exit, {next(iter(ips))}: when it fails or is blocked, "
                         "every link fails with it" if one else f"{len(by)} servers leave through {len(ips)} exits",
                         machines=sorted(by) if one else [], fix="Give at least one server another upstream"
                         if one else None, at=o.at or None))
    # CleanIP's word first, then ipapi.is's, each only while its key is set.
    sources = [s for s, key in ((cleanip, net.settings.cleanip_key), (ipapi, net.settings.ipapi_key)) if key]
    asns = {ip: found for ip in ips if (found := next(((c.asn, c.as_name) for s in sources
                                                        if (c := s.get(ip)) and c.asn is not None), None))}
    if len(asns) >= 2:
        nets = {n for n, _ in asns.values()}
        one = len(nets) == 1
        name = next((x for _, x in asns.values() if x), None)
        later = f"; not looked up yet: {n} of {len(ips)} exits" if (n := len(ips) - len(asns)) else ""
        out.append(Check(key="one-exit-network", area="machines", state="warning" if one else "pass",
                         title="Servers' exits are in more than one network",
                         said=f"Every exit is in one network, AS{min(nets)}{f' {name}' if name else ''}: when it fails "
                         f"or is blocked, every link fails with it{later}" if one
                         else f"{len(asns)} exits are in {len(nets)} networks{later}",
                         machines=sorted(s for s, ip in by.items() if ip in asns) if one else [],
                         fix="Give at least one server an upstream in another network" if one else None,
                         at=o.at or None))
    found = [_provider("one-provider", "Servers are at more than one provider", live.server, "servers",
                       "Put a server at another provider, and set its Provider in Edit"),
             *(_provider(f"one-provider:{g.name}", f"Relays of {g.name} are at more than one provider",
                         [r for r in live.relay if g.name in live.groups_of(r)], f"relays of {g.name}",
                         "Put one of the group's relays at another provider, and set its Provider in Edit")
               for g in live.group)]
    return out + [c for c in found if c]


def manager(net: Aggregate, origin: str | None) -> list[Check]:
    s, login = net.settings, net.login
    out = [Check(key="exposure", area="manager", state="unknown" if origin else "pass",
                 title="Who can reach the manager",
                 said=f"Served at {origin} as well as on localhost: whether the front's allow list limits who reaches "
                      "it isn't visible from here" if origin else "Served on localhost alone, reached through an SSH "
                      "tunnel",
                 fix="Set the bundle's allow to your own addresses: `sudo morzer config get allow` shows it"
                 if origin else None)]
    if login.passkeys or login.totp:
        codes = len(login.recovery_codes)
        out.append(Check(key="sign-in", area="manager", state="warning" if codes < 3 else "pass",
                         title="Sign-in has a way back",
                         said=f"{len(login.passkeys)} passkeys, TOTP {'on' if login.totp else 'off'}, {codes} recovery "
                              "codes left", fix="Settings, Login: make new recovery codes" if codes < 3 else None))
    out.append(Check(key="alerts", area="manager", state="pass" if s.telegram_token and s.telegram_chat else "warning",
                     title="Someone is told",
                     said="Telegram alerts are on" if s.telegram_token and s.telegram_chat
                     else "No alerts: a burnt relay or a failed backup waits for you to look",
                     fix=None if s.telegram_token and s.telegram_chat else "Settings, Alerts"))
    return out


def checks(net: Aggregate, local: Outcome | None, bucket: Outcome | None, mirror: Outcome | None,
           newest: int | None, origin: str | None, now: int, unlisted: dict[str, str] | None = None,
           cleanip: dict[str, IpCheck] | None = None, ipapi: dict[str, IpapiCheck] | None = None) -> list[Check]:
    """Every check, by area: documents, recovery, machines, the manager.
    cleanip and ipapi: what each said of the servers' exits, by IPv4
    (app.cleanip.Ips.checks), kept in memory alone."""
    return [*documents(net, now), *recovery(net, local, bucket, mirror, newest, now, unlisted or {}), *machines(net),
            *domains(net, cleanip or {}, ipapi or {}), *manager(net, origin)]


def fingerprint(c: Check) -> str:
    """What a dismissal is keyed by: its state, what it said and the machines it named."""
    return hashlib.sha256(json.dumps([c.state, c.said, sorted(c.machines)]).encode()).hexdigest()[:16]


def holds(c: Check, d: Dismissal, release: str, now: int) -> bool:
    """Whether a dismissal still sets a check aside: never a failing one, and
    none once it says anything else (state, words, machines); "release" until
    the manager's release changes, "week" for 7 days."""
    return (c.state != "fail" and d.fingerprint == fingerprint(c)
            and (d.until != "release" or d.release == release) and (d.until != "week" or now < d.at + WEEK))


def passed(cs: list[Check], dismissed: dict[str, Dismissal]) -> set[str]:
    """The dismissals whose check passes now (or has nothing to check): each
    goes, so a warning that comes back later, even in the same words, shows."""
    return {c.key for c in cs if c.key in dismissed and c.state in ("pass", "na")}


def mark(cs: list[Check], dismissed: dict[str, Dismissal], release: str, now: int) -> list[Check]:
    """The checks, each set aside that a dismissal still holds for."""
    return [c.model_copy(update={"dismissed": Dismissed(until=d.until, at=d.at)})
            if (d := dismissed.get(c.key)) and holds(c, d, release, now) else c for c in cs]
