import base64
import hashlib
import json
import os
import signal
import struct
from datetime import timedelta

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from dotdash_manager.adapters import sealed
from dotdash_manager.api import app as app_module
from dotdash_manager.api.app import VAULT_ROUTES, create_app
from dotdash_manager.api.auth import ANONYMOUS
from dotdash_manager.app.login import TTL, hotp, totp_step
from fastapi.testclient import TestClient
from forze.application.hooks.authn import plans

PASS = "correct horse battery staple"
STEP_UP = 600  # seconds a sign-in counts as recent


def aging(monkeypatch) -> list[float]:
    """Seconds every sign-in looks older by, to forze's RecentAuthRequired."""
    ago, now = [0.0], plans.utcnow
    monkeypatch.setattr(plans, "utcnow", lambda: now() + timedelta(seconds=ago[0]))
    return ago
ORIGIN = "http://localhost:8470"
T = 1_800_000_000  # a TOTP step boundary


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def started(data) -> TestClient:
    # https only for httpx's cookie jar, which keeps Secure cookies for https; browsers send them to http://localhost.
    return TestClient(create_app(data), base_url="https://localhost:8470", headers={"origin": ORIGIN})


def set_up(c: TestClient) -> None:
    r = c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
    assert r.status_code == 200, r.text


def refused(r, status=401, code="manager.sign_in"):
    assert (r.status_code, r.headers.get("x-error-code")) == (status, code), r.text


class Authenticator:
    """A software passkey: ES256, attestation none, a sign counter."""

    def __init__(self):
        self.key, self.id, self.count, self.handle = ec.generate_private_key(ec.SECP256R1()), os.urandom(16), 0, None

    @staticmethod
    def client_data(kind, options, origin):
        return json.dumps({"type": kind, "challenge": options["challenge"], "origin": origin}).encode()

    def create(self, options, origin=ORIGIN, rp_id="localhost", flags=0x45):
        self.handle = options["user"]["id"]
        n = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: n.x.to_bytes(32), -3: n.y.to_bytes(32)})
        auth_data = (hashlib.sha256(rp_id.encode()).digest() + bytes([flags]) + struct.pack(">I", self.count)
                     + bytes(16) + struct.pack(">H", len(self.id)) + self.id + cose)
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth_data})
        return {"id": b64(self.id), "rawId": b64(self.id), "type": "public-key", "clientExtensionResults": {},
                "response": {"clientDataJSON": b64(self.client_data("webauthn.create", options, origin)),
                             "attestationObject": b64(attestation), "transports": ["usb"]}}

    def get(self, options, origin=ORIGIN, rp_id="localhost", flags=0x05, count=None):
        if count is None:
            self.count = count = self.count + 1
        auth_data = hashlib.sha256(rp_id.encode()).digest() + bytes([flags]) + struct.pack(">I", count)
        client_data = self.client_data("webauthn.get", options, origin)
        signature = self.key.sign(auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": b64(self.id), "rawId": b64(self.id), "type": "public-key", "clientExtensionResults": {},
                "response": {"clientDataJSON": b64(client_data), "authenticatorData": b64(auth_data),
                             "signature": b64(signature), "userHandle": self.handle}}


def enrol_passkey(c, key, label="Key"):
    begun = c.post("/api/auth/factors/passkeys/options").json()
    assert begun["options"]["authenticatorSelection"]["userVerification"] == "required"
    assert begun["options"]["attestation"] == "none" and begun["options"]["rp"]["id"] == "localhost"
    return c.post("/api/auth/factors/passkeys",
                  json={"ceremony": begun["ceremony"], "credential": key.create(begun["options"]), "label": label})


def passkey_sign_in(c, key, **kw):
    begun = c.post("/api/auth/passkey/options").json()
    return c.post("/api/auth/passkey", json={"ceremony": begun["ceremony"], "credential": key.get(begun["options"], **kw)})


