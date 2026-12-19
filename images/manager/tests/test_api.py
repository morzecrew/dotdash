import json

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
    newer: dict = {}

    def reach(self):
        return True, "the target answers"


def started(data, port=8470, web=None) -> TestClient:
    """The service started on data, as a browser at http://localhost:<port> reaches it."""
    data.mkdir(parents=True, exist_ok=True)
    app = create_app(data, port, web)
    app.state.observer.morzer = Idle()
    return TestClient(app, base_url=f"http://localhost:{port}", headers={"origin": f"http://localhost:{port}"})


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
        assert c.get("/api/later").status_code == 404, "past the lock, and signed in by setup: no such route"
    assert {"manager.key", "network.sealed"} <= {p.name for p in tmp_path.iterdir()}

    with started(tmp_path) as c:
        assert c.get("/api/status").json()["state"] == "locked" and c.app.state.vault.code is None
        assert c.get("/api/network").status_code == 503
        assert c.post("/api/setup", json={"code": "x", "passphrase": PASS}).headers["x-error-code"] == "manager.set_up"
        for _ in range(5):
            r = c.post("/api/unlock", json={"passphrase": PASS + "!"})
            assert r.status_code == 401 and r.headers["x-error-code"] == "manager.passphrase"
        # The limit holds even the right passphrase off, from that source alone.
        r = c.post("/api/unlock", json={"passphrase": PASS})
        assert r.status_code == 429 and r.headers["x-error-code"] == "source_limited" and r.headers["retry-after"]
        other = TestClient(c.app, base_url=str(c.base_url), headers=dict(c.headers), client=("192.0.2.7", 1))
        assert other.post("/api/unlock", json={"passphrase": PASS}).json()["state"] == "unlocked"

    with started(tmp_path) as c:
        assert c.post("/api/unlock", json={"passphrase": PASS}).json()["state"] == "unlocked"
        net = c.app.state.vault.network
        assert net.model_dump(exclude={"login"}) == Aggregate().model_dump(exclude={"login"})
        assert c.get("/api/network").status_code == 401, "past the lock, but the session died with the last process"
        assert c.post("/api/unlock", json={"passphrase": PASS}).headers["x-error-code"] == "manager.unlocked"


@pytest.mark.parametrize("host", ["127.0.0.1:8470", "localhost", "localhost:8471", "evil.example",
                                  "evil.example:8470", "localhost:8470.evil.example"])
def test_a_request_for_any_host_but_localhost_and_the_port_is_misdirected(tmp_path, host):
    with started(tmp_path) as c:
        assert c.get("/api/status").status_code == 200
        assert c.get("/api/status", headers={"host": "LOCALHOST:8470"}).status_code == 200, "a name in any case"
        for path in "/api/status", "/api/network", "/":
            r = c.get(path, headers={"host": host})
            assert r.status_code == 421 and r.headers["x-error-code"] == "edge_host_refused", path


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
                                                 "clients": {}, "pools": {}, "devices": {}, "draft": False}
        r = c.get("/api/machines/a1")
        assert r.status_code == 404 and r.headers["x-error-code"] == "manager.no_machine"
    with started(tmp_path) as c:
        c.post("/api/unlock", json={"passphrase": PASS})
        assert c.app.state.observer.control.running, "and from every unlock"
        for path in "/api/machines", "/api/machines/a1", "/api/topology":
            assert c.get(path).status_code == 401, f"{path}: unlocked, but no session"


def test_the_web_ui_is_served_at_the_root_and_its_routes_reload(tmp_path, tmp_path_factory):
    web = tmp_path_factory.mktemp("web")
    (web / "assets").mkdir()
    (web / "index.html").write_text("<!doctype html><title>ui</title>")
    (web / "assets" / "app.js").write_text("export {}")
    with started(tmp_path, web=web) as c:
        for path in "/", "/machines", "/settings/login":
            r = c.get(path)
            assert r.status_code == 200 and "<title>ui</title>" in r.text, path
            assert "frame-ancestors 'none'" in r.headers["content-security-policy"], path
        assert c.get("/").headers["cache-control"] == c.get("/machines").headers["cache-control"] == "no-cache"
        r = c.get("/assets/app.js")
        assert r.text == "export {}" and "cache-control" not in r.headers
        assert c.get("/", headers={"host": "evil.example"}).status_code == 421
        assert c.get("/api/nope").status_code == 503, "the API's routes are the API's, locked or not"
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        r = c.get("/api/nope")
        assert r.status_code == 404 and "<title>" not in r.text


