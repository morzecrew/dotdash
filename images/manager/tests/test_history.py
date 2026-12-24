import asyncio
import os
import time

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.history import DAY, HOUR, Bucket, History
from dotdash_manager.adapters.sealed import FLOOR, Directory
from dotdash_manager.app.vault import Vault
from forze.application.contracts.crypto import AesGcmAead
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException
from forze_kms.local import LockableKeyManagement
from test_api import started

PASS = "correct horse battery staple"
# In the past: forze sums up an hour only once the clock is past it.
H0 = int(time.time()) - 100 * DAY - int(time.time()) % DAY
ALL = lambda key: key  # noqa: E731


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)


def keyring(keys: dict) -> Keyring:
    kms = LockableKeyManagement()
    kms.unlock(keys)
    return Keyring(kms=kms, aead=AesGcmAead(), directory=Directory())


async def opened(path, keys) -> History:
    h = History(path)
    await h.open(keyring(keys))
    return h


def run(f):
    return asyncio.run(f())


def near(got: Bucket, at, n, mean, p50, p90, top):
    """Count, mean and max exact; the median and p90 within forze's 5%."""
    assert (got.at, got.n, got.max) == (at, n, top) and got.mean == pytest.approx(mean, abs=1e-3), got
    assert got.p50 == pytest.approx(p50, rel=0.05) and got.p90 == pytest.approx(p90, rel=0.05), got


def test_nothing_in_the_file_names_a_machine_or_a_value(tmp_path):
    async def main():
        h = await opened(tmp_path, {"k1": os.urandom(32)})
        for i in range(120):  # two hours, so the first is summed up too
            await h.append(H0 + 60 * i, {"canary/hidden-relay@grp/watcher/path/reality": 1,
                                         "relay/hidden-relay/grp/203.0.113.77/ms": 987654})
        assert len((await h.series(ALL, H0, H0 + 2 * HOUR, HOUR))["canary/hidden-relay@grp/watcher/path/reality"]) == 2
    run(main)
    raw = (tmp_path / "history.db").read_bytes()
    for clear in (b"hidden-relay", b"watcher", b"203.0.113.77", b"987654", b"canary", b"reality"):
        assert clear not in raw, clear


def test_locked_it_writes_nothing(tmp_path):
    h = History(tmp_path)
    for call in (h.append(H0, {"row/a1/fresh": 1}), h.series(ALL, H0, H0 + DAY, 60)):
        with pytest.raises(CoreException) as e:
            asyncio.run(call)
        assert e.value.code == "manager.locked"
    assert not (tmp_path / "history.db").exists()


def test_rounds_are_summed_up_by_hour_and_each_kept_as_long_as_it_should(tmp_path):
    async def main():
        h = await opened(tmp_path, {"k1": os.urandom(32)})
        for i in range(120):
            await h.append(H0 + 60 * i, {"x/ms": i % 60 + 1, "x/ok": int(i % 4 != 0)})
        await h.append(H0 + 2 * HOUR, {"x/ms": 500})
        # Rounds, step under an hour: each from the rounds themselves.
        five = await h.series(ALL, H0, H0 + HOUR, 300)
        # forze's quantiles are of rank q·(n - 1), rounded down: of 1 to 5, 3 and 4.
        near(five["x/ms"][0], H0, 5, 3.0, 3, 4, 5)
        assert len(five["x/ms"]) == 12
        # Hours: the two over from their sums, the one under way from its rounds.
        hours = (await h.series(ALL, H0, H0 + 3 * HOUR, HOUR))["x/ms"]
        assert len(hours) == 3
        near(hours[0], H0, 60, 30.5, 30, 54, 60)
        near(hours[1], H0 + HOUR, 60, 30.5, 30, 54, 60)
        near(hours[2], H0 + 2 * HOUR, 1, 500, 500, 500, 500)
        assert [b.mean for b in (await h.series(ALL, H0, H0 + 3 * HOUR, HOUR))["x/ok"]] == [0.75, 0.75]
        two = (await h.series(ALL, H0, H0 + 3 * HOUR, 2 * HOUR))["x/ms"]
        near(two[0], H0, 120, 30.5, 30, 54, 60)
        near(two[1], H0 + 2 * HOUR, 1, 500, 500, 500, 500)
        # Past a week the rounds are gone and the hours stay, for 90 days.
        await h.append(H0 + 8 * DAY, {"x/ms": 1})
        assert len((await h.series(ALL, H0, H0 + 3 * HOUR, HOUR))["x/ms"]) == 3
        await h.append(H0 + 91 * DAY, {"x/ms": 1})
        assert await h.series(ALL, H0, H0 + 3 * HOUR, HOUR) == {}
        # A name for some keys alone, and several keys as one; end rounded up to a step.
        await h.append(H0 + 91 * DAY + 60, {"a/1": 1, "a/2": 0, "b/1": 1})
        got = await h.series(lambda k: k[0] if k[0] == "a" else None, H0 + 91 * DAY + 60, H0 + 91 * DAY + 61, 60)
        assert list(got) == ["a"] and (got["a"][0].n, got["a"][0].mean, got["a"][0].max) == (2, 0.5, 1)
    run(main)


