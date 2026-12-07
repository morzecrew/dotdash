import pytest
from dotdash_manager.app import apply, draft, views
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept
from dotdash_manager.core.keys import xray_id
from dotdash_manager.core.roster import loads
from forze.base.exceptions import CoreException

ROSTER = """
subscription = true
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[server]]
name = "a1"
[[relay]]
name = "r1"
[[client]]
name = "home"
device = "phone"
"""


def network() -> Aggregate:
    live = Copy(roster=loads(ROSTER))
    return Aggregate(live=live, draft=live.model_copy(deep=True))


def refused(code: str, edit, *args):
    with pytest.raises(CoreException) as e:
        edit(*args)
    assert e.value.code == code, e.value
    return str(e.value)


def test_a_group_has_its_keys_at_once_and_pins_the_servers_of_the_only_one():
    net = network()
    assert draft.add_group(net, "b") and net.revision == 1
    r = net.draft.roster
    assert set(net.draft.keys) == {"a", "b"} and r.server[0].group == "a", "a1 stays in a beside a second group"
    assert r.groups_of(r.relay[0]) == ["a", "b"], "a relay naming no groups serves every one"
    assert net.live.roster.group == loads(ROSTER).group, "live is as it was until Publish"
    refused("manager.taken", draft.add_group, net, "b")
    assert "not 1 to 16" in refused("manager.invalid", draft.add_group, net, "B-2")
    assert net.revision == 1 and len(net.draft.roster.group) == 2, "a refused edit changes nothing"
    keys = net.draft.keys["b"]
    assert draft.remove_group(net, "b") and net.draft.keys["b"] == keys, "kept by name, to name it back"
    refused("manager.group_in_use", draft.remove_group, net, "a")
    refused("manager.no_group", draft.remove_group, net, "z")


def test_a_device_has_its_id_at_once_and_revoked_loses_it():
    net = network()
    assert draft.add_device(net, "tablet", None, True)
    assert net.draft.ids["tablet@a"] and "tablet@a" in net.draft.roster.desktops and "tablet@a" not in net.live.ids
    refused("manager.taken", draft.add_device, net, "tablet", None, False)
    assert "starts as the manager's own" in refused("manager.invalid", draft.add_device, net, "relay-x", None, False)
    draft.add_group(net, "b")
    refused("manager.invalid", draft.add_device, net, "pad", None, False)
    tablet = net.draft.ids["tablet@a"]
    assert draft.edit_devices(net, ["tablet@a"], "b", False)
    assert net.draft.roster.devices[-1] == "tablet@b" and net.draft.roster.desktops == []
    assert net.draft.ids["tablet@b"] == tablet and "tablet@a" not in net.draft.ids, "moved, it keeps its id"
    assert not draft.edit_devices(net, ["tablet@b"], "b", False), "no change, no new revision"
    draft.set_pools(net, {"p": ["tablet@b", "203.0.113.5"]})
    assert draft.revoke_devices(net, ["tablet@b"])
    assert "tablet@b" not in net.draft.ids and net.draft.roster.pools == {"p": ["203.0.113.5"]}
    refused("manager.no_device", draft.revoke_devices, net, ["tablet@b"])
    assert "client home follows device 'phone@a'" in refused("manager.invalid", draft.revoke_devices, net, ["phone@a"])


def test_two_groups_may_each_have_a_device_of_one_name():
    net = network()
    draft.add_group(net, "b")
    assert draft.add_device(net, "phone", "b", True)
    phones = net.draft.ids["phone@a"], net.draft.ids["phone@b"]
    assert phones[0] != phones[1] and net.draft.roster.desktops == ["phone@b"]
    refused("manager.taken", draft.add_device, net, "phone", "b", False)
    assert "phone is in b already" in refused("manager.taken", draft.edit_devices, net, ["phone@a"], "b")
    assert draft.revoke_devices(net, ["phone@b"]) and net.draft.ids["phone@a"] == phones[0], "the other one stays"


