"""The sync hint: the registration the manager takes, its update to acme-dns,
and the lines a ticket gives machines to read it."""

import json
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from dotdash_manager import Refused
from dotdash_manager.app import hint
from dotdash_manager.core import join
from test_api import signed_up, started
from test_join import make, stand_in

LINE = {"username": "5d26a340-2e1d-4b6b-af1a-4aab569897b7", "password": "aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5zA7b",
        "subdomain": "37c51280-79ca-435f-af32-c775eb67e2ab",
        "fulldomain": "37c51280-79ca-435f-af32-c775eb67e2ab.auth.example.org", "server_url": "https://auth.example.org"}


def test_the_line_register_hint_prints_and_nothing_else():
    assert hint.parse(json.dumps(LINE)).fulldomain == LINE["fulldomain"]
    for bad, says in [("nope", "Not JSON"), ("[1]", "Not a registration"),
                      (json.dumps({**LINE, "server_url": "ftp://x"}), "server_url"),
                      (json.dumps({k: v for k, v in LINE.items() if k != "fulldomain"}), "fulldomain"),
                      (json.dumps({**LINE, "password": "short"}), "password")]:
        with pytest.raises(Refused, match=says):
            hint.parse(bad)


@pytest.fixture
def acme_dns(monkeypatch):
    """A stand-in acme-dns /update on loopback, which keeps what it was sent
    and answers with status."""
    for var in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
        monkeypatch.delenv(var, raising=False)
    got, status = [], [200]

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            got.append((self.path, dict(self.headers), json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
            self.send_response(status[0])
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", got, status
    server.shutdown()


def test_an_update_sends_a_new_random_43_character_value_with_the_credential(acme_dns):
    url, got, status = acme_dns
    h = hint.parse(json.dumps({**LINE, "server_url": url}))
    assert hint.update(h) == f"{LINE['fulldomain']} changed"
    hint.update(h)
    (path, headers, body), (_, _, again) = got
    assert path == "/update" and headers["X-Api-User"] == LINE["username"] and headers["X-Api-Key"] == LINE["password"]
    assert body["subdomain"] == LINE["subdomain"] and len(body["txt"]) == 43 and again["txt"] != body["txt"]
    status[0] = 401
    with pytest.raises(Refused, match="acme-dns refused the update: 401"):
        hint.update(h)
    with pytest.raises(Refused, match="did not answer"):
        hint.update(hint.parse(json.dumps({**LINE, "server_url": "http://127.0.0.1:1"})))


def test_a_ticket_has_the_machine_read_the_hint_and_an_old_morzer_goes_on_without(tmp_path):
    s = make(site="site.example", entry_host="203.0.113.7", hint=LINE["fulldomain"])
    assert f"sync.hint={LINE['fulldomain']} sync.hint_interval=60s sync.interval=1h" in s
    assert s.index("sync.interval=2m") < s.index("sync.interval=1h"), "the hint's hourly listing comes last"
    assert "sync.hint" not in make(site="site.example", entry_host="203.0.113.7")
    stand_in(tmp_path, refuse="config set sync.hint")
    r = subprocess.run(["sh"], input=s, capture_output=True, text=True, env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    assert "reads no sync hint" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"
    assert "sync.hint=" in join.takeover("r1", "relay", "true", "s3://b", "RW", "age1me", "age1me", hint="h.example.org")


def test_the_hint_is_set_shown_without_its_credential_tested_and_cleared(tmp_path, acme_dns):
    url, got, _ = acme_dns
    with started(tmp_path) as c:
        signed_up(c)
        assert c.get("/api/network/hint").json() == {"name": None, "server_url": None, "last": None}
        assert c.post("/api/network/hint/test").headers["x-error-code"] == "manager.no_hint"
        r = c.put("/api/network/hint", json={"account": "{}"})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid")
        r = c.put("/api/network/hint", json={"account": json.dumps({**LINE, "server_url": url})})
        assert r.json()["name"] == LINE["fulldomain"] and LINE["password"] not in r.text
        r = c.post("/api/network/hint/test")
        assert r.json()["ok"] and len(got) == 1
        assert c.get("/api/network/hint").json()["last"]["ok"]
        assert c.delete("/api/network/hint").status_code == 204
        assert c.get("/api/network/hint").json()["name"] is None


def test_a_round_that_sent_a_document_changes_the_hint_and_one_that_sent_none_does_not():
    import asyncio

    from dotdash_manager.app.observe import Observer

    class Vault:
        network = None

    o, nudged = Observer(Vault()), []

    async def nudge():
        nudged.append(1)

    for sent in (True, False, None):
        async def _observe(sent=sent):
            return sent
        o._observe, o.nudge = _observe, nudge
        asyncio.run(o.observe())
    assert nudged == [1]
