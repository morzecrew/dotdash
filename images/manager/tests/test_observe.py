import asyncio
import json
import time

import pytest
from dotdash_manager import Refused
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.adapters.sealed import FLOOR, Directory
from dotdash_manager.app import observe
from dotdash_manager.app.aggregate import Aggregate, Copy, Published, Settings
from dotdash_manager.app.apply import preview
from dotdash_manager.app.draft import add_device
from dotdash_manager.app.observe import RENEW_AFTER, Observer, digest, renew_after
from dotdash_manager.app.vault import Vault
from dotdash_manager.core.keys import public_key
from dotdash_manager.core.render import render
from dotdash_manager.core.roster import loads
from forze.application.contracts.crypto import AesGcmAead
from forze.application.execution.context.drainable import Drainables
from forze.application.integrations.crypto import Keyring
from forze_kms.local import LockableKeyManagement

PASS = "correct horse battery staple"
NOW = 1_800_000_000
DAY = 86400
ROSTER = """
[[group]]
name = "a"
devices = ["phone"]
[[server]]
name = "a1"
id = "inst_A1"
key = "RWa"
[[relay]]
name = "r1"
id = "inst_R1"
key = "RWr"
[[relay]]
name = "r2"
id = "inst_R2"
key = "RWs"
[[canary]]
name = "c1"
id = "inst_C1"
key = "RWc"
watches = "r1"
"""
RELAY = {"site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E", "nonce": "0123456789abcdef"}


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)


class Fake:
    """morzer as the observe loop calls it, answering from what the test sets."""

    def __init__(self, facts: dict):
        self.facts, self.rows_, self.serials, self.sent, self.refuse, self.rounds = facts, {}, {}, [], "", 0
        self.newer, self.unread = {}, set()

    def __call__(self, authority, machines):
        self.machines = {m.name: m for m in machines}
        return self

    def gather(self, kept, now):
        self.rounds += 1
        for n, f in self.facts.items():
            kept[n] = {"id": self.machines[n].id, "at": now, "facts": f}
        return dict(self.facts), {"r9": "no facts read: nobody; left out"}

    def rows(self):
        return self.rows_

    def published(self):
        if self.serials is None:
            raise Refused("morzer state ls gave no rows: no target")
        return self.serials

    def publish(self, m, doc, valid_for):
        if self.refuse:
            return 0, self.refuse
        self.sent.append((m.name, doc, valid_for))
        return 100 + len(self.sent), ""


def network(draft: str = ROSTER, auto_apply: bool = False) -> Aggregate:
    live = Copy(roster=loads(ROSTER))
    return Aggregate(authority=Authority(target="file:///t", key="k", identity="i"), live=live,
                     draft=Copy(roster=loads(draft), keys=live.keys, ids=live.ids),
                     settings=Settings(auto_apply=auto_apply))


def facts(net: Aggregate, reading: int = NOW, through: bool = True) -> dict:
    pbk = public_key(net.live.keys["a"]["reality_key"])
    return {"a1": {"domain": "a1.example.net", "https_port": 443, "public_key": pbk, "encryption": "E"},
            "r1": {**RELAY, "entry_host": "203.0.113.1", "name": "r1"},
            "r2": {**RELAY, "entry_host": "203.0.113.2", "name": "r2"},
            "c1": {"checked_at": reading, "internet": True, "targets": {"r1@a": {
                "server": "www.example.net", "address": "203.0.113.1", "paths": {"reality": through}}}}}


def keyring(kms) -> Keyring:
    return Keyring(kms=kms, aead=AesGcmAead(), directory=Directory())


async def unlocked(tmp_path, net: Aggregate) -> Vault:
    kms = LockableKeyManagement()
    v = Vault(tmp_path, kms)
    await v.setup(v.code, PASS, keyring(kms))
    v.network = net
    return v


async def reopened(tmp_path) -> Aggregate:
    kms = LockableKeyManagement()
    v = Vault(tmp_path, kms)
    await v.unlock(PASS, keyring(kms))
    return v.network