def test_no_read_route_returns_a_secret(tmp_path):
    from test_views import FACTS, HEALTH, ROSTER

    from dotdash_manager.adapters.morzer import Authority
    from dotdash_manager.app import draft
    from dotdash_manager.app.aggregate import Copy, Hint, Kept, Observed, Published, Reported, Settings
    from dotdash_manager.app.login import Factors, Totp
    from dotdash_manager.core.roster import loads

    roster = ROSTER.replace('key = "RWa"\n', 'key = "RWa"\ncredentials = "kind: s3\\nsecret: own-a\\n"\n')
    # A door CDN of r1, its gateway path its own: written, never read back.
    roster += '[cdns.cdn_0000000d]\nkind = "door"\nof = "r1"\nhosts = [{ host = "o.example.net", path = "e/own-tok/s/" }]\n'
    live = Copy(roster=loads(roster))
    facts = {**FACTS, "r1": {**FACTS["r1"], "facts": {**FACTS["r1"]["facts"], "hysteria2": {"port": 443, "key": "f" * 64}}}}
    net = Aggregate(authority=Authority(target="file:///t", credentials="secret: manager-cred", key="RWRTsecretkey",
                                        identity="AGE-SECRET-KEY-1SECRET"), live=live, draft=live,
                    settings=Settings(mirror="file:///m", mirror_credentials="secret: mirror-cred",
                                      telegram_token="123456:" + "T" * 35, telegram_chat="-100123",
                                      cleanip_key="cip_secretcleanipkey", ipapi_key="secretipapikey",
                                      hint=Hint(username="5d26a340-2e1d-4b6b-af1a-4aab569897b7",
                                                password="hintpasswordhintpasswordhintpassword1234",
                                                subdomain="37c51280-79ca-435f-af32-c775eb67e2ab",
                                                fulldomain="37c51280-79ca-435f-af32-c775eb67e2ab.auth.example.org",
                                                server_url="https://auth.example.org"),
                                      # A parent's acme-dns registration, which its machines get as acme_dns.
                                      registrations={"s.example.net": Hint(
                                          username="0b9e0c4e-8f43-4a0e-9a4f-3c1c2f4e9b10",
                                          password="parentpasswordparentpasswordparent1234",
                                          subdomain="1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
                                          fulldomain="1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d.auth.example.org",
                                          server_url="https://auth.example.org")}),
                    observed=Observed(facts={n: Kept(**k) for n, k in facts.items()}, health=HEALTH,
                                      published={"a": Published(id="inst_A", serial=1, at=0, expires_at=1, digest="d",
                                                                document={"secrets": {"vless_seed": "doc-secret"}})},
                                      # What r1 held when it was taken over.
                                      reported={"r1": Reported(id="inst_R1", at=0, document={
                                          "secrets": {"servers": "server/1 a held-host 443 held-key sid E held-id"}})}),
                    login=Factors(totp=Totp(secret="JBSWY3DPEHPK3PXP"), recovery_codes=["c0de" * 16]))
    # The draft renews a device and adds one, so Apply and the devices show them.
    draft.renew_device(net, "phone@a")
    draft.add_device(net, "pad", "a", False)
    secrets = [net.authority.key, net.authority.identity, net.authority.credentials, "own-a", "doc-secret", "f" * 64,
               "mirror-cred", "hintpasswordhintpasswordhintpassword1234", "parentpasswordparentpasswordparent1234",
               "held-host", "held-key", "held-id", "T" * 35, "secretcleanipkey", "secretipapikey",
               "secretpath", "o.example.net/e/tok", "e/tok/s", "own-tok", "JBSWY3DPEHPK3PXP", "c0de" * 16, net.login.user_handle,
               *live.ids.values(), *live.passwords.values(), *net.draft.ids.values(),
               *(v for keys in live.keys.values() for v in keys.values())]
    with started(tmp_path) as c:
        c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        c.app.state.vault.network = net
        reads = [path for path, ops in c.app.openapi()["paths"].items() if "get" in ops and "{" not in path
                 and path not in ("/api/status", "/api/auth/factors")]
        assert set(reads) == {"/api/machines", "/api/topology", "/api/network", "/api/groups", "/api/devices",
                              "/api/pools", "/api/pools/hosts", "/api/apply", "/api/backups",
                              "/api/network/authority", "/api/network/hint", "/api/alerts", "/api/history",
                              "/api/checks", "/api/deployments", "/api/diagnostics", "/api/history/fleet",
                              "/api/activity", "/api/cdns", "/api/cdns/unclaimed", "/api/rollout",
                              "/api/acme-dns/parents", "/api/dns", "/api/cleanip", "/api/ipapi"}, \
            "every read route is swept"
        out = "".join(c.get(path).text for path in (*reads, *(f"/api/machines/{m.name}" for m in live.roster.machines),
                                                     *(f"/api/history?machine={m.name}" for m in live.roster.machines),
                                                     *(f"/api/cdns/{i}{at}" for i in live.roster.cdns
                                                       for at in ("", "/history"))))
        assert '"name":"r1"' in out and '"r1.example.net"' in out and '"vless_clients"' in out and '"pad"' in out
        assert '"o.example.net"' in out and '"cdn.example.net"' in out, "the CDNs are read"
        assert not [s for s in secrets if s in out]


