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
        assert c.get("/api/network/hint").json() == {"name": None, "server_url": None, "last": None, "resolver": None}
        assert c.post("/api/network/hint/test").headers["x-error-code"] == "manager.no_hint"
        r = c.put("/api/network/hint", json={"account": "{}"})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid")
        r = c.put("/api/network/hint", json={"account": json.dumps({**LINE, "server_url": url})})
        assert r.json()["name"] == LINE["fulldomain"] and LINE["password"] not in r.text
        r = c.post("/api/network/hint/test")
        assert r.json()["ok"] and len(got) == 1
        assert c.get("/api/network/hint").json()["last"]["ok"]
        for bad in ("http://dns.example/dns-query", "https://u:p@dns.example/q", "https://dns.example/q?name=x",
                    "https://dns.example/q#f"):
            assert c.put("/api/network/hint/resolver", json={"resolver": bad}).status_code == 422, bad
        r = c.put("/api/network/hint/resolver", json={"resolver": "https://dns.example/dns-query"})
        assert r.json()["resolver"] == "https://dns.example/dns-query"
        assert c.put("/api/network/hint/resolver", json={"resolver": None}).json()["resolver"] is None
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

    async def watch():
        pass

    for sent in (True, False, None):
        async def _observe(sent=sent):
            return sent
        o._observe, o.nudge, o.watch = _observe, nudge, watch
        asyncio.run(o.observe())
    assert nudged == [1]


def test_a_relay_syncing_through_its_tunnel_reads_the_hint_through_it(tmp_path):
    """With sync.proxy set, the resolver is set beside it, on its own line, so
    a morzer before 0.21 refusing it keeps the tunnel; without a resolver, or
    when the tunnel doesn't answer, or off, the local resolver again."""
    run = lambda s: subprocess.run(["sh"], input=s, capture_output=True, text=True,
                                   env={"PATH": f"{tmp_path}:/usr/bin:/bin"}, check=True)
    doh, p, t = "https://dns.example/dns-query", join.TUNNEL, "s3://b/net/backups/r1"
    at = {"site": "site.example", "entry_host": "203.0.113.7", "hint": LINE["fulldomain"]}
    stand_in(tmp_path, refuse="config set sync.hint_resolver")
    r = run(make(tunnel="on", resolver=doh, **at))
    calls = (tmp_path / "calls").read_text().splitlines()
    assert f"config set sync.proxy={p}" in calls and f"config set sync.hint_resolver={doh}" in calls
    assert "through the local resolver" in r.stderr and r.stdout == "dotdash-joined r1 inst_7 RW7=\n"
    for kw, why in [({"tunnel": "on"}, "no resolver"), ({"tunnel": "off"}, "off")]:
        (tmp_path / "calls").unlink()
        stand_in(tmp_path, proxy=p)
        run(make(**kw, **at))
        assert "config unset sync.hint_resolver" in (tmp_path / "calls").read_text(), why
    (tmp_path / "calls").unlink()
    stand_in(tmp_path, refuse=f"backup target add {t} --proxy")
    run(make(tunnel="on", resolver=doh, **at))
    assert "sync.hint_resolver" not in (tmp_path / "calls").read_text(), "direct, so the local resolver stays"
    assert "hint_resolver" not in make(resolver=doh, **at), "not a relay through its tunnel"
