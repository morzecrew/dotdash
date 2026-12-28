"""The channel's newest release, per kind: what
oci://ghcr.io/morzecrew/dotdash/<kind>:stable points at, which every machine a
ticket installs or takes over follows (core.join), read anonymously over
HTTPS as morzer reads it.

A release is pushed as a single OCI manifest under its version's tag, and the
channel's tag is moved to it (bundle-ci's publish: oras push, then oras tag):
its one layer is the bundle's archive, a tar compressed with zstd whose first
entry is manifest.yaml. The manifest carries no version annotation, so the
version, rollback_safe and what an unattended update needs come from that
manifest.yaml, read from the head of the layer alone; the date is the
manifest's org.opencontainers.image.created, when the release was pushed.

Each kind is read every EVERY seconds (RETRY after a failure), from the observe
loop, outside its lock, and the layer only when the channel's manifest
changed; the release a machine runs is read once by its tag, where its
line's newest leaves a data generation (needs). Offline, refused or
malformed is said (why), never raised: the last good answer is kept
(stale), and a kind never read is unknown. Through the
manager's proxy where it has one: httpx reads the environment's HTTPS_PROXY,
which api.app.outbound sets. What it reads is shown, never installed: TLS to
the registry is its only check.
"""

import asyncio
import hashlib
import io
import logging
import re
import tarfile
import time
from collections.abc import Callable, Iterable
from datetime import datetime
from typing import Literal

import httpx
import yaml
from pydantic import BaseModel

from ..core.roster import IMAGES

log = logging.getLogger(__name__)

REGISTRY = "https://ghcr.io"
CHANNEL = "stable"
# The minors whose newest patch a kind offers by name, newest first.
MINORS = 3
# Pages of a repository's tags read, 1000 each: dev builds push one a merge.
PAGES = 5
EVERY = 3600
RETRY = 600
TIMEOUT = 10
# A manifest, and the head of a layer read for manifest.yaml (compressed, then not).
MANIFEST = 4 << 20
HEAD = 4 << 20
YAML = 1 << 20
VERSION = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
ACCEPT = "application/vnd.oci.image.manifest.v1+json"


class Failed(Exception):
    """Why a channel wasn't read: words alone, never a URL's login."""


class ReleaseInfo(BaseModel):
    version: str
    # When it was pushed: its manifest's org.opencontainers.image.created.
    released_at: int | None = None
    # Its manifest's compatibility.rollback_safe: going back to the release
    # before restores nothing.
    rollback_safe: bool
    # Whether a machine's update timer installs it by itself, as far as the
    # release says (morzer's AssessUnattended): rollback_safe and no database
    # to restore. A machine's own morzer may still hold it, by its
    # upgrade_from or its own settings, and by the data generation its
    # release reads (needs).
    unattended: bool
    # Its compatibility.database_schema_produces and database_schema_max: the
    # data generation it leaves its app's data at, and the newest it reads;
    # 0 where it declares none.
    database_schema_produces: int = 0
    database_schema_max: int = 0
    # Its compatibility.database: none, no data at all: morzer lets any
    # release follow one unattended, whatever generation it leaves.
    database_none: bool = False


class Channel(BaseModel):
    # What the kind's machines follow.
    channel: str
    # ok: read at read_at; stale: the last read failed (why), and newest is
    # the one read before; unknown: never read, why said.
    state: Literal["ok", "stale", "unknown"] = "unknown"
    newest: ReleaseInfo | None = None
    # Each of the last minors' newest release, newest first, from the
    # repository's tags: what a release may name beside newest. Kept as read
    # last where its tags weren't read.
    releases: list[str] = []
    read_at: int | None = None
    why: str | None = "not read yet"


def channel(kind: str) -> str:
    return f"oci://ghcr.io/morzecrew/{IMAGES[kind]}:{CHANNEL}"


def _epoch(at) -> int | None:
    try:
        return int(datetime.fromisoformat(at).timestamp()) if isinstance(at, str) else None
    except ValueError:
        return None


def _token(client: httpx.Client, challenge: str) -> str:
    """A pull token for a registry's WWW-Authenticate challenge, asked for anonymously."""
    params = dict(re.findall(r'(\w+)="([^"]*)"', challenge))
    realm = params.pop("realm", None)
    if not challenge.lower().startswith("bearer ") or not realm:
        raise Failed("the registry asks for a login")
    r = client.get(realm, params=params)
    if r.status_code != 200:
        raise Failed(f"the registry refused an anonymous pull: HTTP {r.status_code}")
    try:
        body = r.json()
        return body.get("token") or body["access_token"]
    except (ValueError, KeyError, AttributeError):
        raise Failed("the registry's token answer is not one") from None


