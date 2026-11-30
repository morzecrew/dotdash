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
    assert net.draft.ids["tablet"] and "tablet" in net.draft.roster.desktops and "tablet" not in net.live.ids
    refused("manager.taken", draft.add_device, net, "tablet", None, False)
    assert "free name" in refused("manager.invalid", draft.add_device, net, "relay-x", None, False)
    draft.add_group(net, "b")
    refused("manager.invalid", draft.add_device, net, "pad", None, False)
    tablet = net.draft.ids["tablet"]
    assert draft.edit_devices(net, ["tablet"], "b", False)
    assert net.draft.roster.group_of("tablet") == "b" and "tablet" not in net.draft.roster.desktops
    assert net.draft.ids["tablet"] == tablet, "moved, it keeps its id"
    assert not draft.edit_devices(net, ["tablet"], "b", False), "no change, no new revision"
    draft.set_pools(net, {"p": ["tablet", "203.0.113.5"]})
    assert draft.revoke_devices(net, ["tablet"])
    assert "tablet" not in net.draft.ids and net.draft.roster.pools == {"p": ["203.0.113.5"]}
    refused("manager.no_device", draft.revoke_devices, net, ["tablet"])
    assert "client home follows device 'phone'" in refused("manager.invalid", draft.revoke_devices, net, ["phone"])


def test_devices_move_join_and_leave_pools_and_go_together_or_not_at_all():
    net = network()
    draft.add_group(net, "b")
    draft.set_pools(net, {"p": ["laptop", "203.0.113.5"], "q": []})
    assert draft.add_device(net, "pad", "b", False, ["q"]) and net.draft.roster.pools["q"] == ["pad"]
    refused("manager.no_pool", draft.add_device, net, "watch", "b", False, ["nope"])
    ids, revision = dict(net.draft.ids), net.revision
    assert draft.edit_devices(net, ["phone", "laptop"], "b", join=["q"], leave=["p"])
    r = net.draft.roster
    assert r.group_of("phone") == r.group_of("laptop") == "b" and net.draft.ids == ids, "moved, each keeps its id"
    assert r.pools == {"p": ["203.0.113.5"], "q": ["pad", "phone", "laptop"]} and net.revision == revision + 1
    assert not draft.edit_devices(net, ["phone"], join=["q"], leave=["p"]), "in q already, and out of p"
    draft.edit_devices(net, ["laptop"], desktop=True)
    assert not draft.edit_devices(net, ["laptop"], desktop=True), "a desktop already: nothing moves in desktops"
    revision = net.revision
    refused("manager.no_device", draft.edit_devices, net, ["pad", "nobody"], "a")
    refused("manager.no_pool", draft.edit_devices, net, ["pad"], None, None, ["nope"])
    assert net.draft.roster.group_of("pad") == "b" and net.revision == revision, "a refused edit moves none of them"
    assert draft.revoke_devices(net, ["pad", "laptop"]) and net.draft.roster.pools == {"p": ["203.0.113.5"], "q": ["phone"]}
    assert net.draft.roster.desktops == []


def test_renewing_gives_an_id_unlike_any_live_or_drafted():
    net = network()
    before = net.draft.ids["phone"]
    assert draft.renew_device(net, "phone")
    new = net.draft.ids["phone"]
    assert xray_id(new) not in {xray_id(i) for i in [*net.live.ids.values(), net.draft.ids["laptop"]]}
    assert net.live.ids["phone"] == before, "live keeps the old until Publish"
    refused("manager.no_device", draft.renew_device, net, "nobody")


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
    draft.add_device(net, "tablet", None, False)
    revision = net.revision
    assert draft.discard(net) and net.draft == net.live and net.revision == revision + 1
    assert not draft.discard(net)
