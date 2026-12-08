"""A machine's update under way (MachineView.updating): the release its last
document names, until its row runs it with every service up, or past
Settings.update_minutes and one fetch."""

import time

from test_views import network

from dotdash_manager.app import views
from dotdash_manager.app.aggregate import Published


def row(version: str, **over) -> dict:
    return {"stale": False, "version": version, "services": 7, "running": 7, "problem": None, "age": "0s",
            "operation": None, "published_at": None, "sync": None} | over


def test_a_machine_updates_from_the_document_naming_its_release_until_its_row_runs_it():
    net = network()
    name = next(m for m in net.live.roster.server).name
    mid = net.live.roster.find(name).id
    sent = lambda at, release: Published(id=mid, serial=9, at=at, expires_at=at + 86400, digest="d",
                                         document={"release": release})
    by = lambda: {m.name: m for m in views.machines(net)}[name].updating
    now = int(time.time())

    net.observed.rows[name] = row("0.29.0")
    net.observed.published[name] = sent(now - 60, {"version": "0.30.0"})
    assert by() == "0.30.0"
    net.observed.rows[name] = row("0.30.0", running=5)
    assert by() == "0.30.0", "on it, its services not up yet"
    net.observed.rows[name] = row("0.30.0")
    assert by() is None
    stamp = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
    update = lambda outcome: {"kind": "update", "outcome": outcome, "at": stamp(now - 120)}
    net.observed.rows[name] = row("0.30.0", operation=update("running"), published_at=stamp(now))
    assert by() == "0.30.0", "on it, its update still running"
    net.observed.rows[name] = row("0.30.0", operation=update("succeeded"), published_at=stamp(now))
    assert by() is None, "its update over: the minutes a wave waits for it to settle aren't an update"
    net.observed.rows[name] = row("0.29.0")
    net.observed.published[name] = sent(now - 30 * 60 - 900 - 1, {"version": "0.30.0"})
    assert by() is None, "past its update's time and a fetch: its document waiting shows instead"
    net.observed.published[name] = sent(now, {"hold": True})
    assert by() is None
