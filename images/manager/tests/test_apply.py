import asyncio

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app import apply, draft
from dotdash_manager.app.aggregate import Aggregate, Copy, Settings
from dotdash_manager.app.apply import diff, fingerprint
from dotdash_manager.app.observe import Observer
from dotdash_manager.core.keys import public_key
from dotdash_manager.core.roster import loads
from forze.base.exceptions import CoreException
from test_observe import NOW, ROSTER, Fake, facts, unlocked

SUB = "subscription = true\n" + ROSTER
RECIPIENT = "age1" + "q" * 58


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


def network(draft: str = SUB) -> Aggregate:
    live = Copy(roster=loads(SUB))
    return Aggregate(authority=Authority(target="file:///t", key="k", identity="i"), live=live,
                     draft=Copy(roster=loads(draft), keys=live.keys, ids=live.ids),
                     settings=Settings(auto_apply=False, recovery=RECIPIENT))


def test_the_diff_shows_names_and_fingerprints_never_a_secret():
    old = {"parameters": {"subscription": "false", "relay_flags": "r1 standby", "name": "a"},
           "secrets": {"reality_key": "K1-hidden", "vless_clients": "id-1 phone\nid-2 laptop desktop",
                       "relays": "relay/1 r1 n1 198.51.100.1 s pk sid enc\nrelay/1 r2 n2 198.51.100.2 s pk sid enc"}}
    new = {"parameters": {"subscription": "true", "relay_flags": "r1 off=reality"},
           "secrets": {"reality_key": "K2-hidden", "vless_clients": "id-9 phone\nid-2 laptop\nid-3 tablet desktop",
                       "relays": "relay/1 r1 n1 198.51.100.9 s pk sid enc", "kcp_seed": "seed-hidden"},
           "unset": {"parameters": ["name"], "secrets": ["via"]}}
    changes = [(c.section, c.name, c.item, c.kind, c.summary) for c in diff(old, new)]
    assert changes == [
        ("parameters", "name", None, "removed", "unset"),
        ("parameters", "relay_flags", "r1", "changed", "r1 standby → r1 off=reality"),
        ("parameters", "subscription", None, "changed", "false → true"),
        ("secrets", "kcp_seed", None, "added", fingerprint("seed-hidden")),
        ("secrets", "reality_key", None, "changed", f"{fingerprint('K1-hidden')} → {fingerprint('K2-hidden')}"),
        ("secrets", "relays", "r1", "changed", "changed"),
        ("secrets", "relays", "r2", "removed", "removed"),
        ("secrets", "via", None, "removed", "unset"),
        ("secrets", "vless_clients", "laptop", "changed", "desktop off"),
        ("secrets", "vless_clients", "phone", "changed", "a new id"),
        ("secrets", "vless_clients", "tablet", "added", "added"),
    ]
    out = repr(changes)
    assert not [s for s in ("hidden", "id-", "198.51.100", "pk", "sid") if s in out]
    # Unset already, or left out of the new document, which keeps the machine's value.
    assert diff({"parameters": {"x": "1"}, "unset": {"secrets": ["via"]}}, {"unset": {"secrets": ["via"]}})[0].summary \
        == "no longer sent: the machine keeps its value"
    assert diff(new, new) == []


def observed(tmp_path, net: Aggregate):
    """The vault holding net after a round at NOW, its fake morzer, and an observer."""
    async def main():
        v, mz = await unlocked(tmp_path, net), Fake(facts(net))
        ob = Observer(v, mz, lambda: NOW)
        await ob.observe()
        return v, mz, ob
    return asyncio.run(main())


def stale(code, coro):
    with pytest.raises(CoreException) as e:
        asyncio.run(coro)
    assert e.value.code == code, e.value


