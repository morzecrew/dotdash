"""The CDNs as named resources (roster.Cdn, core.cdns): what a roster from
before 0.28 migrates to, which renders as it did; what the manager then
tells devices of a relay's CDNs (claimed, unclaimed, new, paused); the
servers' cdn_names, gated at 0.28; and the routes."""

import json
import tomllib
from pathlib import Path

import pytest
from test_api import PASS, started
from test_render import fixed_state

from dotdash_manager import Refused
from dotdash_manager.app import apply
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Observed
from dotdash_manager.core import cdns, health
from dotdash_manager.core.render import render
from dotdash_manager.core.roster import Network, loads

# BEFORE: a roster of 0.27, with each thing a CDN now holds: server
# cdn_hosts, relay cdn_names (one per kind, one with a name cdn_names
# refuses, one for a host no relay reports, one two relays report, one a
# case apart from another), a relay's off=cdn:<host>, cdn_extra, pools.
BEFORE = """
subscription = true
cdn_extra = { "c.example.net" = { uplinkHTTPMethod = "GET" }, "u.example.net" = { a = 1 } }
pools = { p = ["laptop", "c.example.net", "u.example.net", "s.example.net"] }
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[server]]
name = "a1"
group = "a"
id = "inst_A1"
key = "RWa"
cdn_hosts = ["s.example.net", "s2.example.net"]
[[relay]]
name = "r1"
id = "inst_R1"
key = "RWr"
off = ["cdn:c.example.net", "cdn:u.example.net"]
cdn_names = { "c.example.net" = "edge a", "o.example.net" = "door/a", "x.example.net" = "gone", "shared.example.net" = "both" }
[[relay]]
name = "r2"
id = "inst_R2"
key = "RWs"
cdn_names = { "w.example.net" = "Edge A" }
[[canary]]
name = "c1"
watches = "r1"
[[canary]]
name = "c2"
watches = "a1"
"""
HEAD = ["relay/1", "r1", "0123456789abcdef", "203.0.113.5", "r1.example.net", "P", "S", "E"]
R1 = {"entry_host": "203.0.113.5", "site": "r1.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
      "own_site": {"xhttp_path": "x"}, "cdn_hosts": ["c.example.net", "u.example.net", "shared.example.net"],
      "cdn_path": "cp1", "origin_host": "o.example.net/e/tok/s/", "name": "r1", "nonce": "0123456789abcdef",
      "line": [*HEAD, "xhttp=x", "cdn=c.example.net,u.example.net,shared.example.net", "cdnpath=cp1",
               "origin=o.example.net/e/tok/s/"]}
R2 = {"entry_host": "198.51.100.9", "site": "r2.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
      "cdn_hosts": ["w.example.net", "shared.example.net"], "cdn_path": "cp2", "name": "r2", "nonce": "fedcba9876543210"}
# c2's id in a, beside test_render's.
IDS = {"canary-c2@a": "00000007-0000-4000-8000-000000000007"}
# END BEFORE
# What the manager of 0.27 rendered of BEFORE, made by it once (render(BEFORE,
# fixed(), facts(), off={"r1": {"mkcp"}})): the first render after the
# migration must match it, less the relays parameter, which went after 0.43.
GOLDEN = Path(__file__).parent / "fixtures" / "render-cdns-before.json"


def fixed(net: Network) -> dict:
    st = fixed_state(net)
    return {**st, "ids": {**st["ids"], **IDS}}


def facts(st: dict) -> dict:
    from test_render import server
    return {"a1": server(st, "a", "a1.example.net"), "r1": R1, "r2": R2}


def migrated(f: dict | None = None) -> Network:
    """BEFORE, migrated as Aggregate.load does: by the facts kept."""
    return Network.model_validate(cdns.upgrade(tomllib.loads(BEFORE), {"r1": R1, "r2": R2} if f is None else f))


