import time

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.history import DAY, HOUR
from dotdash_manager.adapters.sealed import FLOOR
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept
from dotdash_manager.core.latency import Part, carried, line, split
from dotdash_manager.core.roster import loads
from test_api import started

PASS = "correct horse battery staple"
SRV_A = {"domain": "srv-a.example.net", "upstreams": {"upstream-0": {"alive": True, "delay_ms": 96}}}
SRV_B = {"domain": "srv-b.example.net", "upstreams": {"upstream-0": {"alive": True, "delay_ms": 30}}}


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)


def reading(latency=168, first=412, **more) -> dict:
    return {"latency_ms": {"xhttp": latency}, **({"first_ms": {"xhttp": first}} if first else {}), "direct_ms": 41,
            **more}


def state(**ms) -> dict:
    hosts = {f"{n}.example.net": v for n, v in ms.items()}
    return {"state": "live", "servers": {h: True for h in hosts}, "ms": hosts}


def test_through_a_relay_the_leg_is_what_the_hop_and_the_line_leave_and_setup_two_round_trips_less():
    b = split(reading(hop_ms=40), "xhttp", {"srv-a": (SRV_A, True)}, state(**{"srv-a": 54}))
    assert (b.server, b.carried, b.line, b.line_sure) == ("srv-a", "only", "upstream-0", True)
    assert (b.hop, b.leg, b.upstream) == (Part(ms=40), Part(ms=32, how="derived"), Part(ms=96))
    assert b.fetch == 54, "the relay's own figure, a fetch on a new connection: never a part"
    assert (b.setup, b.direct, b.why) == (76, 41, [])
    assert b.stands == ["upstream"], "96 of 168: the line is most of it"


def test_straight_to_a_server_there_is_no_leg():
    b = split(reading(150, 340), "xhttp", {"srv-b": (SRV_B, True)})
    assert (b.server, b.carried, b.leg, b.hop) == ("srv-b", None, None, Part(ms=120, how="derived"))
    assert b.stands == ["entry"] and b.setup == 40, "40 against 3 × 150: setup says nothing"


def test_without_the_canarys_hop_the_hop_is_the_way_to_the_server_through_the_relay():
    b = split(reading(), "xhttp", {"srv-a": (SRV_A, True)}, state(**{"srv-a": 22}))
    assert (b.hop, b.leg, b.fetch) == (Part(ms=72, how="derived"), None, 22)


def test_measured_parts_past_the_round_trip_leave_it_whole():
    # 0 to the relay and a line of 96 against a round trip of 90, read minutes apart.
    b = split(reading(90, 400, hop_ms=0), "xhttp", {"srv-a": (SRV_A, True)}, state(**{"srv-a": 54}))
    assert (b.why, b.hop, b.leg, b.upstream, b.stands) == (["apart"], Part(ms=0), None, Part(ms=96), [])
    assert split(reading(90, 400), "xhttp", {"srv-a": (SRV_A, True)}).why == ["apart"], "the line alone, too"


def test_what_isnt_comparable_is_never_split():
    srv_c = {**SRV_A, "domain": "srv-c.example.net"}
    old = split(reading(210, None), "xhttp", {"srv-c": (srv_c, False)}, state(**{"srv-c": 26}))
    assert (old.why, old.https, old.hop, old.setup, old.stands) == (["server_old", "canary_old"], True, None, None, [])
    assert (old.leg, old.fetch, old.upstream) == (None, 26, Part(ms=96)), "the figures it has, as they are"
    down = {"domain": "srv-a.example.net", "upstreams": {"upstream-0": {"alive": False}}}
    assert split(reading(), "xhttp", {"srv-a": (down, True)}, state(**{"srv-a": 22})).why == ["line_down"]
    assert split(reading(), "xhttp", {"srv-a": ({"domain": "srv-a.example.net"}, True)}, {}).why == ["no_line"]
    # Several servers and no word from the relay on any: which carried it is unknown.
    two = {"srv-a": (SRV_A, True), "srv-b": (SRV_B, True)}
    assert split(reading(), "xhttp", two, {"state": "starting"}).why == ["no_server"]


