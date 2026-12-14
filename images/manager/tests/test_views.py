"""The read models, from fleet rows and state ls as morzer 0.19 prints them
with --json (tests/fixtures, shaped by its FleetRowStatus, FleetRow, FleetSync
and StateRow), and from what the observe loop kept."""

import subprocess
from pathlib import Path

from dotdash_manager.adapters.morzer import Authority, Morzer
from dotdash_manager.app import views
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Observed, Published
from dotdash_manager.core import status as overview
from dotdash_manager.core.roster import loads

FIXTURES = Path(__file__).parent / "fixtures"
NOW = 1_800_000_000
ROSTER = """
subscription = true
desktops = ["laptop"]
pools = { p = ["phone", "203.0.113.5"] }
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[group]]
name = "b"
[[server]]
name = "a"
group = "a"
id = "inst_A"
key = "RWa"
cdn_hosts = ["cdn.example.net"]
[[relay]]
name = "r1"
id = "inst_R1"
key = "RWr"
[[relay]]
name = "r2"
id = "inst_R2"
key = "RWs"
via = ["r1"]
spare = true
[[relay]]
name = "r3"
[[canary]]
name = "c1"
id = "inst_C1"
key = "RWc"
watches = "r1"
[[client]]
name = "home"
id = "inst_H"
key = "RWh"
device = "phone"
"""
R1 = {"entry_host": "203.0.113.5", "site": "r1.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
      "own_site": {"xhttp_path": "secretpath"}, "kcp": {"port": 8447, "header": "dtls", "seed": "K"},
      "hysteria2": {"port": 443}, "cdn_hosts": ["c.example.net"], "origin_host": "o.example.net/e/tok/s/", "name": "edge-1",
      "nonce": "0123456789abcdef",
      "groups": {"a": {"state": "live", "servers": {"a.example.net": True, "a2.example.net": False}, "devices": 3,
                       "ms": {"a.example.net": 41, "a2.example.net": "slow"}, "digest": "0123abcd", "list_age": 42}}}
EXIT = {"ipv4": "203.0.113.7", "flag": "\U0001F1E9\U0001F1EA", "score": {"risk": 66, "type": "Hosting", "vpn": True},
        "direct": False}
# As morzer.check keeps them: the dead line's null delay left out.
UPSTREAMS = {"upstream-0": {"alive": True, "delay_ms": 120}, "upstream-b1": {"alive": False}}
FACTS = {"a": {"id": "inst_A", "at": NOW - 600, "facts": {"domain": "a.example.net", "https_port": 443, "cert_days": 9,
                                                            "exit": EXIT, "upstreams": UPSTREAMS}},
         "r1": {"id": "inst_R1", "at": NOW - 1200, "facts": R1},
         "c1": {"id": "inst_C1", "at": NOW - 1200, "facts": {"checked_at": NOW - 1800, "internet": True, "direct_ms": 41,
                                                            "targets": {"r1@a": {"paths": {"reality": True}}}}}}
HEALTH = {"r1": {"fails": 0, "at": NOW - 1800, "paths": {"reality": 3, "xhttp": 0, "cdn:c.example.net": 1}}}
AUTH = Authority(target="file:///t", key="k", identity="i")


def network(draft: str | None = None) -> Aggregate:
    """The roster live (and in the draft, unless another is given), observed
    as the fixtures and the last round have it."""
    live = Copy(roster=loads(ROSTER))
    mz = Morzer(AUTH, live.roster.machines)
    out = {"fleet": (FIXTURES / "fleet-ls.json").read_text(), "state": (FIXTURES / "state-ls.json").read_text()}
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 0, out[args[0]], "")
    o = Observed(at=NOW, facts={n: Kept(**k) for n, k in FACTS.items()}, health=HEALTH, rows=mz.rows(),
                 serials=mz.published(), problems={"r2": "no facts read: no facts yet; left out"},
                 published={"a": Published(id="inst_A", serial=7, at=NOW - 86400, expires_at=NOW + 29 * 86400,
                                           digest="d", document={}),
                            "r2": Published(id="inst_OLD", serial=1, at=0, expires_at=1, digest="d", document={})},
                 stands={"r2": "r9"})
    return Aggregate(authority=AUTH, live=live, draft=Copy(roster=loads(draft)) if draft else live, observed=o)