def test_a_roster_of_027_migrates_to_cdns_and_renders_as_it_did():
    net = migrated()
    got = {i: (c.name, c.kind, c.of, [(h.host, h.path, h.extra) for h in c.hosts], c.paused) for i, c in net.cdns.items()}
    assert sorted(got.values(), key=str) == sorted([
        (None, "site", "a1", [("s.example.net", None, None)], False),
        (None, "site", "a1", [("s2.example.net", None, None)], False),
        # Its extra and its pause go with it; a door's path stays the relay's.
        ("edge a", "site", "r1", [("c.example.net", None, {"uplinkHTTPMethod": "GET"})], True),
        # Unnamed too: every host a relay reports, so a relay of 0.28 keeps its cdn_hosts.
        (None, "site", "r1", [("u.example.net", None, {"a": 1})], True),
        ("door-a", "door", "r1", [("o.example.net", None, None)], False),
        ("Edge A 2", "site", "r2", [("w.example.net", None, None)], False)], key=str), \
        "x is reported by no relay and shared by two: their names go"
    assert got[cdns.made_id("r1", "c.example.net")][0] == "edge a", "the same id in the draft and live"
    assert (net.cdn_extra, net.find("r1").off) == ({}, []), "each host's extra and pause go to its CDN"
    c, u, s = (cdns.made_id(m, h) for m, h in (("r1", "c.example.net"), ("r1", "u.example.net"), ("a1", "s.example.net")))
    assert net.pools == {"p": ["laptop@a", c, u, s]}
    st = fixed(net)
    docs, _ = render(net, st, facts(st), off={"r1": {"mkcp"}})
    assert json.dumps(docs, indent=1, sort_keys=True) + "\n" == GOLDEN.read_text(), "the first render is as before"
    assert loads(BEFORE).cdns.keys() == {cdns.made_id("a1", h) for h in ("s.example.net", "s2.example.net")}, \
        "with no facts (a roster file), a relay's names go: their kind is unknown"
    # And again: a roster of 0.28 comes back as it was, a host reported since left out, for the operator to name.
    later = {**R1, "cdn_hosts": [*R1["cdn_hosts"], "later.example.net"]}
    assert Network.model_validate(cdns.upgrade(net.model_dump(), {"r1": later})) == net


@pytest.mark.parametrize(("door", "edges"), [
    ({"port": 8880, "from": ["192.0.2.1", "2001:db8::/32"]}, ["192.0.2.1", "2001:db8::/32"]),
    ({"port": 8880, "from": "any"}, "any"),
    ({"port": 8880, "from": []}, None),
    ({"port": 8880, "from": ["192.0.2.1", "nope"]}, None),
])
def test_the_upgrade_seeds_a_doors_edges_from_its_relays_facts(door, edges):
    net = migrated({"r1": {**R1, "door": door}, "r2": R2})
    assert net.cdns[cdns.made_id("r1", "o.example.net")].edges == edges