def test_alerts_keep_their_token_write_only_and_test_it(tmp_path):
    from dotdash_manager.adapters import telegram

    token, got = "123456:" + "A" * 35, []

    async def notify(t, chat, text):
        if chat == "@refused":
            raise telegram.Failed("Telegram refused it: Bad Request: chat not found")
        got.append((t, chat, text))

    with started(tmp_path) as c:
        signed_up(c)
        c.app.state.observer.notify = notify
        assert c.get("/api/alerts").json() == {"chat": None, "token": False, "sent": None, "failed": None}
        r = c.post("/api/alerts/test")
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.no_alerts")
        for bad in ({"chat": "-100123", "token": "x/../y"}, {"chat": "somebody", "token": token}):
            assert c.put("/api/alerts", json=bad).status_code == 422, bad
        assert c.put("/api/alerts", json={"chat": "-100123", "token": token}).json()["token"] is True
        assert c.put("/api/alerts", json={"chat": "-100124"}).json() == {"chat": "-100124", "token": True,
                                                                         "sent": None, "failed": None}, "unset keeps it"
        assert token not in c.get("/api/alerts").text
        assert c.post("/api/alerts/test").json() == {"ok": True, "said": "Sent: look in the chat"}
        assert got[0][:2] == (token, "-100124") and got[0][2].endswith("\nA test: alerts reach this chat.")
        c.put("/api/alerts", json={"chat": "@refused"})
        assert c.post("/api/alerts/test").json() == {"ok": False, "said": "Telegram refused it: Bad Request: chat not found"}
        assert c.put("/api/alerts", json={"chat": "@refused", "token": ""}).json()["token"] is False, "dropped: off"
        assert c.app.state.vault.network.settings.telegram_token is None


def signed_up(c: TestClient) -> None:
    assert c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS}).status_code == 200


def test_operation_ids_are_the_route_functions_names(tmp_path):
    with started(tmp_path) as c:
        ops = [op["operationId"] for path in c.app.openapi()["paths"].values() for op in path.values()]
        assert len(ops) == len(set(ops)) and {"publish", "get_apply", "add_device", "device_links", "restore"} <= set(ops)