def test_each_machine_with_its_release_document_health_and_canaries():
    by = {m.name: m for m in views.machines(network())}
    assert list(by) == ["a", "r1", "r2", "r3", "c1", "home"]
    a = by["a"]
    assert (a.kind, a.groups, a.live, a.joined, a.release, a.seen) == ("server", ["a"], True, True, "0.17.0", "12m0s ago")
    assert (a.document, a.document_state, a.health, a.down) == ("applied 7", "ok", "5/5 up, row 12m ago", False)
    assert (a.facts_at, a.cert_days, a.expires_at, a.paths, a.burnt) == (NOW - 600, 9, NOW + 29 * 86400, {}, False)
    r1 = by["r1"]
    assert (r1.groups, r1.release, r1.staged) == (["a", "b"], "0.17.0", "0.18.0")
    assert (r1.watched_by, a.watched_by, by["c1"].watched_by) == (["c1"], [], [])
    # The refused name that would reach the terminal is dropped.
    assert (r1.document, r1.document_state) == ("REFUSED 4 unmanageable: via_link", "bad")
    assert r1.paths == {"cdn:c.example.net": "failed 1x", "reality": "off", "xhttp": "ok"} and not r1.burnt
    assert r1.problems == ["exit-status"], "its own facts task's"
    r2 = by["r2"]
    assert (r2.release, r2.document, r2.health, r2.stale, r2.facts_at) == (
        "0.16.1", "applied 1", "STALE, row 4h10m ago", True, None)
    assert r2.problems == ["no facts read: no facts yet; left out"] and r2.expires_at is None, "another installation's"
    assert (by["r3"].joined, by["r3"].health, by["r3"].document) == (False, "not joined", "none published")
    c1 = by["c1"]
    assert (c1.groups, c1.watches, c1.document, c1.reading_at, c1.internet, c1.direct_ms) == (
        ["a"], ["r1"], "sync off", NOW - 1800, True, 41), "r1 in a alone: b has no server"
    home = by["home"]
    assert (home.groups, home.document, home.document_state) == (["a"], "pending 2, last fetch unreachable", "pending")
    assert "9.9.9" not in str(views.machines(network())), "a row that doesn't verify says nothing"


def test_each_machine_with_what_its_row_and_facts_say_besides():
    """Times as Unix time, the interval in seconds, a server's and relay's own
    as Topology draws them, a canary's reading, and the verdicts naming each."""
    net = network()
    net.observed.verdicts = ["burnt: relay r1: its canaries got through none of its paths in 3 readings",
                             "phone: on relays r1, r2 at once at 2026-11-26 10:00 UTC: renew phone",
                             "certificate: server a: its site's certificate runs out in 9 day(s)",
                             "blocked: xhttp on every relay that has it (r1, r2); kept"]
    by = {m.name: m for m in views.machines(net)}
    at = views.epoch
    a = by["a"]
    assert (a.seen_at, a.services, a.running, a.drift) == (at("2026-11-26T09:58:01Z"), 5, 5, 0)
    assert a.operation.model_dump() == {"kind": "apply", "outcome": "succeeded", "at": at("2026-11-26T09:58:00Z")}
    assert a.backup.model_dump() == {"targets": 1, "last_at": at("2026-11-26T03:00:00Z"),
                                     "pushed_at": at("2026-11-26T03:00:00Z"), "problem": None}
    assert (a.serial, a.published_at, a.sync.applied.serial, a.sync.applied.at) == (
        7, NOW - 86400, 7, at("2026-11-26T09:58:00Z"))
    assert (a.sync.fetch, a.sync.fetch_at, a.sync.interval) == ("ok", at("2026-11-26T10:05:00Z"), 120)
    assert (a.server.domain, a.server.exit, a.relay, a.readings, a.watches) == (
        "a.example.net", "\U0001F1E9\U0001F1EA 203.0.113.7", None, {}, [])
    assert [(t, u.alive, u.delay_ms) for t, u in a.server.upstreams.items()] == [
        ("upstream-0", True, 120), ("upstream-b1", False, None)]
    assert a.warnings == ["certificate: server a: its site's certificate runs out in 9 day(s)"]
    r1 = by["r1"]
    assert (r1.sync.refused.serial, r1.sync.refused.why, r1.sync.refused.names, r1.sync.fetch) == (
        4, "unmanageable", ["via_link"], "refused")
    assert r1.relay.entry_host == "203.0.113.5" and [x.state for x in r1.relay.links] == ["live", "absent"]
    assert r1.warnings == net.observed.verdicts[:2] and by["r2"].warnings == [net.observed.verdicts[1]]
    assert (by["r2"].relay.facts, by["r2"].sync.interval, by["home"].server) == (False, None, None)
    c1 = by["c1"]
    assert (list(c1.readings), c1.readings["r1@a"].paths, c1.readings["r1@a"].latency_ms, c1.warnings) == (
        ["r1@a"], {"reality": True}, {}, [])
    # A canary before 0.24: its one reading, of its first target in its old group.
    net.observed.facts["c1"].facts = {"checked_at": NOW - 1800, "paths": {"xhttp": False}}
    assert {k: r.paths for k, r in next(m for m in views.machines(net) if m.name == "c1").readings.items()} == {
        "r1@a": {"xhttp": False}}
    assert by["r3"].sync is None and by["r3"].seen_at is None