def test_a_relay_of_028_takes_its_sni_names_and_its_doors_edges_from_its_cdns(net):
    st, door, w = fixed(net), cdns.made_id("r1", "o.example.net"), cdns.made_id("r2", "w.example.net")
    f = facts(st)
    rows = lambda v: {"r1": {"version": v}, "r2": {"version": v}}
    assert apply.takes_relay_cdns(net, rows("0.27.9")) == set() == apply.takes_relay_cdns(net, {})
    assert apply.takes_relay_cdns(net, rows("0.28.0")) == {"r1", "r2"}
    p = render(net, st, f)[0]["r1"]["parameters"]
    assert not {"cdn_hosts", "http_origin_from", "http_origin_host"} & p.keys(), "an older relay keeps its own"
    docs = render(net, st, f, relay_cdns={"r1", "r2"}, relay_fronts={"r1", "r2"})[0]
    assert apply.takes_relay_fronts(net, rows("0.28.9")) == set() and apply.takes_relay_fronts(net, rows("0.29.0"))
    assert "http_origin_host" not in render(net, st, f, relay_cdns={"r1"})[0]["r1"]["parameters"], "0.28 refuses it"
    # Its HTTPS CDNs' hosts, a paused one's too, and no host it reports that no CDN holds (shared).
    assert (docs["r1"]["parameters"]["cdn_hosts"], docs["r2"]["parameters"]["cdn_hosts"]) == (
        "c.example.net,u.example.net", "w.example.net")
    assert "http_origin_from" not in docs["r1"]["parameters"], "no door CDN has edges: the relay's own stays"
    # Its door CDNs' hosts, the path the relay reports kept where the roster has none; a host taken out leaves.
    assert (docs["r1"]["parameters"]["http_origin_host"], docs["r2"]["parameters"]["http_origin_host"]) == (
        "o.example.net/e/tok/s/", "none")
    gone = edited(net, lambda r: r["cdns"].pop(door))
    assert render(gone, st, f, relay_fronts={"r1"})[0]["r1"]["parameters"]["http_origin_host"] == "none"
    assert docs["r1"]["parameters"]["cdn_only"] == "false"
    bare = edited(net, lambda r: r["cdns"].pop(w))
    assert render(bare, st, f, relay_cdns={"r2"})[0]["r2"]["parameters"]["cdn_hosts"] == "none"
    # Its doors' edges, each once.
    two = edited(net, lambda r: [r["cdns"][door].update(edges=["192.0.2.1", "198.51.100.0/24"]), r["cdns"].update(
        cdn_0000d00b={"kind": "door", "of": "r1", "hosts": [], "edges": ["198.51.100.0/24", "2001:db8::/32"]})])
    assert render(two, st, f, relay_cdns={"r1"})[0]["r1"]["parameters"]["http_origin_from"] == \
        "192.0.2.1,198.51.100.0/24,2001:db8::/32"
    assert "http_origin_from" not in render(two, st, f)[0]["r1"]["parameters"]
    # any wins.
    anyone = edited(two, lambda r: r["cdns"]["cdn_0000d00b"].update(edges="any"))
    assert render(anyone, st, f, relay_cdns={"r1"})[0]["r1"]["parameters"]["http_origin_from"] == "any"


def test_a_host_a_relay_of_028_reports_that_no_cdn_holds_is_said_before_publish_drops_it(net):
    f = facts(fixed(net))
    assert "r1" not in cdns.warnings(net, f)
    assert cdns.warnings(net, f, {"r1"})["r1"] == [
        "the next Publish drops shared.example.net from r1's accepted names unless you make it a CDN"]
    gone = edited(net, lambda r: r["cdns"].pop(cdns.made_id("r1", "o.example.net")))
    assert not any("door's" in w for w in cdns.warnings(gone, f, {"r1"})["r1"]), "0.28 keeps its own"
    assert cdns.warnings(gone, f, {"r1"}, {"r1"})["r1"][-1] == \
        "the next Publish drops o.example.net from r1's door's names unless you make it a CDN"


def test_apply_shows_a_doors_hosts_without_their_gateway_paths():
    said = apply.diff({"parameters": {"http_origin_host": "a.example.net/e/tok/"}},
                      {"parameters": {"http_origin_host": "a.example.net/e/tok/,b.example.net"}})
    assert [c.summary for c in said] == ["a.example.net → a.example.net,b.example.net"]


def test_the_aggregate_migrates_both_copies_by_the_facts_kept():
    old = tomllib.loads(BEFORE)
    data = {"draft": {"roster": old}, "live": {"roster": tomllib.loads(BEFORE)},
            "observed": {"facts": {"r1": {"id": "inst_R1", "at": 1, "facts": R1}, "r2": {"id": "inst_R2", "at": 1,
                                                                                          "facts": R2}}}}
    net = Aggregate.load(data)
    assert net.draft.roster == net.live.roster == migrated() and len(net.live.roster.cdns) == 6


@pytest.fixture
def net() -> Network:
    return migrated()


def line(docs: dict, relay: str) -> str:
    return next(x for x in docs["a1"]["secrets"]["relays"].splitlines() if x.split()[1] == relay)