def test_the_draft_is_edited_through_the_api_and_bumps_its_revision(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        assert c.post("/api/groups", json={"name": "a"}).json() == {"name": "a", "devices": [], "servers": [],
                                                                    "relays": [], "live": False, "direct": None,
                                                                    "direct_changed": False}
        assert c.patch("/api/groups/a", json={"direct": False}).json()["direct"] is False
        r = c.post("/api/groups", json={"name": "a"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.taken")
        r = c.post("/api/devices", json={"name": "Phone"})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid") and "lowercase" in r.json()["detail"]
        assert c.post("/api/devices", json={"name": "phone", "desktop": True}).json() == {
            "id": "phone@a", "name": "phone", "group": "a", "desktop": True, "pools": [], "state": "added", "was": None,
            "from": None, "warnings": []}
        assert c.patch("/api/devices/phone@a", json={"desktop": False}).json()["desktop"] is False
        assert c.put("/api/pools", json={"p": ["phone@a"]}).json() == {"p": ["phone@a"]}
        assert c.get("/api/devices").json()[0]["pools"] == ["p"]
        body = {**c.get("/api/network").json(), "subscription": True, "auto_apply": False, "valid_days": 10}
        assert body["subscription_refresh"] is None, "each server's own until set"
        body["subscription_refresh"] = 12
        net = c.put("/api/network", json={k: body[k] for k in ("subscription", "ipv6", "direct", "subscription_refresh",
                                                               "cdn_extra", "auto_apply", "valid_days")}).json()
        assert (net["subscription"], net["subscription_refresh"], net["auto_apply"], net["valid_days"],
                net["revision"]) == (True, 12, False, 10, 6)
        assert c.put("/api/network", json={**body, "valid_days": 0}).status_code == 422
        assert c.put("/api/network", json={**body, "subscription_refresh": 25}).status_code == 422
        assert c.get("/api/apply").json()["revision"] == 6 and c.app.state.vault.network.revision == 6
        # A device's warning set aside: gone while it says the same, its byte count aside; back on a new day.
        vault = c.app.state.vault
        assert c.post("/api/devices/phone@a/dismiss").headers["x-error-code"] == "manager.not_dismissable"
        line = "phone@a: {} GB on 2026-12-18, against 2.1 GB on its usual day: if its link may have leaked, renew"
        vault.network.observed.verdicts = [line.format("17.1"), "phone@b: 9.0 GB on 2026-12-18"]
        assert c.post("/api/devices/phone@a/dismiss").json()["warnings"] == []
        vault.network.observed.verdicts = [line.format("20.4")]
        assert c.get("/api/devices").json()[0]["warnings"] == []
        vault.network.observed.verdicts = [line.format("20.4").replace("12-18", "12-19")]
        assert c.get("/api/devices").json()[0]["warnings"] == [line.format("20.4").replace("12-18", "12-19")[9:]]
        assert c.post("/api/devices/phone@a/renew").json()["state"] == "added", "not live: added still"
        assert c.delete("/api/devices/phone@a").status_code == 204 and c.get("/api/devices").json() == []
        assert c.delete("/api/devices/phone@a").headers["x-error-code"] == "manager.no_device"
        assert c.delete("/api/draft").status_code == 204
        assert c.get("/api/groups").json() == [] and c.get("/api/network").json()["subscription"] is False
        assert c.get("/api/network").json()["auto_apply"] is False, "the manager's own settings are no draft"


def test_several_devices_are_moved_pooled_or_revoked_in_one_edit(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        for g in ("a", "b"):
            c.post("/api/groups", json={"name": g})
        c.put("/api/pools", json={"p": [], "q": ["203.0.113.5"]})
        assert c.post("/api/devices", json={"name": "phone", "group": "a", "pools": ["p"]}).json()["pools"] == ["p"]
        c.post("/api/devices", json={"name": "pad", "group": "a"})
        revision = c.get("/api/network").json()["revision"]
        moved = c.patch("/api/devices", json={"devices": ["phone@a", "pad@a"], "group": "b", "join": ["q"], "leave": ["p"]})
        assert [(d["id"], d["pools"]) for d in moved.json()] == [("phone@b", ["q"]), ("pad@b", ["q"])]
        assert c.get("/api/network").json()["revision"] == revision + 1, "one edit"
        assert c.patch("/api/devices/pad@b", json={"leave": ["q"]}).json()["pools"] == []
        r = c.patch("/api/devices", json={"devices": ["phone@b"], "join": ["nope"]})
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_pool")
        assert c.patch("/api/devices", json={"devices": []}).status_code == 422
        # Another phone, of a, beside b's.
        assert c.post("/api/devices", json={"name": "phone", "group": "a"}).json()["id"] == "phone@a"
        r = c.post("/api/devices/revoke", json={"devices": ["phone@b", "nobody@b"]})
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_device")
        assert c.post("/api/devices/revoke", json={"devices": ["phone@a", "phone@b", "pad@b"]}).status_code == 204
        assert c.get("/api/devices").json() == [] and c.get("/api/pools").json() == {"p": [], "q": ["203.0.113.5"]}


def test_links_publish_a_rollout_and_the_recovery_kit_ask_for_a_recent_sign_in(tmp_path, monkeypatch):
    from test_auth import STEP_UP, T, aging, enrol_totp

    ago = aging(monkeypatch)
    with started(tmp_path) as c:
        c.app.state.auth.login.wall = lambda: T
        signed_up(c)
        enrol_totp(c, T)
        ago[0] = STEP_UP + 1
        for method, path, body in (("GET", "/api/devices/x/links", None), ("POST", "/api/apply", {"revision": 0, "digest": "0" * 64}),
                                   ("POST", "/api/rollout/next", {"wave": 0}), ("POST", "/api/rollout/stop", None),
                                   ("POST", "/api/recovery-kit", {"generate": True}),
                                   ("PUT", "/api/alerts", {"chat": "-100123", "token": ""})):
            r = c.request(method, path, json=body)
            assert (r.status_code, r.headers["x-error-code"]) == (403, "manager.step_up"), path
        assert c.get("/api/apply").status_code == 200 and c.post("/api/groups", json={"name": "a"}).status_code == 201, \
            "previews and edits ask for none"
        assert c.post("/api/devices/x@a/keep").headers["x-error-code"] == "manager.no_device", "Keep, an edit, none"


def test_publish_through_the_api_sends_the_preview_then_snapshots(tmp_path):
    from test_apply import network
    from test_observe import Fake, facts

    from dotdash_manager.adapters.morzer import Authority

    with started(tmp_path / "data") as c:
        signed_up(c)
        net = network(_with_tablet())
        net.authority = Authority(target=f"file://{tmp_path}/bucket", key="k", identity="i")
        c.app.state.vault.network = net
        c.app.state.observer.morzer = mz = Fake(facts(net))
        assert c.post("/api/observe").status_code == 204 and c.app.state.vault.network.observed.facts
        p = c.get("/api/apply").json()
        assert [m["state"] for m in p["machines"]] == ["first"] * 4 and p["blocked"] == []
        r = c.post("/api/apply", json={"revision": p["revision"] + 1, "digest": p["digest"]})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.stale")
        sent = c.post("/api/apply", json={"revision": p["revision"], "digest": p["digest"]}).json()["sent"]
        assert [s["name"] for s in sent] == ["a1", "r1", "r2", "c1"] and len(mz.sent) == 4
        b = c.get("/api/backups").json()
        # The newest is the publish's; the first observe took a daily one, a
        # second earlier or overwritten within the same second.
        newest = json.loads((tmp_path / "data/backups" / b["local"][0]["name"]).read_text())
        assert newest["reason"] == "publish" and b["last_bucket"]["ok"] and (tmp_path / "bucket/backups/manager").is_dir()
        assert c.get("/api/devices").json()[1] == {"id": "tablet@a", "name": "tablet", "group": "a", "desktop": False, "pools": [],
                                                   "state": "live", "was": None, "from": None,
                                                   "warnings": []}
        links = c.get("/api/devices/tablet@a/links").json()
        assert links["links"][0]["url"].startswith("https://a1.example.net/") and links["pending"] is None
        assert (links["links"][0]["name"], links["links"][0]["relay"]) == ("a1", False)
        assert links["links"][0]["qr"].startswith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '), \
            "no width or height: the page sizes it"
        c.post("/api/devices/tablet@a/renew")
        r = c.get("/api/devices/tablet@a/links").json()
        assert r["links"] == links["links"] and r["pending"] == "renewed in the draft: Publish to change its links"
        r = c.get("/api/devices/nobody@a/links")
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_device")
        # Renamed, its links are live's until Publish, by the name live has.
        c.delete("/api/draft")
        c.post("/api/devices/tablet@a/rename", json={"name": "pad"})
        r = c.get("/api/devices/pad@a/links").json()
        assert r["links"] == links["links"] and r["pending"] == "renamed in the draft: Publish to change its links"
        # Revoked, then kept: as live has it, its links as they were.
        c.delete("/api/draft")
        assert c.delete("/api/devices/tablet@a").status_code == 204
        assert c.get("/api/devices").json()[1]["state"] == "revoked"
        assert c.post("/api/devices/tablet@a/keep").json()["state"] == "live"
        assert c.app.state.vault.network.draft == c.app.state.vault.network.live
        r = c.post("/api/devices/tablet@a/keep")
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.not_revoked")
        r = c.post("/api/devices/nobody@a/keep")
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_device")


def _with_tablet() -> str:
    from test_apply import SUB
    return SUB.replace('["phone"]', '["phone", "tablet"]')


def test_restore_from_a_snapshot_or_a_kit_at_setup_alone(tmp_path):
    with started(tmp_path / "a") as c:
        signed_up(c)
        c.post("/api/groups", json={"name": "a"})
        c.post("/api/devices", json={"name": "phone"})
        # As the snapshot holds it: before its own line in the activity log.
        net = c.app.state.vault.network.model_copy(deep=True)
        c.post("/api/backups")
        snap = json.loads(next((tmp_path / "a/backups").iterdir()).read_text())
    for name, body in (("b", {"snapshot": snap}), ("c", {"network": net.dump()})):
        with started(tmp_path / name) as c:
            code = c.app.state.vault.code
            for wrong in ({}, {"snapshot": snap, "network": net.dump()}):
                assert c.post("/api/restore", json={"code": code, "passphrase": PASS, **wrong}).status_code == 422
            r = c.post("/api/restore", json={"code": "guess", "passphrase": PASS, **body})
            assert r.headers["x-error-code"] == "manager.setup_code"
            assert c.post("/api/restore", json={"code": code, "passphrase": PASS, **body}).json()["state"] == "unlocked"
            assert c.app.state.vault.network == net and c.get("/api/devices").json()[0]["name"] == "phone", "signed in"
            r = c.post("/api/restore", json={"code": code, "passphrase": PASS, **body})
            assert r.headers["x-error-code"] == "manager.set_up"


def test_a_machine_or_device_is_renamed_through_the_api(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        c.post("/api/groups", json={"name": "a"})
        c.post("/api/devices", json={"name": "phone"})
        relay = {"kind": "relay", "groups": None}
        assert c.post("/api/machines", json={"name": "r1", "settings": relay}).status_code == 201
        r = c.post("/api/machines/r1/rename", json={"name": "edge", "links": True}).json()
        assert (r["name"], r["folder"], r["link_name"]) == ("edge", "r1", "edge")
        assert "link_name" not in r["settings"] and "folder" not in r["settings"]
        r = c.post("/api/machines/nope/rename", json={"name": "x"})
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_machine")
        d = c.post("/api/devices/phone@a/rename", json={"name": "mobile"}).json()
        assert (d["id"], d["name"]) == ("mobile@a", "mobile")


def test_a_machine_rename_and_its_undo_put_back_its_folder_and_link_name_exactly(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        c.post("/api/groups", json={"name": "a"})
        c.post("/api/machines", json={"name": "r1", "settings": {"kind": "relay", "groups": None}})
        net = c.app.state.vault.network
        net.live = net.draft.model_copy(deep=True)

        def copies(name: str) -> list:
            return [(m.name, m.folder, m.link_name) for m in (net.draft.roster.find(name), net.live.roster.find(name))]

        before = (net.draft, net.live)
        r = c.post("/api/machines/r1/rename", json={"name": "edge", "links": True}).json()
        assert copies("edge") == [("edge", "r1", "edge"), ("edge", "r1", None)]
        assert r["undo"] == {"name": "r1", "links": True, "link_name": None}
        assert c.post("/api/machines/edge/rename", json=r["undo"]).status_code == 200
        assert (net.draft, net.live) == before and net.observed.former == {"edge": "r1"}
        # A link_name a rename set before, under another name since: put back as it was.
        c.post("/api/machines/r1/rename", json={"name": "nice", "links": True})
        c.post("/api/machines/nice/rename", json={"name": "r2"})
        before = (net.draft, net.live)
        assert copies("r2") == [("r2", "r1", "nice"), ("r2", "r1", None)]
        undo = c.post("/api/machines/r2/rename", json={"name": "edge", "links": True}).json()["undo"]
        assert undo == {"name": "r2", "links": True, "link_name": "nice"}
        c.post("/api/machines/edge/rename", json=undo)
        assert (net.draft, net.live) == before
        # Without links its undo leaves the link_name as it is.
        undo = c.post("/api/machines/r2/rename", json={"name": "edge"}).json()["undo"]
        c.post("/api/machines/edge/rename", json=undo)
        assert (net.draft, net.live) == before


def test_how_long_an_update_reads_updating_is_the_managers_own(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        n = c.get("/api/network").json()
        assert n["update_minutes"] == 30
        edit = {k: n[k] for k in ("subscription", "ipv6", "direct", "subscription_refresh", "cdn_extra", "auto_apply",
                                  "valid_days", "observe_every")}
        r = c.put("/api/network", json={**edit, "update_minutes": 45}).json()
        assert r["update_minutes"] == 45 and r["revision"] == n["revision"], "not the draft's: nothing to publish"
        assert c.app.state.vault.network.settings.update_minutes == 45
        for bad in (9, 61):
            assert c.put("/api/network", json={**edit, "update_minutes": bad}).status_code == 422


def test_the_slow_line_is_the_managers_own_and_saves_at_once(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        n = c.get("/api/network").json()
        assert n["slow_ms"] == 300
        edit = {k: n[k] for k in ("subscription", "ipv6", "direct", "subscription_refresh", "cdn_extra", "auto_apply",
                                  "valid_days", "observe_every")}
        revision = n["revision"]
        r = c.put("/api/network", json={**edit, "slow_ms": 450}).json()
        assert r["slow_ms"] == 450 and r["revision"] == revision, "not the draft's: nothing to publish"
        assert c.app.state.vault.network.settings.slow_ms == 450
        assert c.put("/api/network", json=edit).json()["slow_ms"] == 450, "unset keeps it"
        for bad in (49, 5001):
            assert c.put("/api/network", json={**edit, "slow_ms": bad}).status_code == 422
        # The CDN line likewise: 80 % through by default, kept when unset.
        assert n["cdn_through"] == 80
        assert c.put("/api/network", json={**edit, "cdn_through": 90}).json()["cdn_through"] == 90
        assert c.put("/api/network", json=edit).json()["cdn_through"] == 90
        for bad in (0, 101):
            assert c.put("/api/network", json={**edit, "cdn_through": bad}).status_code == 422


def test_a_canarys_own_slow_lines_save_at_once_and_follow_renames(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        c.post("/api/groups", json={"name": "a"})
        for name, settings in (("a1", {"kind": "server", "group": "a"}), ("r1", {"kind": "relay", "groups": None}),
                               ("c1", {"kind": "canary", "watches": ["a1", "r1"]})):
            assert c.post("/api/machines", json={"name": name, "settings": settings}).status_code == 201
        net = c.app.state.vault.network
        revision = net.revision
        assert c.patch("/api/machines/c1", json={"slow": {"r1": 450}}).status_code == 200
        assert c.get("/api/network").json()["slow_lines"] == {"c1": {"r1": 450}}
        assert net.revision == revision, "not the draft's: nothing to publish"
        # Whole: a target left out takes the default again; none left, no entry.
        c.patch("/api/machines/c1", json={"slow": {"a1": 120}})
        assert net.settings.slow_lines == {"c1": {"a1": 120}}
        # A target it stops watching in the same edit can't keep one; refused, nothing changes.
        r = c.patch("/api/machines/c1", json={"settings": {"kind": "canary", "watches": ["r1"]}, "slow": {"a1": 120}})
        assert r.status_code == 422 and net.settings.slow_lines == {"c1": {"a1": 120}} and net.revision == revision
        for bad in ({"slow": {"a1": 49}}, {"slow": {"nope": 300}}):
            assert c.patch("/api/machines/c1", json=bad).status_code == 422
        assert c.patch("/api/machines/r1", json={"slow": {"a1": 300}}).headers["x-error-code"] == "manager.invalid"
        # Renamed, canary or target, the lines follow.
        c.post("/api/machines/a1/rename", json={"name": "a2"})
        c.post("/api/machines/c1/rename", json={"name": "c2"})
        assert net.settings.slow_lines == {"c2": {"a2": 120}}
        assert c.patch("/api/machines/c2", json={"slow": {}}).status_code == 200 and net.settings.slow_lines == {}


def test_what_0_26_kept_opens_in_this_release():
    """The fields added since read as their defaults from a store without them."""
    from dotdash_manager.app.aggregate import Observed, Settings

    old = Aggregate().dump()
    for gone in ("activity", "checks"):
        del old["observed"][gone]
    for gone in ("slow_ms", "slow_lines", "cdn_through"):
        del old["settings"][gone]
    net = Aggregate.load(old)
    assert net.observed == Observed() and net.settings == Settings() and net.settings.slow_ms == 300
    assert (net.settings.slow_lines, net.settings.cdn_through) == ({}, 80)
