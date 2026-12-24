"""The manager's proxy (api.app.outbound): every request it makes leaves
through it, its own loopback excepted."""

import json
import os
import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from dotdash_manager.adapters.bucket import S3
from dotdash_manager.api.app import outbound
from dotdash_manager.app import hint

NAMES = ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "https_proxy", "http_proxy", "all_proxy", "NO_PROXY", "no_proxy")


@pytest.fixture
def env(monkeypatch):
    for name in NAMES:
        monkeypatch.delenv(name, raising=False)
    yield
    for name in NAMES:
        os.environ.pop(name, None)


def test_a_proxy_goes_into_the_environment_every_client_reads_and_a_bad_one_is_refused_unquoted(env):
    outbound(None)
    outbound("none")
    assert not any(n in os.environ for n in NAMES), "none: direct, as before"
    outbound("socks5h://u:p@203.0.113.9:1080")
    assert os.environ["HTTPS_PROXY"] == os.environ["ALL_PROXY"] == "socks5h://u:p@203.0.113.9:1080"
    assert "127.0.0.1" in os.environ["NO_PROXY"]
    with pytest.raises(SystemExit) as e:
        outbound("ftp://u:secretpass@203.0.113.9:21")
    assert "secretpass" not in str(e.value)


def test_the_hint_update_goes_through_the_proxy(env):
    seen = []

    class Proxy(BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append(self.requestline)
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Proxy)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        outbound(f"http://127.0.0.1:{server.server_port}")
        os.environ["NO_PROXY"] = os.environ["no_proxy"] = ""
        h = hint.parse(json.dumps({"username": "5d26a340-2e1d-4b6b-af1a-4aab569897b7",
                                   "password": "aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5zA7b",
                                   "subdomain": "37c51280-79ca-435f-af32-c775eb67e2ab",
                                   "fulldomain": "37c51280-79ca-435f-af32-c775eb67e2ab.auth.example.org",
                                   "server_url": "http://auth.example.org"}))
        hint.update(h)
    finally:
        server.shutdown()
    assert seen == ["POST http://auth.example.org/update HTTP/1.1"]


def test_a_snapshot_goes_to_the_bucket_through_a_socks_proxy(env):
    """A SOCKS5 proxy (RFC 1928) that plays the object store itself."""
    asked = []

    def serve(server):
        c, _ = server.accept()
        with c, c.makefile("rb") as r:
            r.read(r.read(2)[1])
            c.sendall(b"\x05\x00")
            r.read(4)
            asked.append(r.read(r.read(1)[0]).decode())
            r.read(2)
            c.sendall(b"\x05\x00\x00\x01" + bytes(6))
            asked.append(r.readline().decode().strip())
            headers = [line.lower().split(b":") for line in iter(r.readline, b"\r\n")]
            asked.append(r.read(int(next(v for k, v, *_ in headers if k == b"content-length"))))
            c.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n")

    with socket.create_server(("127.0.0.1", 0)) as server:
        t = threading.Thread(target=serve, args=(server,), daemon=True)
        t.start()
        outbound(f"socks5h://127.0.0.1:{server.getsockname()[1]}")
        S3("b", "net", {"access_key_id": "a", "secret_access_key": "s", "endpoint": "http://s3.example.net"}).put("x", b"sealed")
        t.join(5)
    assert asked == ["s3.example.net", "PUT /b/net/backups/manager/x HTTP/1.1", b"sealed"]
