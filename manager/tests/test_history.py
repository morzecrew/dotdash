import asyncio
import os
import time

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.history import DAY, HOUR, Bucket, History, merge, summary
from dotdash_manager.adapters.sealed import FLOOR
from dotdash_manager.app.vault import Vault
from forze.application.contracts.crypto import AesGcmAead, KeyRef, StaticKeyDirectory
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException
from forze_kms.local import LockableKeyManagement
from test_api import started

PASS = "correct horse battery staple"
H0 = 1_800_000_000 - 1_800_000_000 % DAY
ALL = lambda key: key  # noqa: E731


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)


def keyring(keys: dict) -> Keyring:
    kms = LockableKeyManagement()
    kms.unlock(keys)
    return Keyring(kms=kms, aead=AesGcmAead(), directory=StaticKeyDirectory(KeyRef(key_id="k1")))


def run(f):
    return asyncio.run(f())


def test_nothing_in_the_file_names_a_machine_or_a_value(tmp_path):
    async def main():
        h = History(tmp_path / "history.db")
        await h.open(keyring({"k1": os.urandom(32)}))
        for i in range(120):  # two hours, so the first is summed up too
            await h.append(H0 + 60 * i, {"canary/hidden-relay@grp/watcher/path/reality": 1,
                                         "relay/hidden-relay/grp/203.0.113.77/ms": 987654})
        assert len(await h.series(ALL, H0, H0 + 2 * HOUR, HOUR)) == 2
    run(main)
    raw = (tmp_path / "history.db").read_bytes()
    for clear in (b"hidden-relay", b"watcher", b"203.0.113.77", b"987654", b"canary", b"reality"):
        assert clear not in raw, clear


def test_locked_it_writes_nothing(tmp_path):
    h = History(tmp_path / "history.db")
    for call in (h.append(H0, {"row/a1/fresh": 1}), h.series(ALL, H0, H0 + DAY, 60)):
        with pytest.raises(CoreException) as e:
            asyncio.run(call)
        assert e.value.code == "manager.locked"
    assert not (tmp_path / "history.db").exists()


def test_summaries_and_their_merge():
    assert summary(list(range(1, 61))) == [60, 30.5, 30, 54, 60]
    assert summary([1] * 45 + [0] * 15) == [60, 0.75, 1, 1, 1]
    assert summary([7]) == [1, 7.0, 7, 7, 7]
    one = [60, 30.5, 30, 54, 60]
    assert merge([one]) == one
    # Count, mean and max exact; median and p90 weighted by count.
    assert merge([one, [20, 100.0, 100, 200, 400]]) == [80, 47.875, 47.5, 90.5, 400]


def test_rounds_are_summed_up_by_hour_and_each_kept_as_long_as_it_should(tmp_path):
    async def main():
        h = History(tmp_path / "history.db")
        await h.open(keyring({"k1": os.urandom(32)}))
        for i in range(120):
            await h.append(H0 + 60 * i, {"x/ms": i % 60 + 1, "x/ok": int(i % 4 != 0)})
        await h.append(H0 + 2 * HOUR, {"x/ms": 500})
        # Rounds, step under an hour: each from the rounds themselves.
        five = await h.series(ALL, H0, H0 + HOUR, 300)
        assert five["x/ms"][0] == Bucket(H0, 5, 3.0, 3, 5, 5) and len(five["x/ms"]) == 12
        # Hours: the two over from their sums, the one under way from its rounds.
        hours = await h.series(ALL, H0, H0 + 3 * HOUR, HOUR)
        assert hours["x/ms"] == [Bucket(H0, 60, 30.5, 30, 54, 60), Bucket(H0 + HOUR, 60, 30.5, 30, 54, 60),
                                 Bucket(H0 + 2 * HOUR, 1, 500.0, 500, 500, 500)]
        assert [b.mean for b in hours["x/ok"]] == [0.75, 0.75]
        two = await h.series(ALL, H0, H0 + 3 * HOUR, 2 * HOUR)
        assert two["x/ms"] == [Bucket(H0, 120, 30.5, 30, 54, 60), Bucket(H0 + 2 * HOUR, 1, 500.0, 500, 500, 500)]
        # Past a week the rounds are gone and the hours stay, for 90 days.
        await h.append(H0 + 8 * DAY, {"x/ms": 1})
        assert await h.series(ALL, H0, H0 + 3 * HOUR, 300) == {}
        assert len((await h.series(ALL, H0, H0 + 3 * HOUR, HOUR))["x/ms"]) == 3
        await h.append(H0 + 91 * DAY, {"x/ms": 1})
        assert await h.series(ALL, H0, H0 + 3 * HOUR, HOUR) == {}
        # A name for some keys alone, and several keys as one.
        await h.append(H0 + 91 * DAY + 60, {"a/1": 1, "a/2": 0, "b/1": 1})
        got = await h.series(lambda k: k[0] if k[0] == "a" else None, H0 + 91 * DAY + 60, H0 + 91 * DAY + 120, 60)
        assert got == {"a": [Bucket(H0 + 91 * DAY + 60, 2, 0.5, 0, 1, 1)]}
    run(main)