def test_devices_move_join_and_leave_pools_and_go_together_or_not_at_all():
    net = network()
    draft.add_group(net, "b")
    draft.set_pools(net, {"p": ["laptop@a", "203.0.113.5"], "q": []})
    assert draft.add_device(net, "pad", "b", False, ["q"]) and net.draft.roster.pools["q"] == ["pad@b"]
    refused("manager.no_pool", draft.add_device, net, "watch", "b", False, ["nope"])
    ids, revision = dict(net.draft.ids), net.revision
    assert draft.edit_devices(net, ["phone@a", "laptop@a"], "b", join=["q"], leave=["p"])
    r = net.draft.roster
    assert r.group[1].devices == ["pad", "phone", "laptop"] and r.client[0].device == "phone@b", "its client goes with it"
    assert net.draft.ids == {**{k: v for k, v in ids.items() if "@a" not in k}, "phone@b": ids["phone@a"],
                             "laptop@b": ids["laptop@a"]}, "moved, each keeps its id"
    assert r.pools == {"p": ["203.0.113.5"], "q": ["pad@b", "phone@b", "laptop@b"]} and net.revision == revision + 1
    assert not draft.edit_devices(net, ["phone@b"], join=["q"], leave=["p"]), "in q already, and out of p"
    draft.edit_devices(net, ["laptop@b"], desktop=True)
    assert not draft.edit_devices(net, ["laptop@b"], desktop=True), "a desktop already: nothing moves in desktops"
    revision = net.revision
    refused("manager.no_device", draft.edit_devices, net, ["pad@b", "nobody@b"], "a")
    refused("manager.no_pool", draft.edit_devices, net, ["pad@b"], None, None, ["nope"])
    assert "pad@b" in net.draft.roster.devices and net.revision == revision, "a refused edit moves none of them"
    assert draft.revoke_devices(net, ["pad@b", "laptop@b"])
    assert net.draft.roster.pools == {"p": ["203.0.113.5"], "q": ["phone@b"]} and net.draft.roster.desktops == []


def test_renewing_gives_an_id_unlike_any_live_or_drafted():
    net = network()
    before = net.draft.ids["phone@a"]
    assert draft.renew_device(net, "phone@a")
    new = net.draft.ids["phone@a"]
    assert xray_id(new) not in {xray_id(i) for i in [*net.live.ids.values(), net.draft.ids["laptop@a"]]}
    assert net.live.ids["phone@a"] == before, "live keeps the old until Publish"
    refused("manager.no_device", draft.renew_device, net, "nobody@a")


def test_shared_settings_pools_and_discard():
    net = network()
    assert draft.set_shared(net, {"subscription": True, "ipv6": "block", "direct": False, "subscription_refresh": 2,
                                  "cdn_extra": {"e.example": {}}})
    r = net.draft.roster
    assert (r.ipv6, r.direct, r.subscription_refresh) == ("block", False, 2)
    assert "client machines follow a subscription" in refused(
        "manager.invalid", draft.set_shared, net, {"subscription": False, "ipv6": "allow", "direct": None,
                                                   "subscription_refresh": None, "cdn_extra": None})
    refused("manager.invalid", draft.set_pools, net, {"Bad Name": ["x"]})
    # A pool gone leaves the canaries speaking for it, rather than refusing the edit.
    draft.add_machine(net, "c", "canary", {"watches": ["r1"]}, None)
    draft.set_pools(net, {"mobile": ["phone@a"], "home": ["laptop@a"]})
    draft.edit_machine(net, "c", {"kind": "canary", "watches": ["r1"], "pools": ["mobile", "home"]}, None)
    draft.set_pools(net, {"home": ["laptop@a"]})
    assert net.draft.roster.find("c").pools == ["home"]
    draft.add_device(net, "tablet", None, False)
    revision = net.revision
    assert draft.discard(net) and net.draft == net.live and net.revision == revision + 1
    assert not draft.discard(net)


RENAMED = ROSTER + """
[[relay]]
name = "r2"
via = ["r1"]
[[canary]]
name = "c1"
watches = ["r1", "a1"]
"""