def test_publish_sends_exactly_the_preview_and_makes_the_draft_live(tmp_path):
    v, mz, ob = observed(tmp_path, network(SUB.replace('["phone"]', '["phone", "tablet"]')))
    p, docs = apply.preview(v.network)
    assert [(m.name, m.state) for m in p.machines] == [("a1", "first"), ("r1", "first"), ("r2", "first"), ("c1", "first")]
    assert p.edited and p.blocked == [] and p.revision == 0
    assert {c.item for c in p.machines[0].changes if c.name == "vless_clients"} == {"phone", "tablet", "canary-c1"}

    stale("manager.stale", ob.publish(p.revision + 1, p.digest))
    stale("manager.stale", ob.publish(p.revision, "0" * 64))
    # An edit after the preview: a new revision.
    draft.add_device(v.network, "pad", None, False)
    stale("manager.stale", ob.publish(p.revision, p.digest))
    draft.revoke_devices(v.network, ["pad@a"])
    # New facts after the preview: r2 moved, so a1's relays change.
    p, _ = apply.preview(v.network)
    mz.facts["r2"]["entry_host"] = "203.0.113.9"
    asyncio.run(ob.observe())
    stale("manager.stale", ob.publish(p.revision, p.digest))
    assert mz.sent == [] and v.network.live != v.network.draft, "nothing went out"

    p, docs = apply.preview(v.network)
    sent = asyncio.run(ob.publish(p.revision, p.digest))
    assert [(s.name, s.serial, s.error) for s in sent] == [("a1", 101, None), ("r1", 102, None), ("r2", 103, None),
                                                           ("c1", 104, None)]
    assert [(n, doc) for n, doc, _ in mz.sent] == list(docs.items()) and "203.0.113.9" in docs["a1"]["secrets"]["relays"]
    net = v.network
    assert net.live == net.draft and "tablet@a" in net.live.ids
    assert {n: p.document for n, p in net.observed.published.items()} == docs
    # The deployment: the operator's, of that revision, each machine sent and what changed.
    d = net.observed.deployments[-1]
    assert (d.cause, d.revision, [(s.name, s.serial, s.state) for s in d.machines]) == (
        "publish", p.revision, [("a1", 101, "sent"), ("r1", 102, "sent"), ("r2", 103, "sent"), ("c1", 104, "sent")])
    assert "secrets vless_clients tablet: added" in d.machines[0].changes
    assert not [line for s in d.machines for line in s.changes if "203.0.113.9" in line], "a secret as its fingerprint"
    again, send = apply.preview(net)
    assert send == {} and not again.edited and {m.state for m in again.machines} == {"unchanged"}
    stale("manager.stale", ob.publish(p.revision, p.digest))


def test_publish_waits_for_the_authority_and_a_recovery_kit(tmp_path):
    net = network()
    net.settings.recovery = None
    v, mz, ob = observed(tmp_path, net)
    p, _ = apply.preview(v.network)
    assert p.blocked == ["no recovery kit yet: make one first"]
    stale("manager.recovery_kit", ob.publish(p.revision, p.digest))
    v.network.authority = None
    assert apply.preview(v.network)[0].blocked[0].startswith("no bucket and authority yet")
    stale("manager.no_authority", ob.publish(p.revision, p.digest))
    assert mz.sent == []


def test_a_machine_removed_from_the_draft_shows_and_unjoined_ones_wait():
    net = network(SUB.replace('[[canary]]\nname = "c1"\nid = "inst_C1"\nkey = "RWc"\nwatches = "r1"\n', "")
                  + '[[relay]]\nname = "r9"\n')
    states = {m.name: m.state for m in apply.preview(net)[0].machines}
    assert states["c1"] == "removed" and states["r9"] == "not joined" and states["r1"] == "waiting", "no facts read yet"
    assert states["a1"] == "first", "a server's needs none"


def test_links_are_live_alone(tmp_path):
    v, _, ob = observed(tmp_path, network(SUB.replace('["phone"]', '["phone", "tablet"]')))
    p, _ = apply.preview(v.network)
    asyncio.run(ob.publish(p.revision, p.digest))
    net = v.network
    [(url, relay, name)] = apply.links(net, "phone@a")
    assert url.startswith("https://a1.example.net/") and len(url.rsplit("/", 1)[1]) == 32 and not relay
    assert name == "a1", "named by its server, not its host"
    draft.add_device(net, "pad", None, False)
    with pytest.raises(ValueError, match="not live yet"):
        apply.links(net, "pad@a")
    draft.renew_device(net, "phone@a")
    assert apply.links(net, "phone@a") == [(url, False, "a1")], "a renewal goes nowhere until Publish"
    net.live = net.live.model_copy(update={"roster": net.live.roster.model_copy(update={"subscription": False})})
    with pytest.raises(ValueError, match="subscription is off"):
        apply.links(net, "phone@a")