def code_at(secret, t):
    return hotp(base64.b32decode(secret), int(t) // 30)


def enrol_totp(c, now):
    begun = c.post("/api/auth/factors/totp").json()
    assert begun["uri"].startswith("otpauth://totp/dotdash-manager:operator?secret=" + begun["secret"])
    r = c.post("/api/auth/factors/totp/confirm", json={"enrolment": begun["enrolment"], "code": code_at(begun["secret"], now)})
    assert r.status_code == 204, r.text
    return begun["secret"]


@pytest.mark.parametrize(("key", "digest", "vectors"), [
    (b"12345678901234567890", "sha1",
     {59: "94287082", 1111111109: "07081804", 1111111111: "14050471", 1234567890: "89005924", 2000000000: "69279037",
      20000000000: "65353130"}),
    ((b"1234567890" * 4)[:32], "sha256",
     {59: "46119246", 1111111109: "68084774", 1111111111: "67062674", 1234567890: "91819424", 2000000000: "90698825",
      20000000000: "77737706"}),
    (b"1234567890" * 6 + b"1234", "sha512",
     {59: "90693936", 1111111109: "25091201", 1111111111: "99943326", 1234567890: "93441116", 2000000000: "38618901",
      20000000000: "47863826"}),
])
def test_totp_meets_the_rfc_6238_vectors(key, digest, vectors):
    for t, code in vectors.items():
        assert hotp(key, t // 30, 8, digest) == code


def test_a_totp_code_works_within_one_step_and_once():
    secret = base64.b32encode(os.urandom(20)).decode()
    for skew in -30, 0, 30:
        assert totp_step(secret, code_at(secret, T + skew), 0, T) == (T + skew) // 30
    for skew in -60, 60:
        assert totp_step(secret, code_at(secret, T + skew), 0, T) is None
    # After a step is used, it and every earlier one are refused.
    assert totp_step(secret, code_at(secret, T), T // 30, T) is None
    assert totp_step(secret, code_at(secret, T - 30), T // 30, T) is None
    assert totp_step(secret, code_at(secret, T + 30), T // 30, T) == T // 30 + 1


def test_every_api_route_but_the_allowlist_needs_a_session(tmp_path):
    with started(tmp_path) as c:
        set_up(c)
    with started(tmp_path) as c:
        assert c.post("/api/unlock", json={"passphrase": PASS}).status_code == 200
        allowed = VAULT_ROUTES | ANONYMOUS
        routes = [(m.upper(), path) for path, ops in c.app.openapi()["paths"].items() for m in ops
                  if path not in allowed]
        assert ("POST", "/api/lock") in routes and ("GET", "/api/auth/factors") in routes
        for method, path in routes + [("GET", "/api/later"), ("DELETE", "/api/later")]:
            r = c.request(method, path.replace("{id}", "x"))
            assert r.status_code == 401 and r.headers["x-error-code"] == "auth_required", (method, path)
        assert c.get("/api/status").status_code == 200
        assert c.post("/api/auth/passkey/options").status_code == 200
        assert c.get("/elsewhere").status_code == 404, "the SPA's files will need no session"


@pytest.mark.parametrize("origin", [None, "http://evil.example", "http://localhost:8471", "http://127.0.0.1:8470",
                                    "https://localhost:8470", "null"])
def test_an_unsafe_request_from_any_other_origin_is_refused(tmp_path, origin):
    with started(tmp_path) as c:
        headers = {"origin": origin} if origin else {}
        if not origin:
            del c.headers["origin"]
        for method, path in ("POST", "/api/setup"), ("POST", "/api/auth/totp"), ("DELETE", "/api/auth/factors/totp"):
            r = c.request(method, path, headers=headers, json={})
            assert r.status_code == 403 and r.headers["x-error-code"] == "manager.origin", (method, path)
        assert c.get("/api/status", headers=headers).status_code == 200, "a GET needs no Origin"


def test_every_response_carries_the_security_headers(tmp_path):
    with started(tmp_path) as c:
        responses = {
            "ok": c.get("/api/status"),
            "locked": c.get("/api/auth/factors"),
            "misdirected": c.get("/api/status", headers={"host": "evil.example"}),
            "cross-origin": c.post("/api/setup", headers={"origin": "http://evil.example"}),
            "not api": c.get("/"),
        }
        set_up(c)
        responses["signed in"] = c.get("/api/auth/factors")
        c.post("/api/auth/logout")
        responses["signed out"] = c.get("/api/auth/factors")
    assert {k: r.status_code for k, r in responses.items()} == {
        "ok": 200, "locked": 503, "misdirected": 421, "cross-origin": 403, "not api": 404, "signed in": 200,
        "signed out": 401}
    for name, r in responses.items():
        assert "frame-ancestors 'none'" in r.headers["content-security-policy"], name
        assert r.headers["referrer-policy"] == "no-referrer" and r.headers["x-content-type-options"] == "nosniff", name
        assert ("cache-control" not in r.headers) if name == "not api" else r.headers["cache-control"] == "no-store", name
        assert not any(h.startswith("access-control-") for h in r.headers), name


def test_setup_signs_in_with_strict_cookies_and_sessions_die_with_the_process(tmp_path):
    with started(tmp_path) as c:
        r = c.post("/api/setup", json={"code": c.app.state.vault.code, "passphrase": PASS})
        cookies = {h.split("=")[0]: h for h in r.headers.get_list("set-cookie")}
        assert set(cookies) == {"ddm_access", "ddm_refresh"}
        for name, path in ("ddm_access", "/api"), ("ddm_refresh", "/api/auth"):
            assert {"HttpOnly", f"Path={path}", "SameSite=strict", "Secure"} <= set(cookies[name].split("; ")), name
        assert "access_token" not in r.text
        access = c.cookies.get("ddm_access", path="/api")
        assert c.get("/api/auth/factors").json() == {"passkeys": [], "totp": False, "recovery_codes": 0}
        r = c.post("/api/auth/refresh")
        assert r.status_code == 200 and c.cookies.get("ddm_access", path="/api") != access
        assert c.post("/api/auth/logout").status_code == 204
        assert c.get("/api/auth/factors").status_code == 401
    with started(tmp_path) as c:
        c.post("/api/unlock", json={"passphrase": PASS})
        assert c.get("/api/auth/factors", headers={"cookie": f"ddm_access={access}"}).status_code == 401


def test_passkeys_enrol_sign_in_and_revoke(tmp_path):
    first, second = Authenticator(), Authenticator()
    with started(tmp_path) as c:
        set_up(c)
        r = enrol_passkey(c, first, "Laptop key")
        assert r.status_code == 200 and r.json()["label"] == "Laptop key" and r.json()["transports"] == ["usb"]
        assert "public_key" not in r.json() and "sign_count" not in r.json()
        refused(enrol_passkey(c, first), 409, "manager.passkey_registered")
        assert enrol_passkey(c, second).status_code == 200
        listed = c.get("/api/auth/factors").json()["passkeys"]
        assert [p["label"] for p in listed] == ["Laptop key", "Key"] and "public_key" not in json.dumps(listed)

        c.post("/api/auth/logout")
        for key in first, second, first:
            assert passkey_sign_in(c, key).status_code == 200
            assert c.get("/api/auth/factors").status_code == 200
        assert c.app.state.auth.login.factors.passkeys[0].sign_count == first.count == 2

        assert c.delete(f"/api/auth/factors/passkeys/{b64(second.id)}").status_code == 204
        refused(c.delete(f"/api/auth/factors/passkeys/{b64(first.id)}"), 409, "manager.last_factor")
        refused(passkey_sign_in(c, second))
        assert b64(first.id).encode() not in (tmp_path / "network.sealed").read_bytes()


def test_a_passkey_answer_that_is_off_in_any_way_is_refused_alike(tmp_path):
    key, other = Authenticator(), Authenticator()
    with started(tmp_path) as c:
        set_up(c)
        assert enrol_passkey(c, key).status_code == 200
        other.handle = key.handle
        login = c.app.state.auth.login

        def answer(ceremony, credential):
            return c.post("/api/auth/passkey", json={"ceremony": ceremony, "credential": credential})

        def options():
            return c.post("/api/auth/passkey/options").json()

        cases = {
            "wrong origin": lambda o: answer(o["ceremony"], key.get(o["options"], origin="http://localhost:8471")),
            "wrong rp id": lambda o: answer(o["ceremony"], key.get(o["options"], rp_id="evil.example")),
            "no user verification": lambda o: answer(o["ceremony"], key.get(o["options"], flags=0x01)),
            "counter regression": lambda o: answer(o["ceremony"], key.get(o["options"], count=1)),
            "unknown passkey": lambda o: answer(o["ceremony"], other.get(o["options"])),
            "no such ceremony": lambda o: answer("made-up", key.get(o["options"])),
            "a registration's ceremony": lambda o: answer(c.post("/api/auth/factors/passkeys/options").json()["ceremony"],
                                                          key.get(o["options"])),
        }
        for name, case in cases.items():
            refused(case(options()))
            assert passkey_sign_in(c, key).status_code == 200, f"{name}: a good answer still signs in"

        o = options()
        good = key.get(o["options"])
        # Its last byte flipped: set to a fixed value instead, it was unchanged one run in 256.
        sig = base64.urlsafe_b64decode(good["response"]["signature"] + "==")
        good["response"]["signature"] = b64(sig[:-1] + bytes([sig[-1] ^ 1]))
        refused(answer(o["ceremony"], good))
        assert passkey_sign_in(c, key).status_code == 200

        # A ceremony works once, and only for 5 minutes.
        o = options()
        assert answer(o["ceremony"], key.get(o["options"])).status_code == 200
        refused(answer(o["ceremony"], key.get(o["options"])))
        o = options()
        later = login.clock() + TTL + 1
        login.clock = lambda: later
        refused(answer(o["ceremony"], key.get(o["options"])))


def test_a_registration_answer_that_is_off_is_refused(tmp_path):
    with started(tmp_path) as c:
        set_up(c)
        for kw in {"origin": "http://evil.example"}, {"rp_id": "evil.example"}, {"flags": 0x41}:
            begun = c.post("/api/auth/factors/passkeys/options").json()
            r = c.post("/api/auth/factors/passkeys",
                       json={"ceremony": begun["ceremony"], "credential": Authenticator().create(begun["options"], **kw)})
            refused(r, 422, "manager.passkey")
        assert c.get("/api/auth/factors").json()["passkeys"] == []


def test_failed_sign_ins_lock_the_login_out(tmp_path):
    key = Authenticator()
    with started(tmp_path) as c:
        set_up(c)
        enrol_passkey(c, key)
        for _ in range(5):
            refused(passkey_sign_in(c, key, flags=0x01))
        r = passkey_sign_in(c, key)
        assert r.status_code == 429 and r.headers["x-error-code"] == "login_locked" and "retry-after" in r.headers


def test_totp_with_the_passphrase_signs_in_and_each_code_works_once(tmp_path):
    with started(tmp_path) as c:
        set_up(c)
        now = [T]
        c.app.state.auth.login.wall = lambda: now[0]
        secret = enrol_totp(c, T)
        assert c.get("/api/auth/factors").json()["totp"] is True
        c.post("/api/auth/logout")

        def sign_in(t, passphrase=PASS):
            return c.post("/api/auth/totp", json={"code": code_at(secret, t), "passphrase": passphrase})

        refused(sign_in(T))  # the enrolment's own code is spent
        now[0] = T + 30
        refused(sign_in(T + 30, PASS + "!"))
        assert sign_in(T + 30).status_code == 200, "a wrong passphrase spends no code"
        refused(sign_in(T + 30))
        refused(sign_in(T))
        now[0] = T + 90
        refused(sign_in(T + 150))
        assert sign_in(T + 120).status_code == 200
        assert c.post("/api/auth/totp", json={"code": "12345", "passphrase": PASS}).status_code == 422
        assert secret.encode() not in (tmp_path / "network.sealed").read_bytes()


def test_recovery_codes_work_once_and_a_new_set_replaces_the_old(tmp_path):
    with started(tmp_path) as c:
        set_up(c)
        c.app.state.auth.login.wall = lambda: T
        enrol_totp(c, T)
        codes = c.post("/api/auth/factors/recovery-codes").json()["codes"]
        assert len(set(codes)) == 10 and all(len(code) == 19 and code.count("-") == 3 for code in codes)
        assert not any(code.replace("-", "").encode() in (tmp_path / "network.sealed").read_bytes() for code in codes)
        c.post("/api/auth/logout")

        def sign_in(code, passphrase=PASS):
            return c.post("/api/auth/recovery-code", json={"code": code, "passphrase": passphrase})

        refused(sign_in(codes[0], PASS + "!"))
        assert sign_in(codes[0].upper()).status_code == 200
        refused(sign_in(codes[0]))
        assert c.get("/api/auth/factors").json()["recovery_codes"] == 9
        assert c.post("/api/auth/factors/recovery-codes").status_code == 200
        refused(sign_in(codes[1]))


def test_changing_factors_asks_for_a_sign_in_in_the_last_10_minutes(tmp_path, monkeypatch):
    ago = aging(monkeypatch)
    with started(tmp_path) as c:
        auth = c.app.state.auth
        auth.login.wall = lambda: T
        set_up(c)
        # No factor yet: setup's session enrols the first whenever it likes.
        ago[0] = STEP_UP * 3
        secret = enrol_totp(c, T)
        refused(c.post("/api/auth/factors/recovery-codes"), 403, "manager.step_up")
        assert c.get("/api/auth/factors").status_code == 200, "reading needs no step-up"

        auth.login.wall = lambda: T + 30
        assert c.post("/api/auth/totp", json={"code": code_at(secret, T + 30), "passphrase": PASS}).status_code == 200
        ago[0] = 0
        assert c.post("/api/auth/factors/recovery-codes").status_code == 200
        # A refresh keeps the sign-in's time: its tokens carry it unchanged.
        ago[0] += STEP_UP - 60
        assert c.post("/api/auth/refresh").status_code == 200
        assert c.post("/api/auth/factors/totp").status_code == 200
        ago[0] += 61
        for method, path in ("POST", "/api/auth/factors/totp"), ("DELETE", "/api/auth/factors/totp"), \
                            ("POST", "/api/auth/factors/passkeys/options"):
            refused(c.request(method, path), 403, "manager.step_up")


def test_the_code_from_the_log_and_the_passphrase_reset_every_factor_and_session(tmp_path, capsys):
    key = Authenticator()
    with started(tmp_path) as c:
        auth, now = c.app.state.auth, [0.0]
        auth.clock = lambda: now[0]
        set_up(c)
        enrol_passkey(c, key)
        stale = c.cookies.get("ddm_access", path="/api")
        c.cookies.clear()

        assert c.post("/api/auth/recovery/start").status_code == 202
        code = capsys.readouterr().err.split()[-1]
        assert c.post("/api/auth/recovery/start").status_code == 202
        assert capsys.readouterr().err == "", "printed at most once a minute"

        def finish(code, passphrase=PASS):
            return c.post("/api/auth/recovery/finish", json={"code": code, "passphrase": passphrase})

        refused(finish("guess"))
        refused(finish(code, PASS + "!"))
        now[0] += 60
        assert c.post("/api/auth/recovery/start").status_code == 202
        assert capsys.readouterr().err.split()[-1] == code, "the live code again: a start never replaces it"
        assert finish(code).status_code == 200
        assert c.get("/api/auth/factors").json() == {"passkeys": [], "totp": False, "recovery_codes": 0}
        refused(finish(code))  # once
        c.cookies.clear()
        assert c.get("/api/auth/factors", headers={"cookie": f"ddm_access={stale}"}).status_code == 401
        refused(passkey_sign_in(c, key))

        now[0] += 60
        c.post("/api/auth/recovery/start")
        code = capsys.readouterr().err.split()[-1]
        now[0] += 601
        refused(finish(code))  # for 10 minutes


def test_lock_needs_a_session_then_exits(tmp_path, monkeypatch):
    kills = []
    monkeypatch.setattr(app_module.os, "kill", lambda pid, sig: kills.append((pid, sig)))
    with started(tmp_path) as c:
        set_up(c)
        assert c.post("/api/lock").status_code == 202
        assert kills == [(os.getpid(), signal.SIGTERM)]
        c.cookies.clear()
        assert c.post("/api/lock").status_code == 401 and len(kills) == 1


def test_a_new_passphrase_comes_with_a_new_master_key_and_the_service_exits(tmp_path, monkeypatch):
    kills, new = [], PASS + " again"
    monkeypatch.setattr(app_module.os, "kill", lambda pid, sig: kills.append((pid, sig)))
    key, net, nxt = tmp_path / "manager.key", tmp_path / "network.sealed", tmp_path / "network.sealed.next"
    with started(tmp_path) as c:
        set_up(c)
        old = key.read_bytes(), net.read_bytes()
        refused(c.post("/api/passphrase", json={"current": PASS + "!", "passphrase": new}), 422, "manager.passphrase")
        assert c.post("/api/passphrase", json={"current": PASS, "passphrase": new}).status_code == 202
        assert kills == [(os.getpid(), signal.SIGTERM)] and not nxt.exists()
        c.cookies.clear()
        assert c.post("/api/passphrase", json={"current": new, "passphrase": PASS}).status_code == 401
    changed = key.read_bytes(), net.read_bytes()
    # A snapshot from before still opens with the old passphrase, to a key that opens nothing sealed after.
    (tmp_path / "old.key").write_bytes(old[0])
    (tmp_path / "old.key").chmod(0o600)
    assert sealed.open_keys(tmp_path / "old.key", PASS) != sealed.open_keys(key, new)

    def unlock(passphrase):
        with started(tmp_path) as c:
            return c.post("/api/unlock", json={"passphrase": passphrase})

    refused(unlock(PASS), 401, sealed.WRONG_PASSPHRASE)
    assert unlock(new).status_code == 200
    # Cut short after manager.key was written: the unlock finishes the change.
    net.write_bytes(old[1])
    nxt.write_bytes(changed[1])
    assert unlock(new).status_code == 200 and net.read_bytes() == changed[1] and not nxt.exists()
    # Cut short before: manager.key is the old one, and the unlock drops what it can't open.
    key.write_bytes(old[0])
    net.write_bytes(old[1])
    nxt.write_bytes(changed[1])
    assert unlock(PASS).status_code == 200 and net.read_bytes() == old[1] and not nxt.exists()