def test_a_machine_renamed_moves_in_both_copies_and_keeps_its_folder_ids_password_and_judgement():
    live = Copy(roster=loads(RENAMED))
    net = Aggregate(live=live, draft=live.model_copy(deep=True))
    cid, pw, rev = net.live.ids["canary-c1@a"], net.live.passwords["home"], net.revision
    o = net.observed
    o.facts, o.health = {"r1": Kept(id="inst_R1", at=1, facts={"name": "r1"})}, {"r1": {"fails": 3, "at": 1}}
    o.stands, o.out, o.alerts = {"r2": "r1"}, ["r1"], {"r1 burnt": ["burnt", 1], "r2 stands": ["r1", 1]}
    o.traffic, o.addresses = {"counters": {"r1": {}}, "days": {}}, {"read": {"r1": 1}}

    assert draft.rename(net, "r1", "edge")
    for c in (net.draft, net.live):
        edge = c.roster.find("edge")
        assert c.roster.find("r1") is None and (edge.folder, edge.link_name) == ("r1", None)
        assert c.roster.find("c1").watches == ["edge", "a1"] and c.roster.find("r2").via == ["edge"]
    assert net.revision == rev + 1
    assert (set(o.facts), set(o.health), o.stands, o.out) == ({"edge"}, {"edge"}, {"r2": "edge"}, ["edge"])
    assert o.alerts == {"edge burnt": ["burnt", 1], "r2 stands": ["edge", 1]}
    assert (o.traffic["counters"], o.addresses["read"]) == ({"edge": {}}, {"edge": 1})

    # A canary keeps its ids on the servers, a client machine its password.
    assert draft.rename(net, "c1", "watcher")
    assert net.live.ids["canary-watcher@a"] == net.draft.ids["canary-watcher@a"] == cid
    assert "canary-c1@a" not in net.live.ids
    assert draft.rename(net, "home", "flat") and net.live.passwords["flat"] == net.draft.passwords["flat"] == pw
    # Named back as its folder, it has none.
    assert draft.rename(net, "edge", "r1") and net.live.roster.find("r1").folder is None
    assert not draft.rename(net, "r1", "r1")


def test_a_rename_refuses_a_taken_name_or_folder_and_links_on_anything_but_a_relay():
    net = network()
    refused("manager.taken", draft.rename, net, "a1", "r1")
    refused("manager.no_machine", draft.rename, net, "nope", "x")
    refused("manager.invalid", draft.rename, net, "home", "flat", True)
    assert refused("manager.invalid", draft.rename, net, "a1", "Big")
    assert net.live.roster.find("a1") and net.draft.roster.find("a1"), "a refusal changes nothing"
    assert draft.rename(net, "a1", "s1")
    assert "folder" in refused("manager.invalid", draft.add_machine, net, "a1", "server", {}, None)


def test_a_machine_is_added_under_no_name_the_draft_or_the_live_network_has():
    net = network()
    refused("manager.taken", draft.add_machine, net, "a1", "server", {}, None)
    draft.remove_machine(net, "r1")
    assert "Publish its removal first" in refused("manager.taken", draft.add_machine, net, "r1", "relay", {}, None)


def test_a_relays_name_on_its_devices_changes_in_the_draft_alone_for_publish():
    net = network()
    assert draft.rename(net, "r1", "edge", links=True)
    assert net.draft.roster.find("edge").link_name == "edge" and net.live.roster.find("edge").link_name is None
    # A relay renamed in the manager alone still shows its own name, as its facts say.
    net = network()
    draft.add_machine(net, "r2", "relay", {}, None)
    net.observed.facts = {"r1": Kept(id="inst_R1", at=1, facts={"name": "r1"})}
    assert draft.rename(net, "r1", "edge")
    assert "edge shows r1" in refused("manager.taken", draft.rename, net, "r2", "r1", True)


def test_a_device_renamed_keeps_its_id_and_takes_its_client_machine_along():
    net = network()
    i = net.draft.ids["phone@a"]
    assert draft.rename_device(net, "phone@a", "mobile")
    assert net.draft.ids["mobile@a"] == i and "phone@a" not in net.draft.ids
    assert net.draft.roster.client[0].device == "mobile@a"
    assert net.live.ids["phone@a"] == i, "live until Publish"
    refused("manager.taken", draft.rename_device, net, "mobile@a", "laptop")
    refused("manager.no_device", draft.rename_device, net, "phone@a", "x")