def flags(docs: dict, relay: str) -> str:
    return next((x for x in docs["a1"]["parameters"].get("relay_flags", "").splitlines() if x.split()[0] == relay), "")


def edited(net: Network, edit) -> Network:
    r = net.model_dump()
    edit(r)
    cdns.normalize(r)
    return Network.model_validate(r)


def test_unclaimed_hosts_go_as_the_relay_says_and_a_cdn_is_its_own_alone(net):
    st = fixed(net)
    docs, _ = render(net, st, facts(st))
    assert line(docs, "r1").endswith(" xhttp=x cdn=c.example.net,u.example.net,shared.example.net cdnpath=cp1 "
                                     "origin=o.example.net/e/tok/s/")
    # w moved to r1: r2 reports it, but a CDN of r1 holds it, so r2's line drops it.
    moved = edited(net, lambda r: r["cdns"][cdns.made_id("r2", "w.example.net")].update(of="r1"))
    docs, _ = render(moved, st, facts(st))
    assert " cdn=c.example.net,u.example.net,shared.example.net,w.example.net " in line(docs, "r1")
    assert " cdn=shared.example.net " in line(docs, "r2")


def test_a_host_new_to_the_relay_waits_for_its_cdn_path_then_goes_off_until_a_canary_reads_it(net):
    st, i = fixed(net), cdns.made_id("r1", "c.example.net")
    grown = edited(net, lambda r: r["cdns"][i]["hosts"].append({"host": "n.example.net"}))
    f = facts(st)
    assert cdns.trial(grown, f, {}) == {"r1": {"n.example.net"}}
    assert cdns.trial(grown, f, {"r1": {"cdn_ok": ["n.example.net"]}}) == {}
    docs, _ = render(grown, st, f, off=cdns.trial(grown, f, {}) and {"r1": {"cdn:n.example.net"}})
    assert ",n.example.net cdnpath=cp1" in line(docs, "r1") and "cdn:n.example.net" in flags(docs, "r1")
    # A relay reporting no CDN path: a new host goes nowhere, and is said.
    bare = {**f, "r1": {k: v for k, v in R1.items() if k != "cdn_path"}}
    bare["r1"]["line"] = [w for w in R1["line"] if not w.startswith("cdnpath=")]
    assert cdns.trial(grown, bare, {}) == {} and "n.example.net" not in line(render(grown, st, bare)[0], "r1")
    assert any("n.example.net waits for r1's CDN path" in w for w in cdns.warnings(grown, bare)[i])
    # A canary reading it through, while its line names it, takes it out of trial for good.
    probe = {"checked_at": 9, "internet": True, "targets": {"r1@a": {
        "server": "r1.example.net", "address": "203.0.113.5", "paths": {"reality": True}, "cdn": {"n.example.net": True}}}}
    h: dict = {}
    health.judge(grown, {**f, "c1": probe}, h, now=10)
    assert h["r1"]["cdn_ok"] == ["n.example.net"]
    probe["targets"]["r1@a"]["cdn"] = {}
    health.judge(grown, {**f, "c1": {**probe, "checked_at": 10}}, h, now=11)
    assert h["r1"]["cdn_ok"] == ["n.example.net"], "kept while the line names it"


def test_a_paused_cdn_goes_off_devices_links(net):
    st = fixed(net)
    door, site = cdns.made_id("r1", "o.example.net"), cdns.made_id("a1", "s.example.net")
    paused = edited(net, lambda r: [r["cdns"][door].update(paused=True), r["cdns"][site].update(paused=True)])
    docs, _ = render(paused, st, facts(st))
    assert "cdn:o.example.net" in flags(docs, "r1") and "cdn:c.example.net" in flags(docs, "r1")
    assert docs["a1"]["parameters"]["cdn_hosts"] == "s2.example.net", "a paused server CDN is left out"
    assert "s.example.net" not in docs["a1"]["parameters"]["pools"].split(), "of its pools too"
    # Resumed, c's pause goes, and an off=cdn: for a host the roster's CDN holds becomes its pause.
    resumed = edited(net, lambda r: r["cdns"][cdns.made_id("r1", "c.example.net")].update(paused=False))
    assert "cdn:c.example.net" not in flags(render(resumed, st, facts(st))[0], "r1")
    back = edited(resumed, lambda r: r["relay"][0]["off"].append("cdn:c.example.net"))
    assert back.cdns[cdns.made_id("r1", "c.example.net")].paused and back.find("r1").off == []