def test_it_survives_a_restart_and_sets_aside_a_file_it_cant_open(tmp_path):
    keys = {"k1": os.urandom(32)}

    async def main():
        # One client holds the file in a process (forze's sqlite_store_busy): each restart closes the one before.
        first = await opened(tmp_path, keys)
        await first.append(H0, {"row/a1/fresh": 1})
        await first.client.close()
        # A restart: a new keyring, from the same master key.
        again = await opened(tmp_path, keys)
        assert (await again.series(ALL, H0, H0 + 60, 60))["row/a1/fresh"][0].n == 1
        await again.client.close()
        # Another master key: set aside, and a new one in its place.
        other = await opened(tmp_path, {"k1": os.urandom(32)})
        assert await other.series(ALL, H0, H0 + 60, 60) == {}
        await other.append(H0, {"row/a1/fresh": 0})
        assert (await other.series(ALL, H0, H0 + 60, 60))["row/a1/fresh"][0].mean == 0
        await other.client.close()
    run(main)
    assert len(list(tmp_path.glob("history.db.unreadable-*"))) == 1
    for aside in tmp_path.glob("history.db.unreadable-*"):
        aside.unlink()

    (tmp_path / "history.db").write_bytes(b"not a database at all" * 100)

    async def damaged():
        h = await opened(tmp_path, keys)
        await h.append(H0, {"row/a1/fresh": 1})
        assert list(await h.series(ALL, H0, H0 + 60, 60)) == ["row/a1/fresh"]
    run(damaged)
    [aside] = tmp_path.glob("history.db.unreadable-*")
    assert aside.read_bytes().startswith(b"not a database")


def test_a_new_passphrase_seals_the_history_again(tmp_path):
    def ring(kms):
        return Keyring(kms=kms, aead=AesGcmAead(), directory=Directory())

    async def main():
        kms = LockableKeyManagement()
        v = Vault(tmp_path, kms)
        await v.setup(v.code, PASS, ring(kms))
        for i in range(90):
            await v.history.append(H0 + 60 * i, {"row/a1/fresh": 1})
        await v.change_passphrase(PASS + " again")
        await v.history.client.close()  # the process exits
        kms = LockableKeyManagement()
        w = Vault(tmp_path, kms)
        await w.unlock(PASS + " again", ring(kms))
        got = await w.history.series(ALL, H0, H0 + 2 * HOUR, HOUR)
        assert [b.n for b in got["row/a1/fresh"]] == [60, 30]
    run(main)
    assert not list(tmp_path.glob("history.db.unreadable-*"))


def test_a_new_passphrase_cut_short_before_the_history_is_sealed_again_starts_a_new_one(tmp_path):
    def ring(kms):
        return Keyring(kms=kms, aead=AesGcmAead(), directory=Directory())

    async def cut():
        raise KeyboardInterrupt

    async def main():
        kms = LockableKeyManagement()
        v = Vault(tmp_path, kms)
        await v.setup(v.code, PASS, ring(kms))
        await v.history.append(H0, {"row/a1/fresh": 1})
        v.history.reencrypt = cut
        with pytest.raises(KeyboardInterrupt):
            await v.change_passphrase(PASS + " again")
        await v.history.client.close()  # the process dies there
        kms = LockableKeyManagement()
        w = Vault(tmp_path, kms)
        await w.unlock(PASS + " again", ring(kms))
        # The rounds before are sealed under the key that went: set aside, and rounds are kept again.
        await w.history.append(H0 + 60, {"row/a1/fresh": 1})
        assert [b.n for b in (await w.history.series(ALL, H0, H0 + 120, 60))["row/a1/fresh"]] == [1]
        await w.history.client.close()
    run(main)
    assert len(list(tmp_path.glob("history.db.unreadable-*"))) == 1