def test_it_survives_a_restart_and_sets_aside_a_file_it_cant_open(tmp_path):
    path, keys = tmp_path / "history.db", {"k1": os.urandom(32)}

    async def main():
        h = History(path)
        await h.open(keyring(keys))
        await h.append(H0, {"row/a1/fresh": 1})
        # A restart: a new keyring, from the same master key.
        again = History(path)
        await again.open(keyring(keys))
        assert (await again.series(ALL, H0, H0 + 60, 60))["row/a1/fresh"][0].n == 1
        # Another master key: set aside, and a new one in its place.
        other = History(path)
        await other.open(keyring({"k1": os.urandom(32)}))
        assert await other.series(ALL, H0, H0 + 60, 60) == {}
        await other.append(H0, {"row/a1/fresh": 0})
        assert (await other.series(ALL, H0, H0 + 60, 60))["row/a1/fresh"][0].mean == 0
    run(main)
    assert len(list(tmp_path.glob("history.db.unreadable-*"))) == 1
    for aside in tmp_path.glob("history.db.unreadable-*"):
        aside.unlink()

    path.write_bytes(b"not a database at all" * 100)

    async def damaged():
        h = History(path)
        await h.open(keyring(keys))
        await h.append(H0, {"row/a1/fresh": 1})
        assert list(await h.series(ALL, H0, H0 + 60, 60)) == ["row/a1/fresh"]
    run(damaged)
    [aside] = tmp_path.glob("history.db.unreadable-*")
    assert aside.read_bytes().startswith(b"not a database")


def test_a_new_passphrase_seals_the_history_again(tmp_path):
    def ring(kms):
        return Keyring(kms=kms, aead=AesGcmAead(), directory=StaticKeyDirectory(KeyRef(key_id="k1")))

    async def main():
        kms = LockableKeyManagement()
        v = Vault(tmp_path, kms)
        await v.setup(v.code, PASS, ring(kms))
        for i in range(90):
            await v.history.append(H0 + 60 * i, {"row/a1/fresh": 1})
        await v.change_passphrase(PASS + " again")
        kms = LockableKeyManagement()
        w = Vault(tmp_path, kms)
        await w.unlock(PASS + " again", ring(kms))
        got = await w.history.series(ALL, H0, H0 + 2 * HOUR, HOUR)
        assert [b.n for b in got["row/a1/fresh"]] == [60, 30]
    run(main)
    assert not list(tmp_path.glob("history.db.unreadable-*"))


def test_a_reseal_that_fails_sets_the_file_aside_and_never_raises(tmp_path):
    class Refusing:
        async def encrypt(self, plaintext, *, tenant, aad):
            raise RuntimeError("no key")

    async def main():
        h = History(tmp_path / "history.db")
        await h.open(keyring({"k1": os.urandom(32)}))
        await h.append(H0, {"row/a1/fresh": 1})
        await h.reseal(Refusing())
        await History(tmp_path / "unopened.db").reseal(Refusing())
    run(main)
    assert len(list(tmp_path.glob("history.db.unreadable-*"))) == 1 and not (tmp_path / "unopened.db").exists()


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
        assert s["path/reality/ms"][0] == {"at": at - at % 300, "n": 1, "mean": 120, "p50": 120, "p90": 120, "max": 120}
        s = c.get("/api/history", params={"machine": "r1", "group": "a"}).json()["series"]
        assert s["path/reality"][0]["mean"] == 1 and "leg/b/t.example.net" not in s and "fresh" in s
        s = c.get("/api/history", params={"machine": "a1", "span": 7 * DAY}).json()
        assert s["step"] == HOUR and set(s["series"]) == {"upstream/upstream-0", "upstream/upstream-0/ms", "fresh"}
        for bad in ({"machine": "R1;"}, {"machine": "r1", "group": "A"}, {"machine": "r1", "span": 91 * DAY},
                    {"machine": "r1", "step": 59}):
            assert c.get("/api/history", params=bad).status_code == 422, bad
        for bad in ({"span": DAY, "step": 60}, {"span": 8 * DAY, "step": 600}):
            r = c.get("/api/history", params={"machine": "r1", **bad})
            assert r.status_code == 422 and r.headers["x-error-code"] == "manager.invalid", bad
        c.cookies.clear()
        assert c.get("/api/history", params={"machine": "r1"}).status_code == 401