def test_a_key_rotation_in_the_draft_goes_out_with_publish_alone(tmp_path):
    from dotdash_manager.core import rotate

    v, _, ob = observed(tmp_path, network())
    net = v.network
    state = net.draft.state()
    rotate.start(state, net.draft.roster, NOW)
    net.draft = net.draft.model_copy(update={"rotation": state["rotation"]})
    p, docs = apply.preview(net)
    assert docs["a1"]["parameters"]["reality_second_key"] == "true" and net.live.rotation == {}
    a1 = {c.name: c for c in p.machines[0].changes}
    assert a1["reality_key_second"].summary == fingerprint(state["rotation"]["second"]["a"]["reality_key"])
    asyncio.run(ob.publish(p.revision, p.digest))
    assert net.live.rotation == state["rotation"] and apply.preview(net)[1] == {}


def test_a_document_holds_or_names_a_release_only_where_morzer_takes_one():
    """Machines sets a machine's release, Settings, Network holds every one;
    a morzer before 0.21 would refuse the document whole, so its machine gets
    none and the preview says why. The diff shows the release as a word."""
    net = network(SUB.replace('key = "RWa"\n', 'key = "RWa"\nrelease = "0.26.0"\n'))
    doc = lambda: apply.documents(net.draft, apply.facts(net), net.observed)
    docs, _, said = doc()
    assert "release" not in docs["a1"] and any("a1: no fleet row of it read yet" in s for s in said)
    net.observed.rows["a1"] = {"morzer": "0.20.0"}
    docs, _, said = doc()
    assert "release" not in docs["a1"] and any("a1: its morzer takes no release" in s for s in said)
    net.observed.rows["a1"] = {"morzer": "0.21.0"}
    docs, _, said = doc()
    assert docs["a1"]["release"] == {"version": "0.26.0"} and not any(s.startswith("a1:") for s in said)
    draft.set_shared(net, {"hold_updates": True})
    assert doc()[0]["a1"]["release"] == {"hold": True}, "the network's hold wins"
    draft.set_shared(net, {"hold_updates": False})
    draft.edit_machine(net, "a1", {**net.draft.roster.find("a1").model_dump(exclude={"name", "id", "key", "credentials"}),
                                   "kind": "server", "release": None}, None)
    assert "release" not in doc()[0]["a1"], "its update timer decides"
    changes = lambda a, b: [(c.section, c.kind, c.summary) for c in diff(a, b)]
    assert changes({}, {"release": {"hold": True}}) == [("release", "added", "hold")]
    assert changes({"release": {"hold": True}}, {"release": {"version": "0.26.0"}}) == [("release", "changed", "hold → 0.26.0")]
    assert changes({"release": {"version": "0.26.0"}}, {}) == [("release", "removed", "its update timer decides again")]


def test_a_relays_link_name_goes_to_it_only_where_its_fleet_row_says_its_release_takes_name():
    """A relay before 0.28 refuses a document naming name whole: it gets none,
    its servers keep its own name in its line, and waiting says what to do."""
    net = network(SUB.replace('key = "RWr"\n', 'key = "RWr"\nlink_name = "edge"\n'))
    for row in ({}, {"version": "0.27.1"}):
        net.observed.rows["r1"] = row
        docs, waiting, _ = apply.documents(net.draft, facts(net), net.observed)
        assert "name" not in docs["r1"]["parameters"] and "relay/1 r1 " in docs["a1"]["secrets"]["relays"]
        assert [w for w in waiting if w.startswith("r1:")] == [
            "r1: its devices' links keep r1, as its release takes no name from the manager (0.28 and later do): "
            "update it, or set name=edge on it"]
    net.observed.rows["r1"] = {"version": "0.28.0"}
    docs, waiting, _ = apply.documents(net.draft, facts(net), net.observed)
    assert docs["r1"]["parameters"]["name"] == "edge" and "relay/1 edge " in docs["a1"]["secrets"]["relays"]
    assert not [w for w in waiting if w.startswith("r1:")]