def test_the_route_filters_by_machine_and_group_and_caps_its_range(tmp_path):
    with started(tmp_path) as c:
        assert c.get("/api/history", params={"machine": "r1"}).status_code == 503
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        at = int(time.time()) - 120
        c.portal.call(c.app.state.vault.history.append, at, {
            "canary/r1@a/c1/path/reality": 1, "canary/r1@a/c1/ms/reality": 120, "canary/r1@b/c2/path/reality": 0,
            "canary/r1@a/c1/cdn/c.example.net": 1, "canary/r10@a/c1/path/reality": 1,
            "relay/r1/a/s.example.net": 1, "relay/r1/a/s.example.net/ms": 30, "relay/r1/b/t.example.net": 0,
            "upstream/a1/upstream-0": 1, "upstream/a1/upstream-0/ms": 15, "row/r1/fresh": 1, "row/a1/fresh": 0})
        r = c.get("/api/history", params={"machine": "r1"}).json()
        assert r["step"] == 300 and r["end"] - r["start"] >= DAY and r["start"] % 300 == 0
        s = r["series"]
        assert set(s) == {"path/reality", "path/reality/ms", "cdn/c.example.net", "leg/a/s.example.net",
                          "leg/a/s.example.net/ms", "leg/b/t.example.net", "fresh"}
        assert (s["path/reality"][0]["n"], s["path/reality"][0]["mean"]) == (2, 0.5)
        point = s["path/reality/ms"][0]
        assert {k: point[k] for k in ("at", "n", "mean", "max")} == {"at": at - at % 300, "n": 1, "mean": 120, "max": 120}
        assert point["p50"] == pytest.approx(120, rel=0.05) and point["p90"] == pytest.approx(120, rel=0.05)
        s = c.get("/api/history", params={"machine": "r1", "group": "a"}).json()["series"]
        assert s["path/reality"][0]["mean"] == 1 and "leg/b/t.example.net" not in s and "fresh" in s
        # One canary's readings alone: another's, far from it, would mix into its latencies.
        s = c.get("/api/history", params={"machine": "r1", "canary": "c2"}).json()["series"]
        assert s["path/reality"][0]["mean"] == 0 and "path/reality/ms" not in s and "cdn/c.example.net" not in s
        assert "leg/a/s.example.net" in s and "fresh" in s, "its own series stay, which no canary reads"
        # A canary's page: its own readings, by the target each is of.
        s = c.get("/api/history", params={"machine": "c1"}).json()["series"]
        assert set(s) == {"path/r1@a/reality", "path/r1@a/reality/ms", "cdn/r1@a/c.example.net",
                          "path/r10@a/reality"}
        assert c.get("/api/history", params={"machine": "c2", "group": "a"}).json()["series"] == {}
        assert set(c.get("/api/history", params={"machine": "c2"}).json()["series"]) == {"path/r1@b/reality"}
        s = c.get("/api/history", params={"machine": "a1", "span": 7 * DAY}).json()
        assert s["step"] == HOUR and set(s["series"]) == {"upstream/upstream-0", "upstream/upstream-0/ms", "fresh"}
        for bad in ({"machine": "R1;"}, {"machine": "r1", "group": "A"}, {"machine": "r1", "canary": "C;"},
                    {"machine": "r1", "span": 91 * DAY},
                    {"machine": "r1", "step": 59}):
            assert c.get("/api/history", params=bad).status_code == 422, bad
        for bad in ({"span": DAY, "step": 60}, {"span": 8 * DAY, "step": 600}):
            r = c.get("/api/history", params={"machine": "r1", **bad})
            assert r.status_code == 422 and r.headers["x-error-code"] == "manager.invalid", bad
        c.cookies.clear()
        assert c.get("/api/history", params={"machine": "r1"}).status_code == 401


def test_after_a_week_off_the_route_reads_the_rounds_since(tmp_path):
    """A step under an hour over a span whose rounds are gone, and hours kept
    from before them: the rounds since, at that step (forze#1038)."""
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        now = int(time.time())
        for at in [now - 20 * DAY + 60 * i for i in range(120)] + [now - 4 * HOUR + 60 * i for i in range(200)]:
            c.portal.call(c.app.state.vault.history.append, at, {"row/r1/fresh": 1})
        r = c.get("/api/history", params={"machine": "r1"}).json()
        assert r["step"] == 300 and r["start"] % 300 == 0 and sum(b["n"] for b in r["series"]["fresh"]) == 200