def manifest_yaml(head: Iterable[bytes]) -> bytes:
    """manifest.yaml, the archive's first entry, from the layer's head: read
    until the entry is whole, at most HEAD bytes of it."""
    # Python 3.14's: the image's is later, the package's floor earlier.
    from compression.zstd import ZstdDecompressor, ZstdError

    z, out, read = ZstdDecompressor(), b"", 0
    for chunk in head:
        read += len(chunk)
        try:
            out += z.decompress(chunk, max_length=YAML + 1 - len(out))
        except (ZstdError, EOFError):
            raise Failed("its layer is not a zstd archive") from None
        try:
            with tarfile.open(fileobj=io.BytesIO(out), mode="r:") as tar:
                first = tar.next()
                if first is None or first.name != "manifest.yaml" or not first.isfile():
                    raise Failed("its archive doesn't open with manifest.yaml: not a morzer bundle")
                return tar.extractfile(first).read()
        except tarfile.TarError:
            pass
        if len(out) > YAML or read > HEAD:
            break
    raise Failed("no whole manifest.yaml at the head of its layer")


def release(text: bytes, created: str | None) -> ReleaseInfo:
    try:
        m = yaml.safe_load(text)
    except yaml.YAMLError:
        raise Failed("its manifest.yaml is not YAML") from None
    if not isinstance(m, dict):
        raise Failed("its manifest.yaml is not a manifest")
    meta, compat, backup = (m.get(k) if isinstance(m.get(k), dict) else {} for k in ("metadata", "compatibility", "backup"))
    version = meta.get("version")
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise Failed("its manifest.yaml names no release")
    safe = compat.get("rollback_safe") is True
    produces, most = (n if type(n) is int and n > 0 else 0
                      for n in (compat.get("database_schema_produces"), compat.get("database_schema_max")))
    restores = not (compat.get("database") == "none" or backup.get("data") == "none" or produces)
    return ReleaseInfo(version=version, released_at=_epoch(created), rollback_safe=safe, unattended=safe and not restores,
                       database_schema_produces=produces, database_schema_max=most,
                       database_none=compat.get("database") == "none")


def needs(info: ReleaseInfo, installed: ReleaseInfo | None) -> bool:
    """Whether info needs you on a machine that runs installed, as morzer's
    unattended gate judges it (AssessUnattended, AssessRollback): it isn't
    unattended, or it leaves its app's data at a newer generation than
    installed reads (its database_schema_max; 0, none declared, reads none,
    as morzer takes it from 0.27, unless installed declares database: none).
    installed None, not read yet, is taken to read the first generation."""
    reads = installed.database_schema_max if installed else 1
    return not info.unattended or (reads < info.database_schema_produces
                                   and not (installed and installed.database_none))


def fetch(repo: str, seen: dict[str, ReleaseInfo], ref: str = CHANNEL, registry: str = REGISTRY,
          transport: httpx.BaseTransport | None = None) -> ReleaseInfo:
    """The release repo's ref names (dotdash/server, stable, under morzecrew); seen,
    the releases read before by manifest digest, skips the layer of one read
    already, and gets this one. Raises Failed."""
    host = registry.removeprefix("https://")
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, transport=transport) as client:
            url, headers = f"{registry}/v2/morzecrew/{repo}", {"Accept": ACCEPT}
            r = client.get(f"{url}/manifests/{ref}", headers=headers)
            if r.status_code == 401:
                headers["Authorization"] = f"Bearer {_token(client, r.headers.get('www-authenticate', ''))}"
                r = client.get(f"{url}/manifests/{ref}", headers=headers)
            if r.status_code != 200:
                raise Failed(f"{host} refused {repo}:{ref}: HTTP {r.status_code}")
            if len(r.content) > MANIFEST:
                raise Failed(f"{repo}:{ref}'s manifest is larger than a bundle's")
            digest = "sha256:" + hashlib.sha256(r.content).hexdigest()
            if digest in seen:
                return seen[digest]
            try:
                m = r.json()
                layers = m["layers"]
                layer = layers[0] if len(layers) == 1 else next(x for x in layers if x["mediaType"].endswith("tar+zstd"))
                blob, created = layer["digest"], (m.get("annotations") or {}).get("org.opencontainers.image.created")
            except (ValueError, KeyError, TypeError, StopIteration, AttributeError):
                raise Failed(f"{repo}:{ref} is not a morzer bundle's manifest") from None
            if not re.fullmatch(r"sha256:[0-9a-f]{64}", str(blob)):
                raise Failed(f"{repo}:{ref}'s layer has no digest")
            with client.stream("GET", f"{url}/blobs/{blob}", headers=headers) as b:
                if b.status_code != 200:
                    raise Failed(f"{host} refused {repo}:{ref}'s layer: HTTP {b.status_code}")
                got = release(manifest_yaml(b.iter_bytes()), created)
    except httpx.HTTPError as e:
        raise Failed(f"{host} did not answer: {type(e).__name__}") from None
    seen[digest] = got
    return got


