import asyncio
from datetime import date

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.adapters.sealed import FLOOR, create_keys, open_keys, seal, unseal
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Observed, Published, Settings
from dotdash_manager.app.login import Factors, Totp
from dotdash_manager.core.keys import SHARED_KEYS
from dotdash_manager.core.roster import loads
from forze.application.contracts.crypto import AesGcmAead, KeyRef, StaticKeyDirectory
from forze.application.integrations.crypto import Keyring
from forze_kms.local import LockableKeyManagement
from pydantic import ValidationError

PASS = "correct horse battery staple"
ROSTER = """
subscription = true
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[group]]
name = "b"
devices = ["tablet"]
[[server]]
name = "a1"
group = "a"
id = "inst_A1"
key = "RWa"
credentials = "kind: s3\\nsecret: own-a1\\n"
provider = "hoster"
address_since = 2026-11-01
[[relay]]
name = "r1"
[[canary]]
name = "c1"
watches = "a1"
[[client]]
name = "home"
device = "phone"
"""


def test_a_copy_makes_what_its_roster_needs_and_drops_who_left():
    c = Copy(roster=loads(ROSTER))
    assert set(c.keys) == {"a", "b"} and all(set(k) == set(SHARED_KEYS) for k in c.keys.values())
    assert set(c.ids) == {"phone@a", "laptop@a", "tablet@b", "canary-c1@a"} and set(c.passwords) == {"home"}
    # Validated again, as at every unlock: nothing new made.
    again = Copy.model_validate_json(c.model_dump_json())
    assert (again.keys, again.ids, again.passwords) == (c.keys, c.ids, c.passwords)
    # The tablet and group b leave: the tablet's id goes, b's keys stay, to name it back.
    smaller = Copy(roster=loads(ROSTER.replace('[[group]]\nname = "b"\ndevices = ["tablet"]\n', "")),
                   keys=c.keys, ids=c.ids, passwords=c.passwords)
    assert "tablet@b" not in smaller.ids and smaller.keys["b"] == c.keys["b"] and smaller.ids["phone@a"] == c.ids["phone@a"]
    back = Copy(roster=loads(ROSTER), keys=smaller.keys, ids=smaller.ids, passwords=smaller.passwords)
    assert back.ids["tablet@b"] != c.ids["tablet@b"], "added back, a new id: new links"


def test_a_network_from_before_device_keys_keeps_every_id():
    """Kept by bare names, as before 0.23: each device's id, desktop, pools,
    client machine and traffic come back under <name>@<group>, so no link
    changes; and the canary's, as before 0.24, watching one machine."""
    c = Copy(roster=loads(ROSTER))
    old = c.model_dump(mode="json")
    old["ids"] = {k.split("@")[0]: i for k, i in old["ids"].items()}
    old["roster"].update(desktops=["laptop"], pools={"p": ["phone", "203.0.113.5"]})
    old["roster"]["client"][0]["device"] = "phone"
    old["roster"]["canary"][0]["watches"] = "a1"
    net = Aggregate.load({"live": old, "draft": old, "observed": {"traffic": {"days": {"2026-11-29": {"phone": 5}}}}})
    assert net.live.ids == net.draft.ids == c.ids
    r = net.live.roster
    assert (r.desktops, r.pools, r.client[0].device) == (["laptop@a"], {"p": ["phone@a", "203.0.113.5"]}, "phone@a")
    assert net.observed.traffic["days"]["2026-11-29"] == {"phone@a": 5}


def test_a_canary_from_before_targets_keeps_its_id_in_the_group_it_was_a_device_of():
    """canary-<name>, as before 0.24, a device of its relay's first group with
    a server: canary-<name>@<that group> from then on, so the servers there
    let it in as before; a new id in each other group it is checked in."""
    roster = ROSTER.replace('name = "c1"\nwatches = "a1"', 'name = "c1"\nwatches = "r1"') + \
        '[[server]]\nname = "b1"\ngroup = "b"\n'
    kept = "11111111-1111-4111-8111-111111111111"
    c = Copy(roster=loads(roster))
    old = c.model_dump(mode="json")
    old["ids"] = {k: i for k, i in old["ids"].items() if not k.startswith("canary-")} | {"canary-c1": kept}
    old["roster"]["canary"][0]["watches"] = "r1"
    net = Aggregate.load({"live": old, "draft": old})
    assert net.live.ids["canary-c1@a"] == net.draft.ids["canary-c1@a"] == kept
    assert net.live.ids["canary-c1@b"] != kept and "canary-c1" not in net.live.ids