def test_a_kinds_release_goes_to_each_of_its_machines_without_its_own():
    """Settings, Network names a release for every server, relay or canary:
    a machine's own release wins over it, the network's hold over both.
    Settings, Network offers the releases each kind runs or staged."""
    from dotdash_manager.app import views

    net = network(SUB.replace('key = "RWa"\n', 'key = "RWa"\nrelease = "hold"\n', 1))
    for name in ("a1", "r1", "r2", "c1"):
        net.observed.rows[name] = {"morzer": "0.21.0", "version": "0.24.0"}
    net.observed.rows["r1"]["staged"] = "0.25.0"
    r = lambda: net.draft.roster
    releases = lambda: {m.name: apply.release_of(r(), m, k) for k in ("server", "relay", "canary") for m in getattr(r(), k)}
    assert releases() == {"a1": {"hold": True}, "r1": None, "r2": None, "c1": None}
    draft.set_shared(net, {"relay_release": "0.25.0", "canary_release": "hold"})
    assert releases() == {"a1": {"hold": True}, "r1": {"version": "0.25.0"}, "r2": {"version": "0.25.0"},
                          "c1": {"hold": True}}
    draft.set_shared(net, {"server_release": "0.25.0"})
    assert releases()["a1"] == {"hold": True}, "its own release wins over its kind's"
    draft.edit_machine(net, "a1", {**r().find("a1").model_dump(exclude={"name", "id", "key", "credentials"}),
                                   "kind": "server", "release": None}, None)
    assert apply.documents(net.draft, apply.facts(net), net.observed)[0]["a1"]["release"] == {"version": "0.25.0"}
    draft.set_shared(net, {"hold_updates": True})
    assert all(v == {"hold": True} for v in releases().values()), "the network's hold wins over both"
    v = views.network(net)
    assert (v.relay_release, v.server_release) == ("0.25.0", "0.25.0")
    assert v.offered == {"server": ["0.24.0"], "relay": ["0.25.0", "0.24.0"], "canary": ["0.24.0"], "utility": [],
                         "app": []}


def test_a_device_moved_shows_one_line_on_each_groups_server_and_in_the_deployment(tmp_path):
    two = SUB.replace('[[server]]\nname = "a1"', '[[group]]\nname = "b"\ndevices = ["pad"]\n[[server]]\nname = "a1"\n'
                      'group = "a"') + '[[server]]\nname = "b1"\nid = "inst_B1"\nkey = "RWb"\ngroup = "b"\n'
    live = Copy(roster=loads(two))
    net = Aggregate(authority=Authority(target="file:///t", key="k", identity="i"), live=live,
                    draft=live.model_copy(deep=True), settings=Settings(auto_apply=False, recovery=RECIPIENT))
    v, mz, ob = observed(tmp_path, net)
    mz.facts["b1"] = {**mz.facts["a1"], "domain": "b1.example.net",
                      "public_key": public_key(net.live.keys["b"]["reality_key"])}
    asyncio.run(ob.observe())
    p, _ = apply.preview(v.network)
    asyncio.run(ob.publish(p.revision, p.digest))
    draft.edit_devices(v.network, ["phone@a"], "b")
    p, _ = apply.preview(v.network)
    lines = {m.name: [(c.item, c.kind, c.summary) for c in m.changes if c.name == "vless_clients"] for m in p.machines}
    assert (lines["a1"], lines["b1"]) == ([("phone", "removed", "moved to b")], [("phone", "added", "moved from a")])
    asyncio.run(ob.publish(p.revision, p.digest))
    shipped = {s.name: s.changes for s in v.network.observed.deployments[-1].machines}
    assert "secrets vless_clients phone: moved from a" in shipped["b1"]
    assert "secrets vless_clients phone: moved to b" in shipped["a1"]


def test_a_relay_flags_line_taking_a_new_cdn_host_off_says_it_is_on_trial():
    c = apply.Change(section="parameters", name="relay_flags", item="r1", kind="added", summary="off=cdn:n.example.net")
    trial = {"r1": {"n.example.net"}}
    assert apply.on_trial(c, trial, True).reason.endswith("then on by itself")
    assert apply.on_trial(c, trial, False).reason.endswith("then on at the next Publish")
    # Read through already, another relay's, or a path off: nothing to say.
    assert apply.on_trial(c, {}, True).reason is None
    assert apply.on_trial(c.model_copy(update={"item": "r2"}), trial, True).reason is None
    assert apply.on_trial(c.model_copy(update={"summary": "off=xhttp"}), trial, True).reason is None