def test_a_device_renamed_reads_as_one_row_and_one_line_renamed():
    net = network()
    draft.rename_device(net, "phone@a", "mobile")
    assert {d.id: (d.state, d.was) for d in views.devices(net)} == {"mobile@a": ("renamed", "phone"),
                                                                    "laptop@a": ("live", None)}
    # Its old name again: a new device, with a new id; the renamed one stays renamed.
    draft.add_device(net, "phone", None, False)
    assert {d.id: (d.state, d.was) for d in views.devices(net)}["phone@a"] == ("renewed", None)
    assert {d.id: (d.state, d.was) for d in views.devices(net)}["mobile@a"] == ("renamed", "phone")
    # Apply: its vless_clients line changes, by its id, in place of one gone and one new.
    got = apply.lines("secrets", "vless_clients", "id1 phone\nid2 laptop\nid3 old",
                      "id1 mobile desktop\nid2 laptop\nid4 new")
    assert [(c.item, c.kind, c.summary) for c in got] == [
        ("mobile", "changed", "renamed from phone, desktop on"), ("new", "added", "added"), ("old", "removed", "removed")]


def rows(net: Aggregate) -> dict:
    return {d.id: (d.state, d.was, d.from_) for d in views.devices(net)}


def test_a_device_moved_reads_as_one_row_moved_from_its_group_renamed_too_or_back():
    net = network()
    draft.add_group(net, "b")
    assert draft.edit_devices(net, ["laptop@a"], "b")
    assert rows(net) == {"phone@a": ("live", None, None), "laptop@b": ("moved", None, "a")}, "no revoked row in a"
    assert views.devices(net)[1].model_dump(by_alias=True)["from"] == "a"
    # Renamed as well, before or after: moved, and was says its live name.
    assert draft.rename_device(net, "laptop@b", "desk")
    assert rows(net)["desk@b"] == ("moved", "laptop", "a")
    net2 = network()
    draft.add_group(net2, "b")
    draft.rename_device(net2, "laptop@a", "desk")
    draft.edit_devices(net2, ["desk@a"], "b")
    assert rows(net2) == rows(net)
    # Back to its group: renamed alone; and its name too: live again.
    draft.edit_devices(net, ["desk@b"], "a")
    assert rows(net)["desk@a"] == ("renamed", "laptop", None)
    draft.rename_device(net, "desk@a", "laptop")
    assert rows(net)["laptop@a"] == ("live", None, None)
    # Moved, then revoked there: one row, revoked from where live has it.
    draft.edit_devices(net, ["laptop@a"], "b")
    draft.revoke_devices(net, ["laptop@b"])
    assert rows(net) == {"phone@a": ("live", None, None), "laptop@a": ("revoked", None, None)}
    # Moved, and a new one by its name where it was: that one is new, the moved one stays moved.
    net = network()
    draft.add_group(net, "b")
    draft.edit_devices(net, ["laptop@a"], "b")
    draft.add_device(net, "laptop", "a", False)
    assert rows(net) == {"phone@a": ("live", None, None), "laptop@a": ("renewed", None, None),
                         "laptop@b": ("moved", None, "a")}


def test_apply_says_a_moved_device_moved_on_each_side_by_its_id():
    net = network()
    draft.add_group(net, "b")
    draft.edit_devices(net, ["laptop@a"], "b")
    i = net.live.ids["laptop@a"]
    assert apply.moves(net) == {i: ("laptop@a", "laptop@b")}
    draft.rename_device(net, "laptop@b", "desk")
    moved = apply.moves(net)
    assert moved == {i: ("laptop@a", "desk@b")}
    got = apply.lines("secrets", "vless_clients", f"{i} laptop\nid2 phone", "id2 phone", moved)
    assert [(c.item, c.kind, c.summary) for c in got] == [("laptop", "removed", "moved to b as desk")]
    got = apply.lines("secrets", "vless_clients", "id3 pad", f"id3 pad\n{i} desk desktop", moved)
    assert [(c.item, c.kind, c.summary) for c in got] == [("desk", "added", "moved from a, renamed from laptop")]
    # A rename alone in its group is no move.
    net = network()
    draft.rename_device(net, "laptop@a", "desk")
    assert apply.moves(net) == {}