def test_a_round_reads_every_machine_and_keeps_what_it_read_sealed(tmp_path):
    async def main():
        net = network(ROSTER + '[[relay]]\nname = "r9"\nid = "inst_R9"\nkey = "RW9"\n')
        mz = Fake(facts(net))
        mz.rows_, mz.serials = {"a1": {"age": "1m0s ago"}}, {"a1": 4}
        v = await unlocked(tmp_path, net)
        await Observer(v, mz, lambda: NOW).observe()
        assert "r9" in mz.machines, "a machine in the draft alone is read too"
        o = (await reopened(tmp_path)).observed
        assert o == v.network.observed and o.at == NOW
        assert set(o.facts) == {"a1", "r1", "r2", "c1"} and o.facts["a1"].id == "inst_A1"
        assert (o.rows, o.serials, o.problems) == ({"a1": {"age": "1m0s ago"}}, {"a1": 4},
                                                   {"r9": "no facts read: nobody; left out"})
        assert o.health["r1"]["paths"] == {"reality": 0} and o.events == [[NOW, "r1", "watched"]]
        assert o.waiting == [] and mz.sent == [], "auto-apply off: nothing published"
    asyncio.run(main())


def test_a_row_whose_read_failed_keeps_the_one_read_before(tmp_path):
    """A read that got no answer is no news of the machine: its release, and
    what documents name by it, stay as they were; one that answered without
    the row drops it."""
    async def main():
        net = network()
        mz = Fake(facts(net))
        mz.rows_ = {"a1": {"age": "1m0s ago", "version": "0.28.0"}, "r1": {"age": "2m0s ago", "version": "0.28.0"}}
        v = await unlocked(tmp_path, net)
        observer = Observer(v, mz, lambda: NOW)
        await observer.observe()
        mz.rows_, mz.unread = {}, {"r1"}
        await observer.observe()
        assert v.network.observed.rows == {"r1": {"age": "2m0s ago", "version": "0.28.0"}}
    asyncio.run(main())


def test_three_readings_through_nothing_burn_a_relay(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network())
        mz = Fake({})
        for i in range(3):
            # A reading read again counts once: two rounds per reading.
            mz.facts = facts(v.network, NOW + i * 3600, through=False)
            for _ in range(2):
                await Observer(v, mz, lambda i=i: NOW + i * 3600 + 60).observe()
        o = v.network.observed
        assert o.health["r1"]["fails"] == 3 and o.out == ["r1"]
        assert [e[2] for e in o.events if e[1] == "r1"] == ["watched", "burnt", "off:reality"]
        assert any(s.startswith("burnt: relay r1") for s in o.verdicts)
    asyncio.run(main())


def test_each_round_keeps_what_it_read_in_the_history(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network())
        f = facts(v.network)
        f["c1"]["targets"]["r1@a"] |= {"latency_ms": {"reality": 140}, "first_ms": {"reality": 410}, "hop_ms": 30,
                                       "cdn": {"c.example.net": False}}
        f["a1"]["upstreams"] = {"upstream-0": {"alive": True, "delay_ms": 12}, "upstream-b1": {"alive": False}}
        f["r1"]["groups"] = {"a": {"state": "live", "servers": {"a1.example.net": True}, "ms": {"a1.example.net": 35}}}
        # A relay from before legs carried their time.
        f["r2"]["groups"] = {"a": {"state": "down", "servers": {"a1.example.net": False}}}
        mz = Fake(f)
        mz.rows_ = {"a1": {"age": "1m0s ago", "stale": False, "services": 3, "running": 3, "problem": ""},
                    "r1": {"age": "4h0m0s ago", "stale": True}}
        for i in range(2):
            await Observer(v, mz, lambda i=i: NOW + 60 * i).observe()
        # A new reading, from a canary whose own network was down: not kept.
        mz.facts["c1"] = {**f["c1"], "checked_at": NOW + 100, "internet": False}
        await Observer(v, mz, lambda: NOW + 120).observe()
        got = await v.history.series(lambda k: k, NOW, NOW + 180, 60)
        assert {k: [b.mean for b in bs] for k, bs in got.items()} == {
            # Once per reading.
            "canary/r1@a/c1/path/reality": [1], "canary/r1@a/c1/ms/reality": [140],
            "canary/r1@a/c1/first/reality": [410], "canary/r1@a/c1/hop": [30],
            "canary/r1@a/c1/cdn/c.example.net": [0],
            # Every round its facts are read.
            "upstream/a1/upstream-0": [1] * 3, "upstream/a1/upstream-0/ms": [12] * 3, "upstream/a1/upstream-b1": [0] * 3,
            "relay/r1/a/a1.example.net": [1] * 3, "relay/r1/a/a1.example.net/ms": [35] * 3,
            "relay/r2/a/a1.example.net": [0] * 3,
            "row/a1/fresh": [1] * 3, "row/r1/fresh": [0] * 3, "row/r2/fresh": [0] * 3, "row/c1/fresh": [0] * 3}
    asyncio.run(main())