def test_a_copy_refuses_what_its_servers_would():
    c = Copy(roster=loads(ROSTER))
    # Two ids Xray takes for one: bytes 6 and 7 are ignored.
    twin = c.ids["phone@a"][:14] + ("1111" if c.ids["phone@a"][14:18] != "1111" else "2222") + c.ids["phone@a"][18:]
    with pytest.raises(ValidationError, match="differ only in bytes 6 and 7"):
        Copy(roster=c.roster, keys=c.keys, ids={**c.ids, "laptop@a": twin})
    with pytest.raises(ValidationError, match="goes via a loop back to itself"):
        Copy.model_validate({"roster": {"group": [{"name": "a"}], "relay": [
            {"name": "x", "via": ["y"]}, {"name": "y", "via": ["x"]}]}})
    with pytest.raises(ValidationError, match="Extra inputs"):
        Copy.model_validate({"roster": {}, "id": {}})
    with pytest.raises(ValidationError):
        Settings(valid_days=0)


def test_defaults_are_each_aggregate_s_own():
    a, b = Aggregate(), Aggregate()
    a.observed.health["x"] = {"fails": 1}
    assert b.observed.health == {} and a.draft is not b.draft
    assert a.login.user_handle != b.login.user_handle, "a login of its own, with a handle of its own"


def full() -> Aggregate:
    live = Copy(roster=loads(ROSTER))
    return Aggregate(
        authority=Authority(target="s3://bucket/net", credentials="kind: s3\nsecret: manager\n",
                            key="untrusted comment: minisign secret key\nRWRTY0Iy\n", identity="AGE-SECRET-KEY-1QQQ\n"),
        settings=Settings(valid_days=10), live=live, draft=live.model_copy(deep=True),
        observed=Observed(at=5, facts={"a1": Kept(id="inst_A1", at=5, facts={"domain": "a1.example.net"})},
                          published={"a1": Published(id="inst_A1", serial=3, at=4, expires_at=9, digest="d",
                                                     document={"parameters": {"name": "a"}})},
                          health={"r1": {"fails": 1, "at": 4, "paths": {"reality": 1}}}, events=[[4, "r1", "watched"]]),
        login=Factors(totp=Totp(secret="JBSWY3DPEHPK3PXP", last_step=7)))


def keyring(keys) -> Keyring:
    kms = LockableKeyManagement()
    kms.unlock(keys)
    return Keyring(kms=kms, aead=AesGcmAead(), directory=StaticKeyDirectory(KeyRef(key_id="k1")))


def test_the_whole_aggregate_comes_back_through_the_sealed_store(tmp_path, monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)
    net, path = full(), tmp_path / "network.sealed"
    keys = create_keys(tmp_path / "manager.key", PASS)
    asyncio.run(seal(keyring(keys), path, net.dump()))
    assert not any(s.encode() in path.read_bytes()
                   for s in ("manager", "own-a1", "s3://bucket", net.live.ids["phone@a"], "JBSWY3DPEHPK3PXP"))
    # A restart: the key file opened again, the network read whole.
    back = Aggregate.load(asyncio.run(unseal(keyring(open_keys(tmp_path / "manager.key", PASS)), path)))
    assert back == net
    assert back.live.roster.find("a1").address_since == date(2026, 11, 1), "a date, through JSON"
    assert back.login.user_handle == net.login.user_handle and back.login.totp.last_step == 7


def test_the_sealed_store_of_a_phase_0_setup_opens_as_an_empty_network():
    empty = Aggregate.load({})
    assert empty.model_dump(exclude={"login"}) == Aggregate().model_dump(exclude={"login"}) and empty.login.user_handle
