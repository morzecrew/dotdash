"""Diagnostics: one support snapshot of the fleet, safe to attach to an
issue or hand to someone helping: versions, sync and document state, backups,
canary paths, the Checks, recent deployments, and the manager's own settings
as on or off.

Every field is allowlisted, never filtered: what isn't named here doesn't
go in. Machines and groups go by pseudonym (server-1, relay-2, group-1), in
a fixed order, so two reports of one fleet name a machine alike. No
address, domain, key, id, URL, credential, path or free text a machine
wrote goes in: a problem is only said to be there. Ages are seconds before
the report. Pure: it reads nothing and writes nothing.
"""

import json
from datetime import UTC, datetime

from .aggregate import Aggregate
from .checks import Check
from .views import MachineView

FORMAT = "dotdash-manager/diagnostics/1"
# Path names a report keeps as they are: the rest (a CDN, by its host) are counted.
PATHS = ("reality", "xhttp", "mkcp", "hysteria2")
DEPLOYMENTS = 20


def pseudonyms(machines: list[MachineView], groups: list[str]) -> dict[str, str]:
    """server-1, relay-2, group-1…: by kind, then name, so a fleet's are stable."""
    out: dict[str, str] = {}
    for kind in ("server", "relay", "canary", "client", "utility", "app"):
        for i, m in enumerate(sorted((m for m in machines if m.kind == kind), key=lambda m: m.name), 1):
            out[m.name] = f"{kind}-{i}"
    out.update({g: f"group-{i}" for i, g in enumerate(sorted(groups), 1)})
    return out


def groups_of(net: Aggregate) -> list[str]:
    return sorted({g.name for g in net.live.roster.group} | {g.name for g in net.draft.roster.group})


def aliases(net: Aggregate, machines: list[MachineView]) -> dict[str, str]:
    """Each machine's and group's pseudonym in the report, by its real name:
    the operator's preview shows it beside the report, never in it."""
    return pseudonyms(machines, groups_of(net))


def _age(now: int, at: int | None) -> int | None:
    return now - at if at is not None else None


def _key(key: str, alias: dict[str, str]) -> str:
    """A check's key, the group a key names (one-provider:<group>) by its pseudonym."""
    head, sep, group = key.partition(":")
    return f"{head}:{alias.get(group, 'group-?')}" if sep else key


def machine(m: MachineView, alias: dict[str, str], now: int) -> dict:
    s, b, op = m.sync, m.backup, m.operation
    paths = {p: v for p, v in m.paths.items() if p in PATHS}
    others = [v for p, v in m.paths.items() if p not in PATHS]
    return {
        "machine": alias[m.name], "kind": m.kind, "live": m.live, "joined": m.joined,
        "groups": sorted(alias.get(g, "group-?") for g in m.groups),
        "release": m.release, "staged": m.staged, "morzer": m.morzer,
        "row_age": _age(now, m.seen_at), "stale": m.stale, "down": m.down, "burnt": m.burnt,
        "services": m.services, "running": m.running, "drift": m.drift,
        "operation": op and {"kind": op.kind, "outcome": op.outcome, "age": _age(now, op.at)},
        "backup": b and {"targets": b.targets, "age": _age(now, b.last_at), "pushed_age": _age(now, b.pushed_at),
                         "problem": b.problem is not None},
        "document": {"state": m.document_state, "serial": m.serial, "published_age": _age(now, m.published_at),
                     "expires_in": m.expires_at - now if m.expires_at else None},
        "sync": s and {
            "enabled": s.enabled, "fetch": s.fetch, "fetch_age": _age(now, s.fetch_at), "interval": s.interval,
            "applied": s.applied and s.applied.serial,
            "refused": s.refused and {"serial": s.refused.serial, "step": s.refused.step, "why": s.refused.why,
                                      "names": s.refused.names},
            "pending": len(s.pending),
            "release": s.release and {"version": s.release.version, "hold": s.release.hold, "state": s.release.state,
                                      "why": s.release.why}},
        "facts_age": _age(now, m.facts_at), "problems": len(m.problems), "cert_days": m.cert_days,
        "paths": paths, "other_paths": {"ok": others.count("ok"), "off": others.count("off"),
                                        "failing": len(others) - others.count("ok") - others.count("off")},
        **({"watches": sorted(alias.get(w, "?") for w in m.watches), "internet": m.internet,
            "reading_age": _age(now, m.reading_at)} if m.kind == "canary" else {}),
        **({"host": alias.get(m.host or "", "?"), "product": m.product} if m.kind == "app" else {}),
    }