def renewing(tmp_path, age: int, draft: str = ROSTER, refuse: str = "", auto_apply: bool = False, **published):
    """A round at NOW with a1's last document published age ago, unchanged
    from what live renders unless published says otherwise."""
    async def main():
        tmp_path.mkdir()
        net = network(draft, auto_apply)
        mz = Fake(facts(net))
        mz.refuse = refuse
        docs, _ = render(net.live.roster, net.live.state(), mz.facts)
        last = {"id": "inst_A1", "serial": 1, "at": NOW - age, "expires_at": NOW - age + 30 * DAY,
                "digest": digest(docs["a1"]), "document": docs["a1"], **published}
        net.observed.published["a1"] = Published(**last)
        v = await unlocked(tmp_path, net)
        await Observer(v, mz, lambda: NOW).observe()
        return mz, docs, (await reopened(tmp_path)).observed
    return asyncio.run(main())


def test_an_unchanged_document_is_renewed_from_live_once_old_enough(tmp_path):
    mz, docs, o = renewing(tmp_path / "young", RENEW_AFTER - 60)
    assert mz.sent == [] and o.published["a1"].serial == 1
    # A device added to the draft goes nowhere with the renewal.
    mz, docs, o = renewing(tmp_path / "old", RENEW_AFTER, ROSTER.replace('["phone"]', '["phone", "tablet"]'))
    assert mz.sent == [("a1", docs["a1"], 30 * DAY)] and "tablet" not in docs["a1"]["secrets"]["vless_clients"]
    assert o.published["a1"].model_dump() == {"id": "inst_A1", "serial": 101, "at": NOW, "expires_at": NOW + 30 * DAY,
                                              "digest": digest(docs["a1"]), "document": docs["a1"]}


def test_with_auto_apply_off_the_last_document_is_renewed_as_it_was(tmp_path):
    old = {"parameters": {"name": "old"}}
    mz, _, o = renewing(tmp_path / "changed", 10 * DAY, digest="another", document=old)
    assert mz.sent == [("a1", old, 30 * DAY)], "not the new render: a change waits for Publish"
    assert (o.published["a1"].document, o.published["a1"].serial) == (old, 101)
    mz, _, _ = renewing(tmp_path / "other", 10 * DAY, id="inst_OLD")
    assert mz.sent == [], "another installation's document is no renewal"


def test_with_auto_apply_on_a_changed_document_goes_out_at_once(tmp_path):
    mz, docs, o = renewing(tmp_path / "x", DAY, auto_apply=True, digest="another", document={"old": "doc"})
    assert ("a1", docs["a1"], 30 * DAY) in mz.sent and o.published["a1"].digest == digest(docs["a1"])
    assert {n for n, _, _ in mz.sent} == {"a1", "r1", "r2", "c1"}, "and every live machine's first"


def test_auto_apply_publishes_what_the_canaries_change_and_never_the_draft(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network(ROSTER.replace('["phone"]', '["phone", "tablet"]'), auto_apply=True))
        mz = Fake({})
        for i in range(4):
            mz.facts = facts(v.network, NOW + i * 3600, through=i == 0)
            await Observer(v, mz, lambda i=i: NOW + i * 3600 + 60).observe()
        # Every live machine's first, then a1's once r1 burns: its relay_flags take r1's paths off.
        assert [n for n, _, _ in mz.sent] == ["a1", "r1", "r2", "c1", "a1"]
        assert "r1 off=" in mz.sent[-1][1]["parameters"]["relay_flags"]
        assert not [n for n, doc, _ in mz.sent if "tablet" in json.dumps(doc)], "the draft's device goes nowhere"
        assert v.network.observed.published["a1"].document == mz.sent[-1][1]
        # Each auto-apply says what set it off.
        assert [d.reason for d in v.network.observed.deployments] == [
            "r1 watched; first document for a1, r1, r2, c1", "r1 burnt; r1's reality off"]
    asyncio.run(main())


