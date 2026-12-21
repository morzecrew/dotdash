"""The channel's newest release (app.releases), from a fake registry shaped as
bundle-ci's oras push leaves ghcr.io: a 401 with a Bearer challenge, an
anonymous token, one OCI manifest with the created annotation, and a layer
that is a tar.zst opening with manifest.yaml. Nothing here reaches ghcr.io."""

import asyncio
import hashlib
import io
import json
import os
import tarfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import httpx
import pytest
from compression import zstd
from test_proxy import env  # noqa: F401
from test_views import network

from dotdash_manager.api.app import outbound
from dotdash_manager.app import releases, views

# The real one: conftest's offline fixture stands in for it everywhere else.
from dotdash_manager.app.releases import (
    Failed,
    ReleaseInfo,
    Releases,
    fetch,
    latest_patches,
    list_tags,
)
from dotdash_manager.core.roster import COVER_APPS

MANIFEST = b"""api_version: selfhost/v1alpha1
kind: application-release
metadata:
  name: dotdash
  version: 0.27.0
compatibility:
  rollback_safe: true
  database: none
"""


def archive(manifest: bytes = MANIFEST, pad: int = 3 << 20) -> bytes:
    """A bundle's archive: manifest.yaml first, then content past the head the reader reads."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=tarfile.PAX_FORMAT) as tar:
        for name, data in (("manifest.yaml", manifest), ("VERSION", b"0.27.0\n"), ("images/x", os.urandom(pad))):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return zstd.compress(out.getvalue())


class Registry:
    """ghcr.io as anonymous pulls see it, for one repository; blobs answer
    from another host by a redirect, as ghcr's do."""

    def __init__(self, layer: bytes, created: str | None = "2026-12-03T10:00:00Z", token: bool = True):
        self.layer, self.calls = layer, []
        self.digest = "sha256:" + hashlib.sha256(layer).hexdigest()
        self.manifest = json.dumps({
            "schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json",
            "artifactType": "application/vnd.morzer.release.bundle.v1",
            "config": {"mediaType": "application/vnd.oci.empty.v1+json", "digest": "sha256:" + "4" * 64, "size": 2},
            "layers": [{"mediaType": "application/vnd.morzer.release.bundle.v1.tar+zstd", "digest": self.digest,
                        "size": len(layer)}],
            **({"annotations": {"org.opencontainers.image.created": created}} if created else {})}).encode()
        self.token = token

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(f"{request.url.host}{request.url.path}")
        if request.url.host == "pkg-containers.example":
            assert "authorization" not in request.headers, "the token stays with the registry"
            return httpx.Response(200, content=self.layer)
        if request.url.path == "/token":
            assert request.url.params["scope"] == "repository:morzecrew/dotdash/server:pull"
            return httpx.Response(200, json={"token": "T"}) if self.token else httpx.Response(403)
        if request.headers.get("authorization") != "Bearer T":
            return httpx.Response(401, headers={"www-authenticate": 'Bearer realm="https://ghcr.io/token",'
                                                'service="ghcr.io",scope="repository:morzecrew/dotdash/server:pull"'})
        if request.url.path == "/v2/morzecrew/dotdash/server/manifests/stable":
            return httpx.Response(200, content=self.manifest)
        if request.url.path == f"/v2/morzecrew/dotdash/server/blobs/{self.digest}":
            return httpx.Response(307, headers={"location": "https://pkg-containers.example/blob"})
        return httpx.Response(404)


def read(registry: Registry, seen: dict | None = None) -> ReleaseInfo:
    return fetch("dotdash/server", {} if seen is None else seen, transport=httpx.MockTransport(registry))


def test_the_newest_release_is_read_from_the_channels_manifest_and_its_archives_head():
    reg = Registry(archive())
    seen = {}
    got = read(reg, seen)
    assert got == ReleaseInfo(version="0.27.0", released_at=1796292000, rollback_safe=True, unattended=True,
                              database_none=True)
    assert reg.calls[:3] == ["ghcr.io/v2/morzecrew/dotdash/server/manifests/stable", "ghcr.io/token",
                             "ghcr.io/v2/morzecrew/dotdash/server/manifests/stable"]
    assert reg.calls[-1] == "pkg-containers.example/blob"
    reg.calls.clear()
    assert read(reg, seen) == got and not any("blob" in c for c in reg.calls), "the channel unmoved: no layer read"


@pytest.mark.parametrize("manifest, safe, unattended", [
    (MANIFEST.replace(b"rollback_safe: true", b"rollback_safe: false"), False, False),
    # A database to restore: rolled back fine, but never installed unattended.
    (MANIFEST.replace(b"  database: none\n", b""), True, False),
    (MANIFEST.replace(b"  database: none\n", b"  database_schema_produces: 3\n"), True, True),
])
def test_rollback_safe_and_unattended_are_the_manifests(manifest, safe, unattended):
    got = read(Registry(archive(manifest)))
    assert (got.rollback_safe, got.unattended) == (safe, unattended)


