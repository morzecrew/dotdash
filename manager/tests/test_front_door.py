"""The front door, for a manager served under a name: what a stranger who
reaches it can and can't do. Limits are per source, never the operator's;
the cheap half of a check runs first; bodies before a session are capped;
--origin adds a name beside localhost."""

import asyncio

import pytest
from fastapi.testclient import TestClient
from test_api import PASS, Idle
from test_auth import (
    Authenticator,
    T,
    code_at,
    enrol_passkey,
    enrol_totp,
    passkey_sign_in,
    refused,
    set_up,
    started,
)
from test_tickets import authorised

from dotdash_manager.adapters import sealed
from dotdash_manager.api.app import LIMIT, capped, create_app
from dotdash_manager.app.throttle import Throttle, source

NAME = "https://manager.example.net"


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


def at(c: TestClient, address: str) -> TestClient:
    """The same service, from another address."""
    return TestClient(c.app, base_url=str(c.base_url), headers=dict(c.headers), client=(address, 1), cookies=c.cookies)


@pytest.mark.parametrize(("host", "counted"), [
    ("192.0.2.7", "192.0.2.7"),
    ("2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"),
    ("2001:db8:1:2:ffff::1", "2001:db8:1:2::/64"),
    ("::ffff:192.0.2.7", "192.0.2.7"),
    ("testclient", "testclient"),
    (None, "unknown"),
])
def test_a_source_is_the_address_or_its_64(host, counted):
    assert source(host) == counted


def test_a_throttle_locks_one_source_for_the_rest_of_its_window_and_keeps_a_bounded_few():
    now = [0.0]
    t = Throttle(3, 60, lambda: now[0], size=2)
    for _ in range(3):
        assert t.wait("a") == 0
        t.fail("a")
    assert t.wait("a") == 60 and t.wait("b") == 0
    now[0] = 59.5
    assert t.wait("a") == 0.5
    now[0] = 60
    assert t.wait("a") == 0
    t.fail("a")
    assert t.wait("a") == 0, "a new window, its first failure"
    t.fail("b")
    t.fail("c")
    assert list(t.seen) == ["b", "c"], "the oldest dropped past the cap"
    t.forget("b")
    assert list(t.seen) == ["c"]


def test_a_strangers_failed_sign_ins_lock_out_the_stranger_alone(tmp_path):
    key = Authenticator()
    with started(tmp_path) as c:
        set_up(c)
        enrol_passkey(c, key)
        stranger = at(c, "203.0.113.9")
        for _ in range(5):
            refused(passkey_sign_in(stranger, key, flags=0x01))
        r = passkey_sign_in(stranger, key)
        assert r.status_code == 429 and r.headers["x-error-code"] == "login_locked"
        assert passkey_sign_in(c, key).status_code == 200, "the operator, from elsewhere, signs in"
        assert c.post("/api/auth/recovery/start").status_code == 202


def test_a_guess_costs_no_argon2id_unless_it_carries_a_valid_code(tmp_path, monkeypatch):
    with started(tmp_path) as c:
        set_up(c)
        login, vault = c.app.state.auth.login, c.app.state.vault
        now = [T]
        login.wall = lambda: now[0]
        secret = enrol_totp(c, now[0])
        assert c.post("/api/auth/factors/recovery-codes").status_code == 200
        checks = []
        check = vault.check

        async def counted(passphrase):
            checks.append(passphrase)
            return await check(passphrase)

        monkeypatch.setattr(vault, "check", counted)
        now[0] += 60
        code = code_at(secret, now[0])
        wrong = f"{(int(code) + 1) % 10 ** 6:06d}"
        refused(c.post("/api/auth/totp", json={"code": wrong, "passphrase": PASS}))
        refused(c.post("/api/auth/recovery-code", json={"code": "aaaa-bbbb-cccc-dddd", "passphrase": PASS}))
        assert checks == [], "no valid code: the passphrase is never tried"
        refused(c.post("/api/auth/totp", json={"code": code, "passphrase": PASS + "!"}))
        assert checks == [PASS + "!"]
        assert c.post("/api/auth/totp", json={"code": code, "passphrase": PASS}).status_code == 200, \
            "a wrong passphrase spent nothing of the code"


