import pytest
from dotdash_manager.app import draft
from dotdash_manager.app.aggregate import Aggregate, Copy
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