def test_a_release_leaving_a_later_data_generation_than_a_machines_reads_needs_you_there():
    """As morzer's unattended gate judges it: the installed release's
    database_schema_max against the new one's database_schema_produces."""
    two = read(Registry(archive(MANIFEST.replace(b"  database: none\n", b"  database_schema_produces: 2\n"
                                                                         b"  database_schema_max: 2\n"))))
    assert (two.unattended, two.database_schema_produces, two.database_schema_max) == (True, 2, 2)
    one, none = two.model_copy(update={"database_schema_produces": 1, "database_schema_max": 1}), read(Registry(archive()))
    assert releases.needs(two, one) and not releases.needs(two, two) and not releases.needs(one, one)
    assert not releases.needs(two, none), "one that declares database: none reads any"
    bare = two.model_copy(update={"database_schema_produces": 0, "database_schema_max": 0})
    assert releases.needs(two, bare), "one that has data and declares no generation reads none (morzer 0.27)"
    assert releases.needs(two, None) and not releases.needs(one, None), "not read yet: taken to read the first"
    assert not releases.needs(none, one) and releases.needs(none.model_copy(update={"unattended": False}), one), \
        "one that declares none, as the release alone says"


def test_a_registry_that_refuses_or_serves_no_bundle_is_said_never_raised_through():
    with pytest.raises(Failed, match="refused an anonymous pull: HTTP 403"):
        read(Registry(archive(), token=False))
    with pytest.raises(Failed, match="not a zstd archive"):
        read(Registry(b"not zstd at all"))
    with pytest.raises(Failed, match="doesn't open with manifest.yaml"):
        read(Registry(zstd.compress(_tar(("VERSION", b"1\n")))))
    with pytest.raises(Failed, match="names no release"):
        read(Registry(archive(MANIFEST.replace(b"version: 0.27.0", b"version: latest"))))
    assert read(Registry(archive(), created=None)).released_at is None

    def offline(request):
        raise httpx.ConnectError("no route")
    with pytest.raises(Failed, match=r"^ghcr.io did not answer: ConnectError$"):
        fetch("dotdash/server", {}, transport=httpx.MockTransport(offline))


def _tar(*entries: tuple[str, bytes]) -> bytes:
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w") as tar:
        for name, data in entries:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return out.getvalue()


def test_each_kind_is_read_hourly_and_keeps_its_last_good_answer():
    now, answers, asked = [1_800_000_000.0], {}, []

    def fake(repo, seen):
        asked.append(repo)
        if isinstance(answers.get(repo), Exception):
            raise answers[repo]
        return answers.get(repo) or ReleaseInfo(version="0.27.0", rollback_safe=True, unattended=True)

    r = Releases(read=fake, clock=lambda: now[0])
    assert r.channels["server"].state == "unknown" and r.channels["server"].why == "not read yet"
    answers["dotdash/relay"] = Failed("ghcr.io did not answer: ConnectError")
    asyncio.run(r.refresh())
    assert sorted(asked) == sorted(["dotdash-utils/acme-dns", "dotdash/canary", "dotdash/client", "dotdash/relay",
                                    "dotdash/server", *(f"dotdash-utils/{a}" for a in COVER_APPS)])
    s, rl = r.channels["server"], r.channels["relay"]
    assert (s.state, s.newest.version, s.read_at, s.why) == ("ok", "0.27.0", 1_800_000_000, None)
    assert s.channel == "oci://ghcr.io/morzecrew/dotdash/server:stable"
    assert (rl.state, rl.newest, rl.why) == ("unknown", None, "ghcr.io did not answer: ConnectError")
    assert r.known[("server", "0.27.0")].rollback_safe

    asked.clear()
    now[0] += releases.RETRY
    asyncio.run(r.refresh())
    assert asked == ["dotdash/relay"], "a failed kind again sooner, the others hourly"
    now[0] += releases.EVERY
    answers["dotdash/server"] = Failed("ghcr.io refused dotdash/server:stable: HTTP 503")
    answers["dotdash/relay"] = RuntimeError("a bug")
    asyncio.run(r.refresh())
    s, rl = r.channels["server"], r.channels["relay"]
    assert (s.state, s.newest.version, s.why) == ("stale", "0.27.0", "ghcr.io refused dotdash/server:stable: HTTP 503")
    assert (rl.state, rl.why) == ("unknown", "not read: RuntimeError")