def test_a_canarys_reading_and_device_counts_keep_only_what_has_its_type():
    f = {"address": "203.0.113.5", "paths": {"reality": True, "xhttp": False, "mkcp": "yes"},
         "latency_ms": {"reality": 412, "xhttp": True}, "first_ms": {"reality": 1240, "xhttp": "x"}, "blocked_by": "sni",
         "udp": {"reality": True},
         "stalled": {"xhttp": 16384}, "stalled_up": ["mkcp", 3], "reality_split": True, "burst": None}
    r = views.reading(f)
    assert (r.paths, r.latency_ms, r.blocked_by, r.stalled, r.stalled_up, r.burst) == (
        {"reality": True, "xhttp": False}, {"reality": 412}, "sni", {"xhttp": 16384}, ["mkcp"], None)
    assert r.first_ms == {"reality": 1240}, "a first request on a new connection, typed as latency_ms is"
    assert views.reading({"paths": "no", "stalled_up": "x"}).model_dump()["paths"] == {}
    r = views.reading({"cdn": {"c.example": False, "d.example": False, "e.example": True},
                       "cdn_why": {"c.example": "stalled_up", "d.example": "<b>made up</b>", "e.example": 1}})
    assert r.cdn_why == {"c.example": "stalled_up"}, "a word it knows, of a CDN that failed"
    traffic = {"started": NOW, "devices": {"phone": 10, "laptop": 0, "relay-r1": 99, "x@a": 5}}
    assert views.counted(traffic, "started").model_dump() == {"devices": 2, "at": NOW}
    assert views.counted({"devices": {}}, "at") is None and views.counted(None, "at") is None
    assert [views.seconds(d) for d in ("2m0s", "1h0m0s", "90s", "15m", "", None, "1.5s", "0s")] == [
        120, 3600, 90, 900, None, None, None, None]
    assert views.epoch("2026-11-26T09:58:00Z") == 1795687080 and views.epoch("soon") is None


def test_a_machine_whose_row_a_newer_morzer_wrote_says_update_the_manager():
    net = network()
    del net.observed.rows["home"]
    net.observed.newer = {"home": "0.21.0"}
    home = next(m for m in views.machines(net) if m.name == "home")
    assert (home.newer, home.seen, home.down) == ("0.21.0", None, True)
    assert home.health == "its fleet row comes from a newer morzer than the manager's (0.21.0): update the manager"
    assert (home.document, home.document_state) == (overview.OLDER, "bad")
    assert overview.document(0, None, "0.21.0") == ("none published", "ok"), "nothing sent, nothing refused"


def test_a_machine_in_one_copy_alone_is_listed_with_which():
    """One added to the draft is listed, not live; one the draft dropped
    stays listed, live and removed, until a publish takes it out."""
    draft = ROSTER.replace('[[relay]]\nname = "r3"\n', '[[relay]]\nname = "r4"\n')
    by = {m.name: m for m in views.machines(network(draft))}
    assert by["r4"].live is False and by["r3"].live is True and len(by) == 7
    assert by["r3"].removed and not by["r4"].removed and not by["r1"].removed, "removed: live, not in the draft"


def test_a_document_applied_refused_or_waited_for():
    sync = lambda **kw: {"enabled": True, "applied": None, "refused": None, "fetch": "ok", "pending": [], **kw}
    doc = lambda serial: {"serial": serial, "at": None, "step": "check", "class": None, "names": []}
    assert overview.document(0, None) == ("none published", "ok")
    assert overview.document(3, None) == ("not following the manager", "bad")
    # A refusal older than an apply is past.
    assert overview.document(5, sync(applied=doc(5), refused=doc(4))) == ("applied 5", "ok")
    assert overview.document(5, sync(applied=doc(4), refused=doc(5))) == ("REFUSED 5 check", "bad")
    assert overview.document(5, sync(applied=doc(4), pending=["x"])) == ("pending 5", "pending")
    # current is morzer's "the newest is the one applied already": well, as ok is; any other outcome is said.
    assert overview.document(5, sync(applied=doc(4), fetch="current")) == ("pending 5", "pending")
    assert overview.document(5, sync(applied=doc(4), fetch="unreachable")) == ("pending 5, last fetch unreachable",
                                                                            "pending")
    assert overview.document(5, sync(applied=doc(5), pending=["x"])) == ("applied 5; for the update: x", "ok")


