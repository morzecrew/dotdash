import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.api.app import create_app
from fastapi.testclient import TestClient

PASS = "correct horse battery staple"


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


def started(data, port=8470) -> TestClient:
    """The service started on data, as a browser at http://localhost:<port> reaches it.
    The scheme is https only for httpx's cookie jar, which sends Secure cookies over
    https alone; browsers send them to http://localhost too."""
    return TestClient(create_app(data, port), base_url=f"https://localhost:{port}",
                      headers={"origin": f"http://localhost:{port}"})


def test_setup_unlocks_and_every_start_after_is_locked(tmp_path):
    with started(tmp_path) as c:
        assert c.get("/api/status").json()["state"] == "setup"
        # Any route but the vault's is locked, an unknown one included.
        r = c.get("/api/network")
        assert r.status_code == 503 and r.headers["x-error-code"] == r.json()["code"] == "manager.locked"
        assert c.post("/api/unlock", json={"passphrase": PASS}).headers["x-error-code"] == "manager.setup"
        code = c.app.state.vault.code
        assert c.post("/api/setup", json={"code": "guess", "passphrase": PASS}).headers["x-error-code"] == "manager.setup_code"
        assert c.post("/api/setup", json={"code": code, "passphrase": "eleven char"}).status_code == 422
        assert c.post("/api/setup", json={"code": code, "passphrase": PASS}).json()["state"] == "unlocked"
        # The code works once.
        assert c.post("/api/setup", json={"code": code, "passphrase": PASS}).headers["x-error-code"] == "manager.set_up"
        assert c.get("/api/network").status_code == 404, "past the lock, and signed in by setup: no such route yet"
    assert {"manager.key", "network.sealed"} <= {p.name for p in tmp_path.iterdir()}

    with started(tmp_path) as c:
        assert c.get("/api/status").json()["state"] == "locked" and c.app.state.vault.code is None
        assert c.get("/api/network").status_code == 503
        assert c.post("/api/setup", json={"code": "x", "passphrase": PASS}).headers["x-error-code"] == "manager.set_up"
        r = c.post("/api/unlock", json={"passphrase": PASS + "!"})
        assert r.status_code == 401 and r.headers["x-error-code"] == "manager.passphrase"
        # The back-off holds even the right passphrase off.
        r = c.post("/api/unlock", json={"passphrase": PASS})
        assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1

    with started(tmp_path) as c:
        assert c.post("/api/unlock", json={"passphrase": PASS}).json()["state"] == "unlocked"
        assert c.app.state.vault.network == {}
        assert c.get("/api/network").status_code == 401, "past the lock, but the session died with the last process"
        assert c.post("/api/unlock", json={"passphrase": PASS}).headers["x-error-code"] == "manager.unlocked"


@pytest.mark.parametrize("host", ["127.0.0.1:8470", "localhost", "localhost:8471", "evil.example",
                                  "evil.example:8470", "localhost:8470.evil.example", "LOCALHOST:8470"])
def test_a_request_for_any_host_but_localhost_and_the_port_is_misdirected(tmp_path, host):
    with started(tmp_path) as c:
        assert c.get("/api/status").status_code == 200
        for path in "/api/status", "/api/network", "/":
            r = c.get(path, headers={"host": host})
            assert r.status_code == 421 and r.headers["x-error-code"] == "manager.host", path


def test_the_host_follows_the_port(tmp_path):
    with started(tmp_path, 9001) as c:
        assert c.get("/api/status").status_code == 200
        assert c.get("/api/status", headers={"host": "localhost:8470"}).status_code == 421