def test_auto_apply_renders_as_the_preview_does_a_failing_server_last(tmp_path, monkeypatch):
    from dotdash_manager.app import apply as apply_mod
    seen, real = [], apply_mod.render
    monkeypatch.setattr(apply_mod, "render", lambda *a, **k: (seen.append(a[7]), real(*a, **k))[1])

    async def main():
        net = network(auto_apply=True)
        # Burnt by its canaries long ago: health.failing names it, and none watches it now.
        net.observed.health["a1"] = {"fails": 99, "at": NOW}
        v = await unlocked(tmp_path, net)
        await Observer(v, Fake(facts(v.network)), lambda: NOW).observe()
    asyncio.run(main())
    assert seen == [{"a1"}]


def test_with_auto_apply_off_what_the_canaries_change_waits(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network())
        mz = Fake({})
        for i in range(4):
            mz.facts = facts(v.network, NOW + i * 3600, through=i == 0)
            await Observer(v, mz, lambda i=i: NOW + i * 3600 + 60).observe()
        assert mz.sent == [] and v.network.observed.out == ["r1"]
    asyncio.run(main())


def test_the_servers_sent_hello_split_keep_being_sent_it(tmp_path):
    async def main():
        net = network()
        v, mz = await unlocked(tmp_path, net), Fake({})
        mz(net.authority, net.machines())
        live, o, f = net.live.roster, net.observed, facts(net)
        send = lambda docs: Observer(v, mz).send(mz, live, o, {"a1": docs["a1"]}, DAY, NOW, "auto-apply")
        docs, _ = render(live, net.live.state(o.split), f, split={"a1"})
        await send(docs)
        assert docs["a1"]["parameters"]["hello_split"] == "true" and o.split == ["a1"]
        # The split over: false, which a1 then keeps getting, so its document doesn't change again.
        docs, _ = render(live, net.live.state(o.split), f)
        await send(docs)
        assert docs["a1"]["parameters"]["hello_split"] == "false" and o.split == ["a1"]
        assert render(live, net.live.state(o.split), f)[0]["a1"] == docs["a1"]
        assert "hello_split" not in render(live, net.live.state([]), f)[0]["a1"]["parameters"], \
            "never sent it: a server released before it refuses it"
    asyncio.run(main())


def test_a_failed_renewal_is_said_and_keeps_the_last(tmp_path):
    _, _, o = renewing(tmp_path / "x", 10 * DAY, refuse="the target said no")
    assert o.published["a1"].serial == 1
    assert "a1: renewing its document failed, which expires 2027-02-04 08:00 UTC: the target said no" in o.verdicts


def test_renewals_come_every_three_days_or_half_a_short_validity():
    assert renew_after(30 * DAY) == RENEW_AFTER == 3 * DAY and renew_after(DAY) == DAY // 2


def test_state_ls_failing_keeps_the_last_serials_and_says_so(tmp_path):
    async def main():
        net = network()
        net.observed.serials = {"a1": 3}
        mz = Fake(facts(net))
        mz.serials = None
        v = await unlocked(tmp_path, net)
        await Observer(v, mz, lambda: NOW).observe()
        assert v.network.observed.serials == {"a1": 3}
        assert "morzer state ls gave no rows: no target" in v.network.observed.verdicts
    asyncio.run(main())


def test_nothing_is_read_before_the_authority_is_set(tmp_path):
    async def main():
        v = await unlocked(tmp_path, Aggregate())
        before, mz = v.network.model_copy(deep=True), Fake({})
        await Observer(v, mz).observe()
        assert mz.rounds == 0 and v.network == before
    asyncio.run(main())


class Context:
    def __init__(self):
        self.drainables = Drainables()


def test_the_loop_rounds_at_once_then_every_interval_until_shutdown(tmp_path, monkeypatch):
    monkeypatch.setattr(observe.Observer, "every", lambda self: 0.05)

    async def main():
        v = await unlocked(tmp_path, network())
        mz, ctx = Fake(facts(v.network)), Context()
        o = Observer(v, mz)
        o.start(ctx)
        o.start(ctx)  # once, though unlocked twice
        # Three rounds, however slow the runner: 0.15 s on a quiet one.
        for _ in range(100):
            if mz.rounds >= 3:
                break
            await asyncio.sleep(0.05)
        assert mz.rounds >= 3 and ctx.drainables.loops == (o.control,)
        stopped = await ctx.drainables.stop_all(grace=2)
        assert stopped.count == 1 and not o.control.running
        rounds = mz.rounds
        await asyncio.sleep(0.1)
        assert mz.rounds == rounds
    asyncio.run(main())