def test_the_release_a_machine_runs_is_read_by_its_tag_where_its_lines_newest_leaves_a_generation():
    asked, now = [], [1_800_000_000.0]

    def fake(repo, seen, ref="stable"):
        asked.append((repo, ref))
        if ref == "0.4.0":
            raise Failed("ghcr.io refused it")
        n = (2 if ref == "stable" else 1) if repo == "dotdash-utils/uptime-kuma" else 0
        return ReleaseInfo(version="0.6.0" if ref == "stable" else ref, rollback_safe=True, unattended=True,
                           database_schema_produces=n, database_schema_max=n)

    r = Releases(read=fake, clock=lambda: now[0], tags=lambda repo: [])

    async def kick():
        r.kick({("uptime-kuma", "0.5.0"), ("uptime-kuma", "0.4.0"), ("server", "0.30.0")})
        await r.task

    asyncio.run(kick())
    assert [a for a in asked if a[1] != "stable"] == [("dotdash-utils/uptime-kuma", "0.4.0"),
                                                      ("dotdash-utils/uptime-kuma", "0.5.0")], \
        "not the server's: its newest leaves none"
    assert r.known[("uptime-kuma", "0.5.0")].database_schema_max == 1
    asked.clear()
    asyncio.run(kick())
    assert asked == [], "each read once, a failed one again after RETRY"
    now[0] += releases.RETRY
    asyncio.run(kick())
    assert ("dotdash-utils/uptime-kuma", "0.4.0") in asked and ("dotdash-utils/uptime-kuma", "0.5.0") not in asked


def test_each_minors_newest_patch_is_read_from_the_tags_across_pages():
    def registry(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/token":
            return httpx.Response(200, json={"token": "T"})
        if request.headers.get("authorization") != "Bearer T":
            return httpx.Response(401, headers={"www-authenticate": 'Bearer realm="https://ghcr.io/token",'
                                                'scope="repository:morzecrew/dotdash/server:pull"'})
        if request.url.params.get("last") == "0.29.0":
            return httpx.Response(200, json={"tags": ["0.29.1", "0.30.0", "0.30.1-rc.1", "stable", "sha256-ab.sig"]})
        return httpx.Response(200, json={"tags": ["0.27.0", "0.28.0", "0.28.2", "0.29.0"]},
                              headers={"link": '</v2/morzecrew/dotdash/server/tags/list?n=1000&last=0.29.0>; rel="next"'})

    tags = list_tags("dotdash/server", transport=httpx.MockTransport(registry))
    assert latest_patches(tags) == ["0.30.0", "0.29.1", "0.28.2"], "the last 3 minors, prereleases and channels left out"
    assert latest_patches(tags, minors=None)[-1] == "0.27.0"


def test_the_channels_newest_is_offered_and_rates_a_staged_release():
    r = Releases(read=lambda repo, seen: ReleaseInfo(version="0.18.0", released_at=1, rollback_safe=False,
                                                     unattended=False))
    net = network()
    before = views.network(net, r.channels)
    asyncio.run(r.refresh())
    assert before.channels["server"].state == "unknown"
    after = views.network(net, r.channels)
    # The fixture's machines run 0.17.0 and 0.16.1, and r1 staged 0.18.0: the server's channel offers it too.
    assert after.offered["server"] == ["0.18.0", "0.17.0"] and before.offered["server"] == ["0.17.0"]
    assert after.channels["relay"].newest.version == "0.18.0"

    by = {m.name: m for m in views.machines(net, r.known)}
    assert by["r1"].staged == "0.18.0" and by["r1"].staged_rollback_safe is False and by["r1"].staged_produces == 0
    assert by["r1"].schema_max is None, "0.17.0 not read"
    assert by["a"].staged is None and by["a"].staged_rollback_safe is None
    assert {m.name: m.staged_rollback_safe for m in views.machines(net)}["r1"] is None, "not read: not said"

    # With its tags read: each minor's newest patch, not the older one a machine runs.
    r = Releases(read=lambda repo, seen: ReleaseInfo(version="0.18.0", released_at=1, rollback_safe=True,
                                                     unattended=True),
                 tags=lambda repo: ["0.16.0", "0.16.1", "0.17.0", "0.17.2", "0.18.0", "0.18.1-rc.1", "stable"])
    asyncio.run(r.refresh())
    assert r.channels["server"].releases == ["0.18.0", "0.17.2", "0.16.1"]
    assert views.network(net, r.channels).offered["server"] == ["0.18.0", "0.17.2", "0.16.1"]


def test_the_registry_is_read_through_the_managers_proxy(env):  # noqa: F811
    seen = []

    class Proxy(BaseHTTPRequestHandler):
        def do_CONNECT(self):
            seen.append(self.requestline)
            self.send_response(403)
            self.end_headers()

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Proxy)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        outbound(f"http://127.0.0.1:{server.server_port}")
        with pytest.raises(Failed, match="did not answer"):
            fetch("dotdash/server", {})
    finally:
        server.shutdown()
    assert seen == ["CONNECT ghcr.io:443 HTTP/1.1"]