def test_setup_at_three_round_trips_stands_out_split_or_not():
    b = split(reading(100, 520), "xhttp", {"srv-a": (SRV_A, False)}, state(**{"srv-a": 2}))
    assert b.setup == 320 and b.stands == ["setup"]


def test_the_carrying_server_is_the_one_the_relay_picks_else_its_fastest_live_leg_assumed():
    servers = {"srv-a": SRV_A, "srv-b": SRV_B}
    s = state(**{"srv-a": 22, "srv-b": 14})
    assert carried(s, servers) == ("srv-b", "assumed", 14)
    assert carried({**s, "picked": "srv-a.example.net"}, servers) == ("srv-a", "reported", 22)
    s["servers"]["srv-b.example.net"] = False
    assert carried(s, servers) == ("srv-a", "assumed", 22), "a leg down carries nothing"
    assert carried({}, {"srv-a": SRV_A}) == ("srv-a", "only", None)


def test_the_line_is_the_gates_pick_by_its_mode_failover_assumed_where_its_facts_dont_say():
    ups = {"upstream-0": {"alive": False}, "upstream-b1": {"alive": True, "delay_ms": 80},
           "upstream-b2": {"alive": True, "delay_ms": 40}, "ipv6-0": {"alive": True, "delay_ms": 5}}
    assert line({"upstreams": ups}) == ("upstream-b2", False, None, 40)
    assert line({"upstreams": ups, "upstream_mode": "failover"}) == ("upstream-b2", True, None, 40)
    up0 = {**ups, "upstream-0": {"alive": True, "delay_ms": 90}}
    assert line({"upstreams": up0}) == ("upstream-0", False, None, 90), "the first line while it answers"
    assert line({"upstreams": up0, "upstream_mode": "fastest"}) == ("upstream-b2", True, None, 40)
    assert line({"upstreams": up0, "upstream_mode": "balance"}) == (None, False, (40, 90), 70)
    dead = {t: {"alive": False} for t in ups}
    assert line({"upstreams": dead}) == ("upstream-0", False, None, None), "none answering: the first line anyway"
    assert line({}) is None


def seed(c, f: dict, now: int) -> None:
    """Set up, with srv-a, relay-1 and probe-west in group a, f their facts, read a minute ago."""
    c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
    roster = loads('[[group]]\nname = "a"\n[[server]]\nname = "srv-a"\n[[relay]]\nname = "relay-1"\n'
                   '[[canary]]\nname = "probe-west"\nwatches = ["relay-1"]\n')
    live = Copy(roster=roster)
    net = Aggregate(live=live, draft=Copy(roster=roster, keys=live.keys, ids=live.ids))
    net.observed.facts = {n: Kept(id="x", at=now - 60, facts=x) for n, x in f.items()}
    net.observed.rows = {n: {"version": "0.29.0"} for n in f}
    net.observed.former = {"probe-old": "probe-west"}
    c.app.state.vault.network = net


def facts(now: int, srv_a: dict = SRV_A) -> dict:
    return {"srv-a": srv_a,
            "relay-1": {"groups": {"a": state(**{"srv-a": 22})}},
            "probe-west": {"checked_at": now - 360, "internet": True, "direct_ms": 41,
                           "targets": {"relay-1@a": {"paths": {"xhttp": True}, "latency_ms": {"xhttp": 168},
                                                     "first_ms": {"xhttp": 412}, "hop_ms": 30,
                                                     "measured_at": now - 360}}}}