def patch(text: str | None) -> tuple[int, int, int] | None:
    """A release's version, to compare; None for a prerelease, a channel or none."""
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", text or "")
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def latest_patches(tags: Iterable[str], minors: int | None = MINORS) -> list[str]:
    """Of a repository's tags, each minor's newest release, the last minors
    of them (every one: None), newest first: prereleases, dev builds and
    channels left out."""
    best: dict[tuple[int, int], tuple[int, int, int]] = {}
    for t in tags:
        if v := patch(str(t)):
            best[v[:2]] = max(best.get(v[:2], v), v)
    return [".".join(map(str, best[k])) for k in sorted(best, reverse=True)[:minors]]


def list_tags(repo: str, registry: str = REGISTRY, transport: httpx.BaseTransport | None = None) -> list[str]:
    """The release repo's tags (dotdash/server, under morzecrew), as the
    registry lists them, PAGES at most. Raises Failed."""
    host = registry.removeprefix("https://")
    got: list[str] = []
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, transport=transport) as client:
            url, headers = httpx.URL(f"{registry}/v2/morzecrew/{repo}/tags/list", params={"n": 1000}), {}
            for _ in range(PAGES):
                r = client.get(url, headers=headers)
                if r.status_code == 401 and not headers:
                    headers["Authorization"] = f"Bearer {_token(client, r.headers.get('www-authenticate', ''))}"
                    r = client.get(url, headers=headers)
                if r.status_code != 200:
                    raise Failed(f"{host} refused {repo}'s tags: HTTP {r.status_code}")
                try:
                    got += [str(t) for t in r.json().get("tags") or []]
                except (ValueError, AttributeError, TypeError):
                    raise Failed(f"{repo}'s tags are no list") from None
                if not (more := r.links.get("next", {}).get("url")):
                    break
                url = url.join(more)
    except httpx.HTTPError as e:
        raise Failed(f"{host} did not answer: {type(e).__name__}") from None
    return got


class Releases:
    def __init__(self, read: Callable[..., ReleaseInfo] | None = None,
                 clock: Callable[[], float] = time.time, tags: Callable[[str], list[str]] | None = None):
        self.read, self.clock, self.tags = read or fetch, clock, tags or list_tags
        self.channels = {k: Channel(channel=channel(k)) for k in IMAGES}
        # Every release read, by kind and version, for a machine's staged one
        # and the one it runs: a version's tag is pushed once.
        self.known: dict[tuple[str, str], ReleaseInfo] = {}
        self.seen: dict[str, ReleaseInfo] = {}
        self.tried: dict[str, float] = {}
        self.running: set[tuple[str, str]] = set()
        self.task: asyncio.Task | None = None

    def kick(self, running: Iterable[tuple[str, str]] = ()) -> None:
        """A refresh in the background, unless one runs: the observe loop's
        round never waits on the registry. running, the releases machines run
        by line and version, for refresh to read those it needs."""
        self.running = set(running)
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self.refresh(), name="releases")

    async def refresh(self) -> None:
        """Each kind due, read; never raises."""
        now = self.clock()
        due = [k for k, c in self.channels.items()
               if now >= self.tried.get(k, float("-inf")) + (EVERY if c.state == "ok" else RETRY)]
        for kind in due:
            self.tried[kind] = now
            c = self.channels[kind]
            try:
                r = await asyncio.to_thread(self.read, IMAGES[kind], self.seen)
            except Exception as e:
                if not isinstance(e, Failed):
                    log.exception("releases: %s not read", kind)
                why = str(e) if isinstance(e, Failed) else f"not read: {type(e).__name__}"
                self.channels[kind] = c.model_copy(update={"state": "stale" if c.newest else "unknown", "why": why})
                continue
            self.known[(kind, r.version)] = r
            try:
                patches = latest_patches(await asyncio.to_thread(self.tags, IMAGES[kind]))
            except Exception as e:
                if not isinstance(e, Failed):
                    log.exception("releases: %s's tags not read", kind)
                patches = c.releases
            self.channels[kind] = c.model_copy(update={"state": "ok", "newest": r, "releases": patches,
                                                       "read_at": int(now), "why": None})
        # The release a machine runs, by its tag, where its line's newest leaves a data generation: the one it
        # reads, which says whether that newest needs you there (needs). Once read, kept; RETRY after a failure.
        for kind, v in sorted(self.running - self.known.keys()):
            c, key = self.channels.get(kind), f"{kind}:{v}"
            if not (c and c.newest and c.newest.database_schema_produces and VERSION.fullmatch(v)) \
                    or now < self.tried.get(key, float("-inf")) + RETRY:
                continue
            self.tried[key] = now
            try:
                self.known[(kind, v)] = await asyncio.to_thread(self.read, IMAGES[kind], self.seen, v)
            except Exception as e:
                if not isinstance(e, Failed):
                    log.exception("releases: %s %s not read", kind, v)
