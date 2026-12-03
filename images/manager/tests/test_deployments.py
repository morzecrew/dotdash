"""The deployment log: what went out, and what each machine did with it."""

from dotdash_manager.app import deployments
from dotdash_manager.app.aggregate import Observed
from dotdash_manager.core.roster import loads
from test_observe import ROSTER

NOW = 1_800_000_000
net = loads(ROSTER)
a1, r1, r2 = (net.find(n) for n in ("a1", "r1", "r2"))


def test_each_machine_is_settled_by_its_row_and_only_once():
    o = Observed()
    deployments.record(o, "publish", NOW, [deployments.shipped(a1, 5, None, ["parameters name: a"]),
                                           deployments.shipped(r1, 6, None), deployments.shipped(r2, None, "boom")], 3)
    assert [(s.name, s.state, s.why) for s in o.deployments[0].machines] == [
        ("a1", "sent", None), ("r1", "sent", None), ("r2", "failed", "boom")]
    rows = {"a1": {"sync": {"applied": {"serial": 5, "at": "2027-01-15T08:01:00Z"}}},
            "r1": {"sync": {"applied": {"serial": 4}, "refused": {"serial": 6, "at": "2027-01-15T08:02:00Z",
                                                                  "step": "validate", "class": "invalid"}}}}
    deployments.settle(o, rows, NOW + 120)
    got = [(s.name, s.state, s.at, s.why) for s in o.deployments[0].machines]
    assert got == [("a1", "applied", NOW + 60, None), ("r1", "refused", NOW + 120, "validate invalid"),
                   ("r2", "failed", None, "boom")]
    # Settled stays settled; one that applied a later document first was superseded.
    deployments.record(o, "auto-apply", NOW + 200, [deployments.shipped(a1, 7, None)])
    deployments.settle(o, {"a1": {"sync": {"applied": {"serial": 8}}}}, NOW + 300)
    assert o.deployments[0].machines[0].state == "applied" and o.deployments[1].machines[0].state == "superseded"
    deployments.settle(o, {}, NOW + 400)
    assert o.deployments[1].machines[0].at == NOW + 300


def test_the_log_keeps_the_newest_and_nothing_empty():
    o = Observed()
    deployments.record(o, "renewal", NOW, [])
    assert o.deployments == []
    for i in range(deployments.KEEP + 5):
        deployments.record(o, "renewal", NOW + i, [deployments.shipped(a1, i + 1, None)])
    assert len(o.deployments) == deployments.KEEP and o.deployments[0].at == NOW + 5


def test_change_lines_are_apply_s_and_capped():
    old = {"parameters": {"name": "a"}, "secrets": {"reality_key": "K1-hidden"}}
    new = {"parameters": {"name": "b"}, "secrets": {"reality_key": "K2-hidden"}, "release": {"hold": True}}
    lines = deployments.changes(old, new)
    assert lines[0] == "parameters name: a → b" and lines[-1] == "release release: hold"
    assert not [x for x in lines if "hidden" in x]
    many = {"parameters": {f"p{i:02}": "1" for i in range(30)}}
    capped = deployments.changes(None, many)
    assert len(capped) == deployments.LINES + 1 and capped[-1] == "and 10 more"


def test_an_auto_apply_says_what_set_it_off_else_the_names_its_documents_change():
    from dotdash_manager.app.aggregate import Published

    o = Observed(former={"r9": "r2"}, former_at={"r9": NOW - 10})
    doc = {"secrets": {"relays": "relay/1 r1 n1 198.51.100.1 s pk sid enc"}, "parameters": {"name": "a"}}
    o.published = {"a1": Published(id="inst_A1", serial=1, at=1, expires_at=2, digest="d", document=doc)}
    new = {"secrets": {"relays": "relay/1 r1 n1 198.51.100.9 s pk sid enc"}, "parameters": {"name": "a"}}
    assert deployments.reason(o, net, {}, [], NOW) is None, "nothing sent"
    assert deployments.reason(o, net, {"a1": new}, [], NOW) == "new facts: relays r1"
    assert deployments.reason(o, net, {"a1": new}, [], NOW - 10) == "r9 renamed r2", "renamed since the round before"
    events = [[NOW, "r1", "burnt"], [NOW, "r1", "on:xhttp"], [NOW, "r2", "stands-in:r1"], [NOW, "r2", "waits"]]
    assert deployments.reason(o, net, {"a1": new, "r1": new}, events, NOW) == (
        "r1 burnt; r1's xhttp back on; r2 stands in for r1; r2 stands in no more; first document for r1")
    assert deployments.reason(o, net, {"a1": new}, events * 2, NOW).endswith("; 3 more")