def test_starting_ceremonies_costs_no_memory_and_evicts_nobody(tmp_path):
    key = Authenticator()
    with started(tmp_path) as c:
        set_up(c)
        enrol_passkey(c, key)
        first = c.post("/api/auth/passkey/options").json()
        for _ in range(200):
            c.post("/api/auth/passkey/options")
        r = c.post("/api/auth/passkey", json={"ceremony": first["ceremony"], "credential": key.get(first["options"])})
        assert r.status_code == 200
        spent = c.app.state.auth.login._spent
        assert [k.split(".")[0] for k in spent] == ["register", "login"], "only those answered are kept"
        tampered = first["ceremony"].rsplit(".", 1)[0] + ".AAAAAAAAAAAAAAAAAAAAAA"
        refused(c.post("/api/auth/passkey", json={"ceremony": tampered, "credential": key.get(first["options"])}))


def test_a_body_before_any_session_is_capped(tmp_path):
    with started(tmp_path) as c:
        big = {"passphrase": "x" * LIMIT}
        r = c.post("/api/setup", json={"code": "x", **big})
        assert (r.status_code, r.headers["x-error-code"]) == (413, "manager.too_large")
        r = c.post("/api/restore", json={"code": "x", "passphrase": PASS, "network": {"pad": "x" * LIMIT}})
        assert r.status_code != 413, "a restore during setup takes a snapshot's size"
        set_up(c)
        r = c.post("/api/restore", json={"code": "x", "passphrase": PASS, "network": {"pad": "x" * LIMIT}})
        assert r.status_code == 413, "and once set up, no more than any other"
        r = c.post("/api/auth/totp", content=b"{" + b" " * LIMIT, headers={"content-type": "application/json"})
        assert r.status_code == 413


def test_a_body_with_no_length_that_runs_on_is_dropped():
    chunks = [{"type": "http.request", "body": b"x" * 40, "more_body": True}] * 3

    async def receive():
        return chunks.pop(0)

    read = capped(receive, 100)
    got = [asyncio.run(read()) for _ in range(3)]
    assert [m["type"] for m in got] == ["http.request", "http.request", "http.disconnect"]


def test_no_api_map_before_sign_in(tmp_path):
    with started(tmp_path) as c:
        assert c.get("/openapi.json").status_code == 404


def served(data) -> TestClient:
    data.mkdir(parents=True, exist_ok=True)
    app = create_app(data, origin=NAME)
    app.state.observer.morzer = Idle()
    return TestClient(app, base_url=NAME, headers={"origin": NAME})


def test_under_a_name_it_answers_there_and_at_localhost_and_binds_passkeys_to_where_they_were_enrolled(tmp_path):
    local, named = Authenticator(), Authenticator()
    with served(tmp_path / "data") as c:
        set_up(c)
        assert c.get("/api/status").status_code == 200
        r = c.get("/api/status", headers={"host": "other.example.net"})
        assert r.status_code == 421
        refused(c.post("/api/lock", headers={"origin": "http://localhost:8470"}), 403, "manager.origin")

        begun = c.post("/api/auth/factors/passkeys/options").json()
        assert begun["options"]["rp"]["id"] == "manager.example.net"
        r = c.post("/api/auth/factors/passkeys", json={
            "ceremony": begun["ceremony"], "label": "named",
            "credential": named.create(begun["options"], origin=NAME, rp_id="manager.example.net")})
        assert r.status_code == 200, r.text

        session = c.cookies.get("ddm_access", path="/api")
        home = TestClient(c.app, base_url="https://localhost:8470",
                          headers={"origin": "http://localhost:8470", "cookie": f"ddm_access={session}"})
        assert enrol_passkey(home, local).status_code == 200, "the SSH tunnel's localhost still answers"

        def sign_in(client, key, origin, rp_id):
            o = client.post("/api/auth/passkey/options").json()
            return client.post("/api/auth/passkey", json={
                "ceremony": o["ceremony"], "credential": key.get(o["options"], origin=origin, rp_id=rp_id)})

        assert c.post("/api/auth/passkey/options").json()["options"]["rpId"] == "manager.example.net"
        assert home.post("/api/auth/passkey/options").json()["options"]["rpId"] == "localhost"
        assert sign_in(c, named, NAME, "manager.example.net").status_code == 200
        assert sign_in(home, local, "http://localhost:8470", "localhost").status_code == 200
        refused(sign_in(c, local, NAME, "localhost"))

        authorised(c, tmp_path)
        ticket = c.post("/api/machines/a1/tickets", json={"action": "takeover", "kind": "server"}).json()
        assert ticket["url"].startswith(NAME + "/api/t/") and f"curl -fsS {NAME}/api/t/" in ticket["command"]