def test_a_pool_takes_a_cdn_as_its_hosts(net):
    st, i = fixed(net), cdns.made_id("r1", "c.example.net")
    grown = edited(net, lambda r: r["cdns"][i]["hosts"].append({"host": "n.example.net"}))
    pools = render(grown, st, facts(st))[0]["a1"]["parameters"]["pools"]
    assert " c.example.net n.example.net " in pools
    gone = edited(grown, lambda r: [r["cdns"].pop(i), r["pools"].update(p=[m for m in r["pools"]["p"] if m != i])])
    assert "c.example.net" not in render(gone, st, facts(st))[0]["a1"]["parameters"]["pools"]


def test_cdn_names_go_to_servers_of_028_alone(net):
    st = fixed(net)
    docs, _ = render(net, st, facts(st))
    assert "cdn_names" not in docs["a1"]["parameters"]
    docs, _ = render(net, st, facts(st), cdn_named={"a1"})
    assert docs["a1"]["parameters"]["cdn_names"] == "c.example.net edge a\no.example.net door-a\nw.example.net Edge A 2"
    rows = {"a1": {"version": "0.27.9"}}
    assert apply.takes_cdn_names(net, rows) == set()
    assert apply.takes_cdn_names(net, {"a1": {"version": "0.28.0"}}) == {"a1"}


def test_a_servers_cdns_are_checked_where_its_facts_carry_a_cdn_path(net):
    st = fixed(net)
    f = facts(st)
    canary = lambda docs: next(x for x in docs["c2"]["secrets"]["targets"].splitlines() if " a1@a " in x)
    assert "cdn=" not in canary(render(net, st, f)[0]), "a server before 0.28 reports none"
    f["a1"] = {**f["a1"], "cdn_path": "sp"}
    assert " cdn=s.example.net,s2.example.net cdnpath=sp" in canary(render(net, st, f)[0])


def network(net: Network, st: dict, f: dict | None = None, rows: dict | None = None) -> Aggregate:
    return Aggregate(live=Copy(roster=net, **{k: st[k] for k in ("keys", "ids", "passwords")}),
                     draft=Copy(roster=net, **{k: st[k] for k in ("keys", "ids", "passwords")}),
                     observed=Observed(facts={n: Kept(id=f"inst_{n.upper()}", at=1, facts=v)
                                              for n, v in (f or facts(st)).items()}, rows=rows or {}))


def test_a_doors_path_is_secret_in_the_publish_preview_and_deployments(net):
    """Their changes are diff's: a relay's line, changed, says so alone; a
    canary's targets, a secret, by its fingerprint."""
    st, door = fixed(net), cdns.made_id("r1", "o.example.net")
    before = render(net, st, facts(st))[0]
    after = render(edited(net, lambda r: r["cdns"][door]["hosts"][0].update(path="e/new-tok")), st, facts(st))[0]
    assert "origin=o.example.net/e/new-tok" in after["a1"]["secrets"]["relays"]
    changes = {n: [(c.name, c.item, c.summary) for c in apply.diff(before[n], after[n])] for n in before}
    assert changes["a1"] == [("relays", "r1", "changed")]
    assert [(n, i) for n, i, _ in changes["c1"]] == [("targets", None)] and "tok" not in repr(changes)