def test_a_failed_round_does_not_stop_the_loop(tmp_path, monkeypatch):
    monkeypatch.setattr(observe.Observer, "every", lambda self: 0.05)

    async def main():
        v = await unlocked(tmp_path, network())
        mz = Fake({})

        def gather(kept, now):
            mz.rounds += 1
            raise RuntimeError("boom")
        mz.gather = gather
        o, ctx = Observer(v, mz), Context()
        o.start(ctx)
        await asyncio.sleep(0.2)
        assert mz.rounds >= 2
        await ctx.drainables.stop_all(grace=2)
    asyncio.run(main())


def test_after_a_publish_rounds_come_every_fast_until_each_machine_took_it(tmp_path, monkeypatch):
    """Every FAST while a machine sent a document hasn't said in its row that
    it applied or refused it, for HURRY at most; else every INTERVAL."""
    monkeypatch.setattr(observe, "INTERVAL", 3600)
    monkeypatch.setattr(observe, "FAST", 0.02)
    skew = [0]

    async def rounds_in(mz, seconds: float) -> int:
        before = mz.rounds
        await asyncio.sleep(seconds)
        return mz.rounds - before

    async def rounds_come(mz, n: int) -> bool:
        """Whether n more rounds come within 2 seconds, which INTERVAL never
        gives: each FAST apart, however slow the runner's rounds are."""
        before, end = mz.rounds, time.monotonic() + 2
        while mz.rounds - before < n and time.monotonic() < end:
            await asyncio.sleep(0.01)
        return mz.rounds - before >= n

    async def publish(o, v):
        p, _ = preview(v.network)
        return await o.publish(p.revision, p.digest)

    async def main():
        net = network()
        net.settings.recovery = "age1" + "q" * 58
        v = await unlocked(tmp_path, net)
        mz, ctx = Fake(facts(net)), Context()
        o = Observer(v, mz, lambda: time.time() + skew[0])
        o.start(ctx)
        await asyncio.sleep(0.1)
        assert mz.rounds == 1 and await rounds_in(mz, 0.1) == 0, "at once, then INTERVAL"
        sent = await publish(o, v)
        assert o.awaited == {s.name: s.serial for s in sent} and len(sent) == 4
        assert await rounds_come(mz, 3)
        row = {"age": "1m0s ago", "stale": False, "services": 1, "running": 1, "problem": ""}
        took = lambda s, k: {**row, "sync": {"applied": None, "refused": None, k: {"serial": s.serial}}}
        mz.rows_ = {s.name: took(s, "refused" if s.name == "c1" else "applied") for s in sent}
        await asyncio.sleep(0.1)
        assert o.awaited == {} and await rounds_in(mz, 0.1) == 0, "applied or refused, each took it"
        # One that never says: every FAST for HURRY at most.
        mz.rows_ = {}
        add_device(v.network, "tablet", "a", False)
        await publish(o, v)
        assert await rounds_come(mz, 2)
        skew[0] = observe.HURRY + 1
        await asyncio.sleep(0.05)
        assert o.awaited and await rounds_in(mz, 0.1) == 0
        await ctx.drainables.stop_all(grace=2)
    asyncio.run(main())


def test_a_burnt_relay_renamed_stays_burnt_and_only_its_canarys_line_changes(tmp_path):
    """Renamed between rounds, a relay keeps its facts, its record and its
    place in the servers' documents: auto-apply sends its canary the line
    naming it anew, and nothing else changes."""
    async def main():
        v = await unlocked(tmp_path, network(auto_apply=True))
        mz, ob = Fake({}), Observer(v, Fake({}), lambda: NOW + 3 * 3600 + 120)
        for i in range(4):
            mz.facts = facts(v.network, NOW + i * 3600, through=i == 0)
            await Observer(v, mz, lambda i=i: NOW + i * 3600 + 60).observe()
        a1, sent = mz.sent[-1][1], len(mz.sent)
        await ob.rename("r1", "edge", False)
        net = v.network
        assert (net.live.roster.find("edge").folder, net.observed.health["edge"]["fails"]) == ("r1", 3)
        assert net.observed.out == ["edge"] and "r1" not in net.observed.facts
        # Its row and facts come from its folder, as the machine's name in the fake.
        mz.facts = {("edge" if n == "r1" else n): f for n, f in facts(net, NOW + 4 * 3600, through=False).items()}
        await Observer(v, mz, lambda: NOW + 4 * 3600 + 60).observe()
        assert [n for n, _, _ in mz.sent[sent:]] == ["c1"], "the servers' documents stay as they were"
        assert "canary/1 edge@a " in json.dumps(mz.sent[-1][1]) and net.observed.published["a1"].document == a1
        assert net.observed.deployments[-1].reason == "r1 renamed edge"
        assert net.observed.former_at == {"r1": NOW + 3 * 3600 + 120}
        assert v.network.observed.health["edge"]["fails"] == 3
    asyncio.run(main())