def test_a_row_written_mid_update_reads_as_that_until_the_next_row_and_down_past_it():
    """morzer journals an operation as running from its start, and its row
    gives the start as at while it runs, its end once it finished."""
    row = lambda kind="update", outcome="running", at="2026-11-26T09:50:00Z", **kw: {
        "age": "1m0s ago", "stale": False, "services": None, "running": None, "problem": "cannot count its services",
        "published_at": "2026-11-26T10:00:00Z", "operation": {"kind": kind, "outcome": outcome, "at": at}, **kw}
    assert overview.health(row()) == ("not checked, row 1m ago", False, "update"), "10 min into an update"
    assert overview.health(row("config", "succeeded", "2026-11-26T09:57:00Z", services=5, running=3, problem="")) == (
        "3/5 up, row 1m ago", False, "config"), "3 min after a document's change"
    assert overview.health(row(at="2026-11-26T09:20:00Z"))[1:] == (True, None), "running for 40 min: a run that died"
    assert overview.health(row(at="2026-11-26T09:20:00Z"), ceiling=3600)[1:] == (False, "update"), "under an hour set"
    assert overview.health(row(outcome="succeeded", at="2026-11-26T09:54:00Z"))[1:] == (True, None), "6 min after"
    for outcome in ("failed", "compensated", "interrupted", "requires-manual-intervention"):
        assert overview.health(row(outcome=outcome, at="2026-11-26T09:59:00Z"))[1:] == (True, None), outcome
    assert overview.health(row("backup", at="2026-11-26T09:59:00Z"))[1:] == (True, None), "a backup recreates nothing"
    assert overview.health(row(stale=True))[1:] == (True, None), "a stale row is down whatever it was doing"
    assert overview.health(row(services=5, running=5, problem="")) == ("5/5 up, row 1m ago", False, None), "well: no busy"
    assert overview.health({**row(), "operation": None})[1:] == (True, None)


def test_a_machine_and_its_cdn_mid_update_wait_for_its_next_row():
    net = network()
    net.observed.rows["a"].update(services=None, running=None, problem="cannot count its services",
                                  operation={"kind": "update", "outcome": "running", "at": "2026-11-26T09:55:00Z"})
    a = next(m for m in views.machines(net) if m.name == "a")
    assert (a.health, a.down, a.busy) == ("not checked, row 12m ago", False, "update")
    net.observed.rows["a"]["operation"]["at"] = "2026-11-26T09:43:00Z"
    assert not next(m for m in views.machines(net) if m.name == "a").down, "15 min in, under the default 30"
    net.settings.update_minutes = 10
    assert next(m for m in views.machines(net) if m.name == "a").down, "past the 10 min set"
    assert next(c for c in views.cdns(net) if c.of == "a").state == "down"
    net.settings.update_minutes, net.observed.rows["a"]["operation"]["at"] = 30, "2026-11-26T09:55:00Z"
    cdn = next(c for c in views.cdns(net) if c.of == "a")
    assert (cdn.state, cdn.why, cdn.attention) == ("unchecked", "waits for a's update to settle", False)
    net.observed.rows["a"]["operation"]["outcome"] = "failed"
    a = next(m for m in views.machines(net) if m.name == "a")
    assert (a.down, a.busy) == (True, None)
    assert next(c for c in views.cdns(net) if c.of == "a").state == "down"