def test_a_machines_history_goes_on_across_renames_as_target_and_as_canary(tmp_path):
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        c.post("/api/groups", json={"name": "a"})
        c.post("/api/machines", json={"name": "r1", "settings": {"kind": "relay", "groups": None}})
        c.post("/api/machines", json={"name": "c1", "settings": {"kind": "canary", "watches": ["r1"]}})
        at = int(time.time()) - 600
        h = c.app.state.vault.history

        def points(relay: str, canary: str, ok: int) -> dict:
            return {f"canary/{relay}@a/{canary}/path/reality": ok, f"relay/{relay}/a/s.example.net": ok,
                    f"row/{relay}/fresh": ok, f"row/{canary}/fresh": ok}

        c.portal.call(h.append, at, points("r1", "c1", 1))
        # Renamed twice, the canary once; another relay takes a name later.
        c.post("/api/machines/r1/rename", json={"name": "edge"})
        c.portal.call(h.append, at + 60, points("edge", "c1", 0))
        c.post("/api/machines/c1/rename", json={"name": "watcher"})
        c.post("/api/machines/edge/rename", json={"name": "edge2"})
        c.portal.call(h.append, at + 120, points("edge2", "watcher", 1))
        assert c.app.state.vault.network.observed.former == {"r1": "edge2", "edge": "edge2", "c1": "watcher"}

        def series(**params) -> dict:
            # The means come rounded to 3 places (adapters.history).
            return {n: (sum(b["n"] for b in bs), round(sum(b["mean"] * b["n"] for b in bs), 2))
                    for n, bs in c.get("/api/history", params=params).json()["series"].items()}

        # One query: the points from before each rename and after, as one series each.
        assert series(machine="edge2") == {"path/reality": (3, 2), "leg/a/s.example.net": (3, 2), "fresh": (3, 2)}
        assert series(machine="edge2", canary="watcher")["path/reality"] == (3, 2)
        assert series(machine="watcher") == {"path/edge2@a/reality": (3, 2), "fresh": (3, 2)}
        assert series(machine="r1") == {} and series(machine="c1") == {}
        # Each rename, as History marks it: when, from which name to which.
        renames = c.get("/api/history", params={"machine": "edge2"}).json()["renames"]
        assert [(r["was"], r["name"]) for r in renames] == [("r1", "edge"), ("edge", "edge2")]
        assert at < renames[0]["at"] <= renames[1]["at"] <= int(time.time())
        assert [(r["was"], r["name"]) for r in c.get("/api/history", params={"machine": "watcher"}).json()["renames"]] \
            == [("c1", "watcher")]
        # A former name taken by another machine (not its first, its folder's) reads as that one's.
        assert c.post("/api/machines", json={"name": "edge", "settings": {"kind": "relay", "groups": None}}).is_success
        assert series(machine="edge")["fresh"] == (1, 0) and series(machine="edge2")["fresh"] == (2, 2)
        assert c.get("/api/history", params={"machine": "edge"}).json()["renames"] == []
        assert c.get("/api/history", params={"machine": "edge2"}).json()["renames"] == renames, "its markers stay"