def report(net: Aggregate, machines: list[MachineView], checks: list[Check], version: str, origin: str | None,
           now: int) -> dict:
    groups = groups_of(net)
    alias = pseudonyms(machines, groups)
    s, r, o = net.settings, net.live.roster, net.observed
    return {
        "format": FORMAT, "manager": version, "generated_at": datetime.fromtimestamp(now, UTC).isoformat(),
        "said": "Machines and groups by pseudonym; no address, domain, key, id, URL or credential.",
        "network": {
            "machines": {k: sum(1 for m in machines if m.kind == k) for k in ("server", "relay", "canary", "client", "utility", "app")},
            "groups": len(groups), "devices": len(r.devices), "revision": net.revision, "edited": net.draft != net.live,
            "subscription": r.subscription, "direct": r.direct, "ipv6": r.ipv6, "hold_updates": r.hold_updates,
            "server_release": r.server_release, "relay_release": r.relay_release, "canary_release": r.canary_release, "utility_release": r.utility_release, "app_release": r.app_release, "through": r.through, "once": r.once,
            "pools": len(r.pools), "round_age": _age(now, o.at or None), "verdicts": len(o.verdicts),
            "waiting": len(o.waiting)},
        "manager_settings": {
            "authority": net.signer is not None, "recovery_kit": s.recovery is not None, "mirror": s.mirror is not None,
            "auto_apply": s.auto_apply, "observe_every": s.observe_every, "update_minutes": s.update_minutes, "valid_days": s.valid_days,
            "alerts": bool(s.telegram_token and s.telegram_chat), "hint": s.hint is not None,
            "hint_resolver": s.hint_resolver is not None, "served_at_a_name": origin is not None,
            "verified": {w: {"ok": v.ok, "age": now - v.at} for w, v in net.verified.items()}},
        "checks": [{"key": _key(c.key, alias), "area": c.area, "state": c.state, "dismissed": c.dismissed is not None,
                    "machines": sorted(alias.get(n, "?") for n in c.machines), "fix": c.fix} for c in checks],
        "machines": [machine(m, alias, now) for m in sorted(machines, key=lambda m: alias[m.name])],
        "deployments": [{"age": now - d.at, "cause": d.cause, "revision": d.revision,
                         "machines": {st: n for st in ("sent", "applied", "superseded", "refused", "failed")
                                      if (n := sum(1 for x in d.machines if x.state == st))}}
                        for d in o.deployments[::-1][:DEPLOYMENTS]],
    }


def _cell(v) -> str:
    return "" if v is None else json.dumps(v) if isinstance(v, (dict, list)) else str(v)


def markdown(rep: dict) -> str:
    """The same report, readable: what an issue's text takes."""
    lines = ["# dotdash-manager diagnostics", "", f"{rep['manager']}, {rep['generated_at']}. {rep['said']}", "",
             "## Network", "", *(f"- {k}: {_cell(v)}" for k, v in rep["network"].items()), "",
             "## The manager", "", *(f"- {k}: {_cell(v)}" for k, v in rep["manager_settings"].items()), "",
             "## Checks", "", "| check | area | state | machines |", "| --- | --- | --- | --- |",
             *(f"| {c['key']} | {c['area']} | {c['state']}{' (dismissed)' if c.get('dismissed') else ''} | "
               f"{', '.join(c['machines'])} |" for c in rep["checks"]), "",
             "## Machines", ""]
    for m in rep["machines"]:
        lines += [f"### {m['machine']}", "", *(f"- {k}: {_cell(v)}" for k, v in m.items() if k != "machine"), ""]
    lines += ["## Deployments", "", "| age (s) | cause | revision | machines |", "| --- | --- | --- | --- |",
              *(f"| {d['age']} | {d['cause']} | {_cell(d['revision'])} | {_cell(d['machines'])} |"
                for d in rep["deployments"])]
    return "\n".join(lines) + "\n"