def load(total: int, idle: int, si: int, steal: int, available: int = 400) -> dict:
    return {"cores": 1, "cpu": {"total": total, "idle": idle, "si": si, "steal": steal},
            "mem": {"total": 1000, "available": available}}


def test_a_machines_cpu_and_memory_are_kept_once_per_facts_window(tmp_path):
    """Two facts 300 s apart give the window's shares; the same facts read
    again, a reboot, and a machine without load give nothing."""
    async def main():
        v = await unlocked(tmp_path, network())
        f = facts(v.network)
        mz = Fake({**f, **{n: {**f[n], "load": load(10_000, 5_000, 500, 100)} for n in ("a1", "r1", "c1")}})
        await Observer(v, mz, lambda: NOW).observe()
        later = {**f, **{n: {**f[n], "load": load(11_000, 5_250, 620, 130)} for n in ("a1", "r1", "c1")}}
        for i, got in enumerate([later, later, {**f, "a1": {**f["a1"], "load": load(500, 200, 10, 1)}}]):
            mz.facts = got
            await Observer(v, mz, lambda i=i: NOW + 300 + i * 60).observe()
        got = await v.history.series(lambda k: k if k.split("/")[0] in ("cpu", "mem") else None, NOW, NOW + 600, 60)
        assert {k: [b.mean for b in bs] for k, bs in got.items()} == {
            k: [x] for n in ("a1", "r1", "c1")
            for k, x in {f"cpu/{n}": 75, f"cpu/{n}/si": 12, f"cpu/{n}/steal": 3, f"mem/{n}": 60}.items()}
    asyncio.run(main())


def test_load_is_clamped_and_needs_both_sides():
    old = load(1000, 500, 0, 0)
    assert observe.load("a1", None, old) == observe.load("a1", old, {"cores": 1}) == {}
    assert observe.load("a1", old, {**load(1100, 700, 300, -50), "mem": {"total": 1000, "available": 2000}}) == \
        {"cpu/a1": 0, "cpu/a1/si": 100, "cpu/a1/steal": 0, "mem/a1": 0}
    assert observe.load("a1", old, {**load(1100, 550, 0, 0), "mem": {"total": 0, "available": 0}}) == {}
    assert observe.load("a1", old, {**old, "cpu": {**old["cpu"], "total": "1100"}}) == {}


def test_devices_and_their_traffic_are_kept_in_the_history_round_by_round(tmp_path):
    async def main():
        v = await unlocked(tmp_path, network())
        f = facts(v.network)
        f["r1"]["groups"] = {"a": {"state": "live", "servers": {"a1.example.net": True}, "devices": 4}}
        f["r1"]["addresses"] = {"at": NOW, "devices": {"phone": 1, "pad": 2, "relay-r2": 1}}
        f["a1"]["traffic"] = {"started": NOW - 3600, "devices": {"phone": 1000, "relay-r1": 500}}
        mz = Fake(f)
        await Observer(v, mz, lambda: NOW).observe()
        mz.facts = {**f, "a1": {**f["a1"], "traffic": {"started": NOW - 3600,
                                                       "devices": {"phone": 1500, "relay-r1": 700, "pad": 10}}}}
        await Observer(v, mz, lambda: NOW + 60).observe()
        # Xray restarted: its counters from zero.
        mz.facts = {**f, "a1": {**f["a1"], "traffic": {"started": NOW + 100, "devices": {"phone": 30}}}}
        await Observer(v, mz, lambda: NOW + 120).observe()
        got = await v.history.series(lambda k: k if k.split("/")[0] in ("devices", "connected", "traffic") else None,
                                     NOW, NOW + 180, 60)
        assert {k: [b.mean for b in bs] for k, bs in got.items()} == {
            "devices/r1/a": [4] * 3, "connected/r1": [2] * 3,
            # The first read starts the counters: nothing before them to tell.
            "traffic/a1": [710, 30]}
    asyncio.run(main())