def test_the_topology_names_entries_never_a_key_or_a_path():
    t = views.topology(network())
    assert t.groups == ["a", "b"]
    assert t.servers[0].model_dump() == {"name": "a", "group": "a", "facts": True, "domain": "a.example.net", "port": 443,
                                         "serves": ["reality", "xhttp"], "burnt": False,
                                         "cdns": [{"id": "cdn_47441760", "name": None, "kind": "site",
                                                   "hosts": ["cdn.example.net"], "paused": False}],
                                         "exit": "\U0001F1E9\U0001F1EA 203.0.113.7",
                                         "exit_score": {"risk": 66, "type": "Hosting", "proxy": None, "vpn": True,
                                                        "hosting": None},
                                         "exit_check": None, "exit_ipapi": None, "exit_ip": "203.0.113.7", "exit_kept": None,
                                         "upstreams": {"upstream-0": {"alive": True, "delay_ms": 120},
                                                       "upstream-b1": {"alive": False, "delay_ms": None}},
                                         "upstream_mode": None}
    r1, r2, r3 = t.relays
    assert (r1.entry_host, r1.site, r1.off, r1.via, r1.burnt) == ("203.0.113.5", "r1.example.net", ["reality"], [], False)
    assert r1.entries == ["reality", "xhttp", "mkcp 8447", "hy2 443"]
    assert [(c.id, c.kind, c.hosts) for c in r1.cdns] == [(None, "site", ["c.example.net"]),
                                                         (None, "door", ["o.example.net"])], "unclaimed, as reported"
    assert [x.model_dump() for x in r1.links] == [
        {"group": "a", "state": "live", "servers": {"a.example.net": True, "a2.example.net": False},
         "ms": {"a.example.net": 41}, "devices": 3, "list_age": 42},
        {"group": "b", "state": "absent", "servers": {}, "ms": {}, "devices": None, "list_age": None}]
    assert (r2.facts, r2.via, r2.via_link, r2.spare, r2.standing_in_for) == (False, ["r1"], "reality", True, "r9")
    assert r3.entry_host is None and [x.state for x in r3.links] == ["absent", "absent"]
    assert (t.canaries, t.clients, t.pools) == ({"c1": ["r1"]}, {"home": "phone@a"}, {"p": ["phone@a", "203.0.113.5"]})
    # Each group's devices as the roster has them, where r1's list for a counts its canaries too.
    assert t.devices == {g.name: len(g.devices) for g in network().live.roster.group} and t.devices["a"] < 3
    out = t.model_dump_json()
    assert not any(s in out for s in ("secretpath", "tok", '"K"', '"P"', '"S"', "0123abcd"))
    assert not t.draft
    # Nothing published yet: the draft's machines, taken over or added, said so.
    net = network()
    net.live = Copy()
    t = views.topology(net)
    assert t.draft and t.groups == ["a", "b"] and [r.name for r in t.relays] == ["r1", "r2", "r3"]


def test_each_group_a_relay_serves_has_a_state_of_its_own():
    """Live while one of the group's servers serves the relay its list; one
    group down says nothing of the relay or its other groups."""
    net = loads(ROSTER)
    r1 = net.find("r1")
    f = {"groups": {"a": {"state": "down", "servers": {"a.example.net": False}, "devices": 3},
                    "b": {"state": "refused", "servers": {"b.example.net": True}}, "c": {"state": "live"}}}
    said = lambda links: [(x.group, x.state, x.servers) for x in links]
    assert said(views.links(net, r1, f)) == [("a", "down", {"a.example.net": False}), ("b", "refused", {"b.example.net": True})]
    assert said(views.links(net, r1, {"groups": {"b": {"state": "starting"}}})) == [("a", "absent", {}), ("b", "starting", {})]
    narrowed = loads(ROSTER.replace('via = ["r1"]\n', "").replace('name = "r1"\n', 'name = "r1"\ngroups = ["b"]\n'))
    assert said(views.links(narrowed, narrowed.find("r1"), f)) == [("b", "refused", {"b.example.net": True})]


def test_a_pool_takes_the_hosts_the_facts_name_and_the_cdns():
    hosts = [(h.host, h.kind, h.of, h.groups, h.hosts) for h in views.pool_hosts(network())]
    assert hosts == [("203.0.113.5", "relay", "r1", ["a", "b"], ["203.0.113.5"]),
                     ("c.example.net", "cdn", "r1", ["a", "b"], ["c.example.net"]),
                     ("o.example.net", "cdn", "r1", ["a", "b"], ["o.example.net"]),
                     ("cdn_47441760", "cdn", "a", ["a"], ["cdn.example.net"])], \
        "r2 and r3 have no facts, so no host; an origin's path is left off; a CDN by its id"


def test_a_relay_burnt_for_a_pool_says_which_and_its_spare_where_it_stands_in():
    net = network()
    net.observed.health = {"r1": {**HEALTH["r1"], "pools": {"p": {"fails": 3, "at": NOW}, "q": {"fails": 1, "at": NOW}}}}
    net.observed.stands, net.observed.hidden = {"r2": "r1"}, {"r1": ["p"]}
    t = views.topology(net)
    assert (t.relays[0].burnt, t.relays[0].burnt_for) == (False, ["p"])
    assert (t.relays[1].standing_in_for, t.relays[1].standing_in_pools) == ("r1", ["p"])
    assert {h.host: h.held for h in views.pool_hosts(net)}["203.0.113.5"] == ["p"]
    # Burnt for every canary, it is burnt, and no pool's alone.
    net.observed.health["r1"]["fails"] = 3
    assert views.topology(net).relays[0].burnt_for == []