def test_the_route_says_since_when_the_carrying_line_is_down(tmp_path):
    now = int(time.time())
    with started(tmp_path) as c:
        seed(c, facts(now, {**SRV_A, "upstreams": {"upstream-0": {"alive": False}}}), now)
        for at, up in ((now - 900, 1), (now - 600, 0), (now - 300, 0)):
            c.portal.call(c.app.state.vault.history.append, at, {"upstream/srv-a/upstream-0": up})
        v = c.get("/api/machines/probe-west/latency", params={"target": "relay-1@a", "path": "xhttp"}).json()
    assert v["why"] == ["line_down"] and v["down_since"] == (now - 600) // 60 * 60


def test_the_route_splits_a_reading_with_its_last_day_on_the_same_steps_across_renames(tmp_path):
    now = int(time.time())
    with started(tmp_path) as c:
        seed(c, facts(now), now)
        h = c.app.state.vault.history
        # Two hours ago under the canary's former name, then now.
        c.portal.call(h.append, now - 2 * HOUR, {"canary/relay-1@a/probe-old/ms/xhttp": 150,
                                                 "canary/relay-1@a/probe-old/hop": 30,
                                                 "relay/relay-1/a/srv-a.example.net/ms": 20,
                                                 "upstream/srv-a/upstream-0/ms": 90})
        c.portal.call(h.append, now - 60, {"canary/relay-1@a/probe-west/ms/xhttp": 168,
                                           "canary/relay-1@a/probe-west/first/xhttp": 412,
                                           "canary/relay-1@a/probe-west/hop": 30,
                                           "relay/relay-1/a/srv-a.example.net/ms": 22,
                                           "upstream/srv-a/upstream-0/ms": 96, "upstream/srv-a/upstream-0": 1,
                                           # Another canary's reading, and another server's line: not its.
                                           "canary/relay-1@a/probe-east/ms/xhttp": 900,
                                           "upstream/srv-b/upstream-0/ms": 5})
        got = c.get("/api/machines/probe-west/latency", params={"target": "relay-1@a", "path": "xhttp"})
        assert got.status_code == 200, got.text
        v = got.json()
        assert c.get("/api/machines/probe-west/latency",
                     params={"target": "relay-1@a", "path": "reality"}).json()["code"] == "manager.no_reading"
    assert (v["relay"], v["server"], v["line"], v["leg_at"], v["read_at"]) == ("relay-1", "srv-a", "upstream-0",
                                                                            now - 60, now - 360)
    assert (v["hop"], v["leg"], v["setup"], v["stands"]) == ({"ms": 30, "how": "measured"},
                                                            {"ms": 42, "how": "derived"}, 76, ["upstream"])
    assert v["step"] == HOUR and v["start"] <= now - DAY and v["down_since"] is None
    s = v["series"]
    assert set(s) == {"latency", "first", "leg", "upstream", "hop"} and len({len(x) for x in s.values()}) == 1
    known = {n: [x for x in xs if x is not None] for n, xs in s.items()}
    assert known["latency"] == [pytest.approx(150, rel=0.05), pytest.approx(168, rel=0.05)]
    assert known["first"] == [pytest.approx(412, rel=0.05)] and known["hop"] == [pytest.approx(30, rel=0.05)] * 2
    assert known["leg"] == [pytest.approx(30, abs=8), pytest.approx(42, abs=8)], "the leg, step by step, of medians"


def test_the_first_fetch_and_the_hop_have_series_of_their_own_never_a_paths():
    from dotdash_manager.app.views import fleet_name, history_name, through_name

    keys = ("canary/relay-1@a/probe-old/first/xhttp", "canary/relay-1@a/probe-old/hop")
    former = {"probe-old": "probe-west"}
    assert [history_name("relay-1", former=former)(k) for k in keys] == ["first/xhttp", "hop"]
    assert [history_name("probe-west", former=former)(k) for k in keys] == ["first/relay-1@a/xhttp", "hop/relay-1@a"]
    assert [(through_name()(k), fleet_name(k)) for k in keys] == [(None, None)] * 2
