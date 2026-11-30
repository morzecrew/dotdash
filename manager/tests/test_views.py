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
                       "digest": "0123abcd", "list_age": 42}}}
FACTS = {"a": {"id": "inst_A", "at": NOW - 600, "facts": {"domain": "a.example.net", "https_port": 443, "cert_days": 9,
                                                            "exit": {"ipv4": "203.0.113.7", "flag": "\U0001F1E9\U0001F1EA"}}},
         "r1": {"id": "inst_R1", "at": NOW - 1200, "facts": R1},
         "c1": {"id": "inst_C1", "at": NOW - 1200, "facts": {"checked_at": NOW - 1800, "paths": {"reality": True},
                                                            "internet": True}}}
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
    assert (c1.groups, c1.watches, c1.document, c1.reading_at, c1.internet) == (["a"], "r1", "sync off", NOW - 1800, True)
    home = by["home"]
    assert (home.groups, home.document, home.document_state) == (["a"], "pending 2, last fetch unreachable", "pending")
    assert "9.9.9" not in str(views.machines(network())), "a row that doesn't verify says nothing"


def test_a_machine_in_one_copy_alone_is_listed_with_which():
    """One added to the draft is listed, not live; one the draft dropped
    stays listed, live, until a publish takes it out."""
    draft = ROSTER.replace('[[relay]]\nname = "r3"\n', '[[relay]]\nname = "r4"\n')
    by = {m.name: m for m in views.machines(network(draft))}
    assert by["r4"].live is False and by["r3"].live is True and len(by) == 7


def test_a_document_applied_refused_or_waited_for():
    sync = lambda **kw: {"enabled": True, "applied": None, "refused": None, "fetch": "ok", "pending": [], **kw}
    doc = lambda serial: {"serial": serial, "at": None, "step": "check", "class": None, "names": []}
    assert overview.document(0, None) == ("none published", "ok")
    assert overview.document(3, None) == ("not following the manager", "bad")
    # A refusal older than an apply is past.
    assert overview.document(5, sync(applied=doc(5), refused=doc(4))) == ("applied 5", "ok")
    assert overview.document(5, sync(applied=doc(4), refused=doc(5))) == ("REFUSED 5 check", "bad")
    assert overview.document(5, sync(applied=doc(4), pending=["x"])) == ("pending 5", "pending")
    assert overview.document(5, sync(applied=doc(5), pending=["x"])) == ("applied 5; for the update: x", "ok")


def test_the_topology_names_entries_never_a_key_or_a_path():
    t = views.topology(network())
    assert t.groups == ["a", "b"]
    assert t.servers[0].model_dump() == {"name": "a", "group": "a", "facts": True, "domain": "a.example.net", "port": 443,
                                         "serves": ["reality", "xhttp", "cdn cdn.example.net"], "burnt": False,
                                         "exit": "\U0001F1E9\U0001F1EA 203.0.113.7"}
    r1, r2, r3 = t.relays
    assert (r1.entry_host, r1.site, r1.off, r1.via, r1.burnt) == ("203.0.113.5", "r1.example.net", ["reality"], [], False)
    assert r1.entries == ["reality", "xhttp", "mkcp 8447", "hy2 443", "cdn c.example.net", "origin o.example.net"]
    assert [x.model_dump() for x in r1.links] == [
        {"group": "a", "state": "live", "servers": {"a.example.net": True, "a2.example.net": False}, "devices": 3,
         "list_age": 42},
        {"group": "b", "state": "absent", "servers": {}, "devices": None, "list_age": None}]
    assert (r2.facts, r2.via, r2.via_link, r2.spare, r2.standing_in_for) == (False, ["r1"], "reality", True, "r9")
    assert r3.entry_host is None and [x.state for x in r3.links] == ["absent", "absent"]
    assert (t.canaries, t.clients, t.pools) == ({"c1": "r1"}, {"home": "phone"}, {"p": ["phone", "203.0.113.5"]})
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


def test_a_pool_takes_the_hosts_the_facts_name_and_the_servers_cdn_hosts():
    hosts = [(h.host, h.kind, h.of, h.groups) for h in views.pool_hosts(network())]
    assert hosts == [("203.0.113.5", "relay", "r1", ["a", "b"]), ("c.example.net", "cdn", "r1", ["a", "b"]),
                     ("o.example.net", "cdn", "r1", ["a", "b"]), ("cdn.example.net", "cdn", "a", ["a"])], \
        "r2 and r3 have no facts, so no host; an origin's path is left off"