def test_keep_puts_a_revoked_device_back_exactly_as_live_has_it():
    roster = ('desktops = ["phone@a", "laptop@a", "pad@a"]\n'
              + ROSTER.replace('["phone", "laptop"]', '["phone", "laptop", "pad"]')
              + '[pools]\np = ["pad@a", "laptop@a", "203.0.113.5"]\nq = ["laptop@a"]\n')
    live = Copy(roster=loads(roster))
    net = Aggregate(live=live, draft=live.model_copy(deep=True))
    assert draft.revoke_devices(net, ["laptop@a"]) and "laptop@a" not in net.draft.ids
    assert draft.keep_device(net, "laptop@a") and net.draft == net.live, "its place, desktop, pools and id"
    assert net.revision == 2 and rows(net)["laptop@a"] == ("live", None, None)
    assert "isn't revoked" in refused("manager.not_revoked", draft.keep_device, net, "laptop@a")
    refused("manager.no_device", draft.keep_device, net, "nobody@a")
    # A pool gone meanwhile stays gone; the edits since stay.
    draft.revoke_devices(net, ["laptop@a", "pad@a"])
    draft.set_pools(net, {"p": ["203.0.113.5"]})
    assert draft.keep_device(net, "laptop@a")
    r = net.draft.roster
    assert (r.group[0].devices, r.desktops, r.pools) == (["phone", "laptop"], ["phone@a", "laptop@a"],
                                                          {"p": ["laptop@a", "203.0.113.5"]})
    assert rows(net)["pad@a"] == ("revoked", None, None)
    # Its name taken again, or its id gone on with it moved: nothing to keep.
    draft.add_device(net, "pad", None, False)
    refused("manager.not_revoked", draft.keep_device, net, "pad@a")
    draft.add_group(net, "b")
    draft.edit_devices(net, ["laptop@a"], "b")
    refused("manager.not_revoked", draft.keep_device, net, "laptop@a")
    # Published revoked, it is gone.
    net = Aggregate(live=live, draft=live.model_copy(deep=True))
    draft.revoke_devices(net, ["laptop@a"])
    net.live = net.draft.model_copy(deep=True)
    refused("manager.no_device", draft.keep_device, net, "laptop@a")


def test_a_groups_direct_says_when_the_draft_changes_it():
    net = network()
    draft.add_group(net, "b")
    draft.edit_group(net, "b", False)
    got = [(g.name, g.direct, g.direct_changed) for g in views.groups(net)]
    assert got == [("a", None, False), ("b", False, False)], "b isn't live: added, not changed"
    draft.edit_group(net, "a", False)
    assert views.groups(net)[0].direct_changed
    draft.edit_group(net, "a", None)
    assert not views.groups(net)[0].direct_changed


def test_a_rename_keeps_when_and_reads_as_a_chain_older_ones_without_a_time():
    net = network()
    assert draft.rename(net, "r1", "edge", at=10) and draft.rename(net, "edge", "r2", at=20)
    o = net.observed
    assert (o.former, o.former_at) == ({"r1": "r2", "edge": "r2"}, {"r1": 10, "edge": 20})
    chain = lambda: {k: [(r.at, r.was, r.name) for r in v] for k, v in views.renames(o.former, o.former_at).items()}
    assert chain() == {"r2": [(10, "r1", "edge"), (20, "edge", "r2")]}
    # Back to its first name: that one is no former name now.
    draft.rename(net, "r2", "r1", at=30)
    assert chain() == {"r1": [(20, "edge", "r2"), (30, "r2", "r1")]}
    # Two within a second: in the order made.
    draft.rename(net, "r1", "x", at=40)
    draft.rename(net, "x", "y", at=40)
    assert chain()["y"][-2:] == [(40, "r1", "x"), (40, "x", "y")]
    # As 0.26 kept it, with no time: first, its time unknown.
    o.former, o.former_at = {"north-1": "north"}, {}
    net.draft = net.live = Copy(roster=loads(ROSTER.replace('name = "r1"', 'name = "north"')))
    draft.rename(net, "north", "south", at=50)
    assert chain() == {"south": [(None, "north-1", "north"), (50, "north", "south")]}


def test_state_written_by_0_26_loads():
    """No former_at, no deployment reason: 0.26 wrote neither."""
    net = network()
    draft.rename(net, "r1", "edge", at=10)
    from dotdash_manager.app import deployments
    deployments.record(net.observed, "auto-apply", 10, [deployments.shipped(net.live.roster.find("a1"), 5, None)],
                       reason="r1 burnt")
    old = net.dump()
    del old["observed"]["former_at"]
    del old["observed"]["deployments"][0]["reason"]
    got = Aggregate.load(old)
    assert got.observed.former == {"r1": "edge"} and got.observed.former_at == {}
    assert got.observed.deployments[0].reason is None
    assert Aggregate.load(net.dump()) == net
