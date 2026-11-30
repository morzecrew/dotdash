import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.api.app import create_app
from dotdash_manager.app.aggregate import Aggregate
from fastapi.testclient import TestClient

PASS = "correct horse battery staple"


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


class Idle:
    """A morzer that reads nothing and publishes nothing, so a round the
    observe loop runs meanwhile never runs the real one."""

    def __call__(self, authority, machines):
        return self

    def gather(self, kept, now):
        return {}, {}

    rows = published = lambda self: {}


def started(data, port=8470) -> TestClient:
    """The service started on data, as a browser at http://localhost:<port> reaches it.
    The scheme is https only for httpx's cookie jar, which sends Secure cookies over
    https alone; browsers send them to http://localhost too."""
    app = create_app(data, port)
    app.state.observer.morzer = Idle()
    return TestClient(app, base_url=f"https://localhost:{port}", headers={"origin": f"http://localhost:{port}"})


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
        net = c.app.state.vault.network
        assert net.model_dump(exclude={"login"}) == Aggregate().model_dump(exclude={"login"})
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


def test_the_read_routes_answer_once_unlocked_and_the_loop_starts_with_them(tmp_path):
    with started(tmp_path) as c:
        for path in "/api/machines", "/api/machines/a1", "/api/topology":
            assert c.get(path).status_code == 503, path
        assert not c.app.state.observer.control.running
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        assert c.app.state.observer.control.running, "observing from setup on"
        assert c.get("/api/machines").json() == []
        assert c.get("/api/topology").json() == {"groups": [], "servers": [], "relays": [], "canaries": {},
                                                 "clients": {}, "pools": {}}
        r = c.get("/api/machines/a1")
        assert r.status_code == 404 and r.headers["x-error-code"] == "manager.no_machine"
    with started(tmp_path) as c:
        c.post("/api/unlock", json={"passphrase": PASS})
        assert c.app.state.observer.control.running, "and from every unlock"
        for path in "/api/machines", "/api/machines/a1", "/api/topology":
            assert c.get(path).status_code == 401, f"{path}: unlocked, but no session"


def test_no_read_route_returns_a_secret(tmp_path):
    from test_views import FACTS, HEALTH, ROSTER

    from dotdash_manager.adapters.morzer import Authority
    from dotdash_manager.app.aggregate import Copy, Kept, Observed, Published
    from dotdash_manager.app.login import Factors, Totp
    from dotdash_manager.core.roster import loads

    roster = ROSTER.replace('key = "RWa"\n', 'key = "RWa"\ncredentials = "kind: s3\\nsecret: own-a\\n"\n')
    live = Copy(roster=loads(roster))
    facts = {**FACTS, "r1": {**FACTS["r1"], "facts": {**FACTS["r1"]["facts"], "hysteria2": {"port": 443, "key": "f" * 64}}}}
    net = Aggregate(authority=Authority(target="file:///t", credentials="secret: manager-cred", key="RWRTsecretkey",
                                        identity="AGE-SECRET-KEY-1SECRET"), live=live, draft=live,
                    observed=Observed(facts={n: Kept(**k) for n, k in facts.items()}, health=HEALTH,
                                      published={"a": Published(id="inst_A", serial=1, at=0, expires_at=1, digest="d",
                                                                document={"secrets": {"vless_seed": "doc-secret"}})}),
                    login=Factors(totp=Totp(secret="JBSWY3DPEHPK3PXP"), recovery_codes=["c0de" * 16]))
    secrets = [net.authority.key, net.authority.identity, net.authority.credentials, "own-a", "doc-secret", "f" * 64,
               "secretpath", "o.example.net/e/tok", "JBSWY3DPEHPK3PXP", "c0de" * 16, net.login.user_handle,
               *live.ids.values(), *live.passwords.values(),
               *(v for keys in live.keys.values() for v in keys.values())]
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        c.app.state.vault.network = net
        out = "".join(c.get(path).text for path in ("/api/machines", "/api/topology",
                                                    *(f"/api/machines/{m.name}" for m in live.roster.machines)))
        assert '"name":"r1"' in out and '"r1.example.net"' in out
        assert not [s for s in secrets if s in out]