def test_the_cdn_routes(tmp_path):
    # u reported since the upgrade, so no CDN holds it.
    net = migrated({"r1": {**R1, "cdn_hosts": ["c.example.net", "shared.example.net"]}, "r2": R2})
    st = fixed(net)
    agg = network(net, st)
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        c.app.state.vault.network = agg
        listed = c.get("/api/cdns").json()
        assert {x["name"] for x in listed} == {None, "edge a", "door-a", "Edge A 2"} and len(listed) == 5
        # Not checked asks the operator where they can fix why: a canary to watch r2, a1 updated; not while it waits.
        assert {(x["name"], x["of"]): (x["state"], x["attention"]) for x in listed} == {
            (None, "a1"): ("unchecked", True), ("door-a", "r1"): ("unchecked", False),
            ("edge a", "r1"): ("paused", False), ("Edge A 2", "r2"): ("unchecked", True)}
        door = next(x for x in listed if x["name"] == "door-a")
        assert (door["kind"], door["of"], door["of_kind"], door["hosts"][0]["path"]) == ("door", "r1", "relay", False)
        assert c.get("/api/cdns/unclaimed").json() == [
            {"host": "u.example.net", "kind": "site", "of": "r1"}, {"host": "shared.example.net", "kind": "site", "of": "r1"},
            {"host": "shared.example.net", "kind": "site", "of": "r2"}]
        r = c.post("/api/cdns", json={"name": "edge b", "kind": "site", "of": "r1", "hosts": [{"host": "u.example.net"}]})
        assert r.status_code == 201 and r.json()["name"] == "edge b" and r.json()["state"] == "paused"
        i = r.json()["id"]
        held = agg.draft.roster.cdns[i]
        assert held.hosts[0].extra == {"a": 1} and agg.draft.roster.cdn_extra == {}, "the host's extra goes with it"
        assert i in agg.draft.roster.pools["p"] and "cdn:u.example.net" not in agg.draft.roster.find("r1").off
        assert held.paused, "and its pause"
        r = c.post("/api/cdns", json={"name": "EDGE B", "kind": "site", "of": "r2", "hosts": [{"host": "z.example.net"}]})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid")
        r = c.post("/api/cdns", json={"kind": "door", "of": "a1", "hosts": [{"host": "z.example.net"}]})
        assert r.status_code == 422, "a door is a relay's"
        # A door's path: kept when an edit leaves it out, never read back.
        d = door["id"]
        c.patch(f"/api/cdns/{d}", json={"hosts": [{"host": "o.example.net", "path": "e/k1"}]})
        r = c.patch(f"/api/cdns/{d}", json={"name": "door b", "hosts": [{"host": "o.example.net"}], "line": 60})
        assert (r.json()["name"], r.json()["line"], r.json()["own_line"], r.json()["hosts"][0]["path"]) == (
            "door b", 60, 60, True) and "e/k1" not in r.text
        assert agg.draft.roster.cdns[d].hosts[0].path == "e/k1" and agg.settings.cdn_lines == {d: 60}
        assert c.patch(f"/api/cdns/{d}", json={"line": None}).json()["own_line"] is None
        assert c.post(f"/api/cdns/{d}/pause").json()["state"] == "paused"
        assert c.post(f"/api/cdns/{d}/resume").json()["paused"] is False
        r = c.post(f"/api/cdns/{i}/move", json={"of": "r2"})
        assert r.json()["of"] == "r2" and r.json()["pools"] == ["p"]
        assert c.post(f"/api/cdns/{i}/move", json={"of": "c1"}).status_code == 422
        assert c.get(f"/api/cdns/{d}/history").json()["series"] == {}
        r = c.get(f"/api/cdns/{d}/checklist")
        assert r.json()["xhttp_settings"] and json.loads(r.json()["xhttp_settings"])["path"] == "/cp1"
        assert r.json()["cdn_check"] == "sudo morzer task run cdn-check --output"
        r = c.get(f"/api/cdns/{i}/checklist").json()
        assert (r["origin"], r["domain"]) == (None, None), "no own_site: a borrowed site, a neighbour's"
        assert c.delete(f"/api/cdns/{i}").status_code == 204
        assert i not in agg.draft.roster.cdns and agg.draft.roster.pools["p"] == ["laptop@a", cdns.made_id(
            "r1", "c.example.net"), cdns.made_id("a1", "s.example.net")], "out of its pools"
        assert c.get(f"/api/cdns/{i}").status_code == 404
        assert c.get("/api/cdns/nope").status_code == 422


