"""The activity log (app.activity): deployments as they stand, snapshots and
Verifies, renames and checks changing state, bounded, newest first."""

import asyncio

from test_api import signed_up, started
from test_observe import NOW, Fake, facts, network, unlocked

from dotdash_manager.app import activity
from dotdash_manager.app.aggregate import Activity, Deployment, Observed, Shipped
from dotdash_manager.app.observe import Observer

DAY = 86400


def test_deployments_read_as_they_stand_and_lines_name_machines_as_they_are_named_now():
    o = Observed(deployments=[
        Deployment(at=NOW - 40 * DAY, cause="renewal", machines=[Shipped(name="a1", kind="server", state="applied")]),
        Deployment(at=NOW - 7200, cause="publish", revision=42, machines=[
            Shipped(name="a1", kind="server", serial=5, state="applied"),
            Shipped(name="r1", kind="relay", serial=6, state="sent")]),
        Deployment(at=NOW - 3600, cause="auto-apply", machines=[
            Shipped(name="old", kind="relay", state="refused", why="apply gate")])],
        former={"old": "edge"},
        activity=[activity.renamed(NOW - 1800, "old", "edge"),
                  Activity(at=NOW - 60, kind="snapshot", what="publish", outcome="ok", said="Snapshot: kept here")])
    lines = activity.timeline(o, network().machines(), NOW)
    assert [(a.kind, a.what, a.outcome, a.machines) for a in lines] == [
        ("snapshot", "publish", "ok", []),
        ("rename", "old", "ok", ["edge"]),
        ("deployment", "auto-apply", "failed", ["edge"]),
        ("deployment", "publish", "pending", ["a1", "r1"])], "a month old is gone"
    assert lines[3].said == "Published revision 42: 1 of 2 applied"
    assert lines[2].said == "Auto-apply: 0 of 1 applied; not old"


def test_the_log_keeps_500_lines_of_30_days():
    o = Observed()
    for i in range(600):
        activity.add(o, Activity(at=NOW + i, kind="rename", outcome="ok", said=str(i)))
    assert len(o.activity) == 500 and o.activity[0].said == "100"
    activity.add(o, Activity(at=NOW + 31 * DAY, kind="rename", outcome="ok", said="later"))
    assert [a.said for a in o.activity] == ["later"]


def test_a_check_changing_state_is_kept_once_and_its_first_state_is_not(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network())
        mz = Fake(facts(v.network))
        clock = [NOW]
        observer = Observer(v, mz, lambda: clock[0])
        stale = lambda s: {"a1": {"age": "1m0s ago", "stale": s, "services": 3, "running": 3, "problem": ""}}
        for rows in ({}, stale(True), stale(True), stale(False)):
            mz.rows_ = rows
            clock[0] += 60
            await observer.observe()
        o = v.network.observed
        assert o.checks["stale"] == "pass" and o.checks["rows"] == "warning"
        return [(a.at, a.what, a.outcome, a.machines) for a in o.activity if a.kind == "check"], o.activity
    checks, lines = asyncio.run(main())
    assert checks == [(NOW + 120, "stale", "warning", ["a1"]), (NOW + 240, "stale", "ok", [])]
    assert next(a for a in lines if a.what == "stale").said.startswith("Rows are fresh: Quiet for 3 hours")


def test_renames_and_snapshots_show_in_the_log_and_snapshots_say_why(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        c.post("/api/groups", json={"name": "a"})
        c.post("/api/machines", json={"name": "r1", "settings": {"kind": "relay", "groups": None}})
        c.post("/api/machines/r1/rename", json={"name": "edge"})
        c.post("/api/machines/edge/rename", json={"name": "edge2"})
        backups = c.post("/api/backups").json()
        lines = c.get("/api/activity").json()
        assert [(a["kind"], a["what"], a["machines"]) for a in lines] == [
            ("snapshot", "asked", []), ("rename", "edge", ["edge2"]), ("rename", "r1", ["edge2"])]
        assert lines[1]["said"] == "Renamed edge to edge2" and lines[0]["outcome"] == "warning", "no bucket yet"
        assert lines[0]["said"].startswith("Snapshot: kept here; the bucket: skipped: no bucket set up yet")
        local = backups["local"][0]
        assert local["reason"] == "asked" and local["at"] == lines[0]["at"]