def test_the_fleets_trends_are_every_canarys_path_readings_as_one_with_the_period_before(tmp_path):
    from dotdash_manager.app.views import history_name

    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        end = int(time.time())
        cut = -(-end // HOUR) * HOUR - DAY
        h = c.app.state.vault.history
        c.portal.call(h.append, end - 600, {
            "canary/r1@a/c1/path/reality": 1, "canary/r1@a/c1/path/xhttp": 1, "canary/a1@a/c2/path/reality": 1,
            "canary/r1@a/c1/ms/reality": 40, "canary/r1@a/c1/ms/xhttp": 50, "canary/a1@a/c2/ms/reality": 60,
            # A CDN, an upstream and a row are no path.
            "canary/r1@a/c1/cdn/cdn.example.net": 0, "upstream/a1/upstream-0": 0, "row/a1/fresh": 0})
        c.portal.call(h.append, cut - 2 * HOUR, {"canary/r1@a/c1/path/reality": 0, "canary/r1@b/c1/path/reality": 1,
                                                 "canary/r1@b/c1/ms/reality": 100})
        c.portal.call(h.append, cut - DAY - HOUR, {"canary/r1@a/c1/path/reality": 0})
        got = c.get("/api/history/fleet").json()
        week = c.get("/api/history/fleet", params={"span": 7 * DAY}).json()
        assert c.get("/api/history/fleet", params={"span": 31 * DAY}).status_code == 422
    assert (got["span"], got["step"], got["start"]) == (DAY, HOUR, cut)
    assert [(p["n"], p["mean"]) for p in got["success"]] == [(3, 1.0)] and len(got["latency"]) == 1
    assert got["now"]["readings"] == 3 and got["now"]["success"] == 1.0
    assert got["now"]["latency_ms"] == pytest.approx(50, rel=0.05)
    assert got["before"] == {"readings": 2, "success": 0.5, "latency_ms": pytest.approx(100, rel=0.05),
                             "bytes": None}, \
        "a day before it, not two"
    assert week["step"] == 7 * HOUR and week["now"]["readings"] == 6 and week["before"]["readings"] == 0
    # A server's or relay's devices and traffic, on its page.
    name = history_name("r1", group="a")
    assert [name(k) for k in ("devices/r1/a", "devices/r1/b", "connected/r1", "traffic/r1", "traffic/r2")] == \
        ["devices/a", None, "connected", "traffic", None]
    # Its host's CPU and memory, across a rename too.
    name = history_name("r1", former={"old": "r1"})
    assert [name(k) for k in ("cpu/r1", "cpu/r1/si", "cpu/old/steal", "mem/old", "mem/r2")] == \
        ["cpu", "cpu/si", "cpu/steal", "mem", None]


def test_the_fleets_traffic_is_what_the_servers_devices_moved_a_relays_own_count_left_out(tmp_path):
    from dotdash_manager.app.aggregate import Aggregate, Copy
    from dotdash_manager.core.roster import loads

    roster = loads('subscription = true\n[[group]]\nname = "a"\ndevices = ["phone"]\n[[server]]\nname = "a1"\n'
                   '[[relay]]\nname = "r1"\n')
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        live = Copy(roster=roster)
        net = Aggregate(live=live, draft=Copy(roster=roster, keys=live.keys, ids=live.ids))
        net.observed.former = {"old": "a1", "r1": "a1"}
        c.app.state.vault.network = net
        end, h = int(time.time()), c.app.state.vault.history
        # a1's rounds, its name before a rename, and r1's own count, which a1 counts again: left out, as is
        # a former name another machine has now. Oldest first: the store refuses a point in a bucket rolled up.
        c.portal.call(h.append, end - DAY - 2 * HOUR, {"traffic/a1": 4000})
        c.portal.call(h.append, end - 900, {"traffic/a1": 1000, "traffic/old": 2000, "traffic/r1": 500})
        c.portal.call(h.append, end - 600, {"traffic/a1": 3000})
        got = c.get("/api/history/fleet").json()
    assert sum(p["mean"] * p["n"] for p in got["traffic"]) == 6000
    assert (got["now"]["bytes"], got["before"]["bytes"]) == (6000, 4000)
    assert got["now"]["readings"] == 0 and got["now"]["success"] is None


def test_the_machines_list_carries_each_ones_share_through_over_the_last_day(tmp_path):
    from dotdash_manager.app.aggregate import Aggregate, Copy
    from dotdash_manager.core.roster import loads

    roster = loads('subscription = true\n[[group]]\nname = "a"\ndevices = ["phone"]\n'
                   '[[server]]\nname = "a1"\n[[server]]\nname = "a2"\n'
                   '[[relay]]\nname = "r1"\n[[canary]]\nname = "c1"\nwatches = ["a1", "r1"]\n'
                   '[[canary]]\nname = "c2"\nwatches = ["r1"]\n[[client]]\nname = "home"\ndevice = "phone@a"\n')
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        live = Copy(roster=roster)
        c.app.state.vault.network = Aggregate(live=live, draft=Copy(roster=roster, keys=live.keys, ids=live.ids))
        now, h = int(time.time()), c.app.state.vault.history
        c.portal.call(h.append, now - 600, {
            "canary/a1@a/c1/path/reality": 1, "canary/a1@a/c1/path/xhttp": 0, "canary/r1@a/c1/path/reality": 1,
            "canary/r1@a/c2/path/reality": 0,
            # A CDN's reading and a latency are no path's.
            "canary/r1@a/c1/cdn/q.example.net": 0, "canary/r1@a/c1/ms/reality": 40})
        c.portal.call(h.append, now - 3 * HOUR, {"canary/r1@a/c2/path/reality": 1})
        # Older than a day: left out.
        c.portal.call(h.append, now - 2 * DAY, {"canary/a1@a/c1/path/reality": 0})
        got = {m["name"]: m for m in c.get("/api/machines").json()}
    known = lambda trend: [x for x in trend if x is not None]  # noqa: E731
    # A server's and a relay's: every canary's readings of its paths; a canary's: its own, of every target.
    assert {n: got[n]["through"] for n in got} == {"a1": 0.5, "a2": None, "r1": 0.6667, "c1": 0.6667, "c2": 0.5,
                                                   "home": None}
    assert len(got["r1"]["trend"]) in (24, 25) and known(got["r1"]["trend"]) == [1.0, 0.5], "by the hour, oldest first"
    assert known(got["c2"]["trend"]) == [1.0, 0.0] and known(got["a1"]["trend"]) == [0.5]
    assert got["a2"]["trend"] == [] and got["home"]["trend"] == [], "nothing read, a client: none"