def test_a_doors_edges_are_set_in_the_draft_and_its_door_read_with_any_session(tmp_path, net):
    from test_alerts import row

    st, d, site = fixed(net), cdns.made_id("r1", "o.example.net"), cdns.made_id("r1", "c.example.net")
    f = {**facts(st), "r1": {**R1, "door": {"port": 8880, "from": ["192.0.2.1"]}}}
    agg = network(net, st, f, rows={"r1": {**row(), "version": "0.28.0"}})
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        c.app.state.vault.network = agg
        got = c.get(f"/api/cdns/{d}").json()
        assert (got["door"], got["edges"], got["managed"], got["edges_next"]) == (
            {"port": 8880, "from": ["192.0.2.1"]}, None, True, None), "none set: the relay's own stays"
        got = c.patch(f"/api/cdns/{d}", json={"edges": ["198.51.100.0/24", "2001:db8::/32"]}).json()
        assert (got["edges"], got["edges_next"]) == (["198.51.100.0/24", "2001:db8::/32"],) * 2
        assert c.patch(f"/api/cdns/{d}", json={"edges": ["192.0.2.1"]}).json()["edges_next"] is None, "as it answers"
        for bad in (["192.0.2.0/255.255.255.0"], [], ["fe80::1%eth0"]):
            assert c.patch(f"/api/cdns/{d}", json={"edges": bad}).status_code == 422, bad
        assert c.patch(f"/api/cdns/{site}", json={"edges": "any"}).status_code == 422, "a door's alone"
        # The Publish preview shows both as parameters, whole: hosts and addresses.
        changes = {ch.name: ch.summary for m in apply.preview(agg)[0].machines if m.name == "r1" for ch in m.changes}
        assert (changes["cdn_hosts"], changes["http_origin_from"]) == ("c.example.net,u.example.net", "192.0.2.1")
        assert c.patch(f"/api/cdns/{d}", json={"edges": None}).json()["edges"] is None


@pytest.mark.parametrize(("cdns_toml", "said"), [
    ('[cdns.cdn_0000000a]\nkind = "door"\nof = "a1"\nhosts = [{ host = "d.example.net" }]\n',
     "an unnamed CDN of a1 is in front of 'a1', which is no relay here"),
    ('[cdns.cdn_0000000a]\nkind = "site"\nof = "r1"\nhosts = [{ host = "n.example.net", path = "p" }]\n',
     "n.example.net has a path, which only a door's names take"),
    ('[cdns.cdn_0000000a]\nkind = "site"\nof = "a1"\nhosts = [{ host = "n.example.net" }]\n'
     '[cdns.cdn_0000000b]\nname = "e"\nkind = "site"\nof = "r1"\nhosts = [{ host = "N.example.net" }]\n',
     "N.example.net is in front of a1 already: a host is one CDN's"),
    ('[cdns.cdn_0000000a]\nname = " e"\nkind = "site"\nof = "r1"\nhosts = [{ host = "e.example.net" }]\n',
     "not 1 to 32 letters"),
    ('[cdns.cdn_0000000a]\nkind = "site"\nof = "r1"\nhosts = [{ host = "e.example.net" }]\nedges = "any"\n',
     "has edge addresses, which only a door's relay answers"),
    ('[cdns.cdn_0000000a]\nkind = "door"\nof = "r1"\nedges = ["192.0.2.1", "192.0.2.0/255.255.255.0"]\n',
     "'192.0.2.0/255.255.255.0' is not an IP address or range"),
])
def test_the_roster_holds_each_host_in_one_cdn_in_front_of_what_can_have_it(cdns_toml, said):
    with pytest.raises(Refused, match=said):
        loads(BEFORE + cdns_toml)
