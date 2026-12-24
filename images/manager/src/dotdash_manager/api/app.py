"""The service: FastAPI with forze's runtime and error envelope, the vault's
routes, sign-in (api/auth.py), and forze's edge guard in front of all of it.

It answers http://localhost:<port>, and with --origin the https:// name a
front of the operator's serves it under, nothing else. It binds 127.0.0.1,
with no flag for any other address. The edge guard refuses a request whose
Host is anything else (421), which stops DNS rebinding: a hostile page whose
name resolves to 127.0.0.1 still sends its own name. It refuses any request
but GET, HEAD, OPTIONS and TRACE whose Origin isn't one of those origins
(403), which stops cross-site requests beside the cookies' SameSite=Strict,
and the service sends no CORS headers at all. With --origin, the client's
address is the one the front names in X-Forwarded-For, taken from 127.0.0.1
alone, which limits act on (api.auth); the front must set it, and drop the
client's own. A ticket's two routes alone (app.tickets) take requests with no
Origin, from curl, and refuse any with one (Gate). While the service is
locked, every /api route except the vault's answers 503 manager.locked. A
route that reads its body before any session (sign-in's, the vault's) takes
LIMIT bytes, and a restore SNAPSHOT, answered during setup alone: larger
answers 413. Every response carries the headers in HEADERS, and every /api
response Cache-Control: no-store. Given the built web UI, it serves that at /,
and its index.html for any other path outside /api, so the UI's own routes
load on a reload.

Each route's OpenAPI operation id is its function's name, which the frontend's
generated types go by: keep them unique and stable.
"""

import argparse
import fcntl
import os
import re
import signal
import sys
from importlib.metadata import version
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import uvicorn
from fastapi import BackgroundTasks, Depends, FastAPI, Request, Response
from forze import build_runtime
from forze.application.contracts.crypto import KeyringDepKey
from forze.application.execution import CryptoDepsModule, Exempt, ProductionPosture
from forze.base.exceptions import CoreException, exc
from forze_fastapi import runtime_lifespan
from forze_fastapi.exceptions import (
    build_core_exception_response,
    register_exception_handlers,
)
from forze_fastapi.middlewares import EdgeGuardMiddleware, SecureHeaders
from forze_kms.local import LockableKeyManagement
from forze_mock import MockDepsModule
from pydantic import BaseModel, Field, SecretStr, model_validator
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from ..adapters.sealed import WRONG_PASSPHRASE, Directory, locked
from ..app import tickets
from ..app.backups import Backups, Snapshot
from ..app.cleanip import Ips
from ..app.ipapi import lookup as ipapi_lookup
from ..app.login import Login
from ..app.observe import Observer
from ..app.releases import Releases
from ..app.vault import State, Vault, load, set_up
from . import auth as authn
from . import cdns, machines, network

HOST, PORT = "127.0.0.1", 8470
# The UI as `npm run build` leaves it in a checkout.
WEB = Path(__file__).parents[3] / "web" / "dist"
VAULT_ROUTES = {"/api/status", "/api/setup", "/api/unlock", "/api/restore"}
# Bodies before a session: a sign-in's or an unlock's, and a snapshot's.
LIMIT, SNAPSHOT = 64 << 10, 32 << 20
# An origin to serve under: https://, a name, a port or not.
ORIGIN = re.compile(r"^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$")
# The release, which the image stamps: the package itself is versioned 0.0.0.
VERSION = os.environ.get("DOTDASH_MANAGER_VERSION") or version("dotdash-manager")
HEADERS = SecureHeaders(
    # The web UI's own scripts and styles only, and never in a frame.
    content_security_policy="default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    # A Referer to the service's own pages alone: forze refuses no-referrer, under which a
    # browser may send Origin: null on the service's own requests.
    referrer_policy="same-origin", no_store_prefixes=("/api",))


class Settings(BaseModel):
    """forze's posture asks for a settings model: the flags are checked in main."""


# Built with this, the runtime refuses to start on a test double's keys: with
# forze_mock's in place of CryptoDepsModule's, network.sealed would open for anyone.
POSTURE = ProductionPosture(settings=Settings(), exempt=(
    Exempt(target="crypto:synthetic:crypto.deterministic",
           reason="forze_mock registers a searchable-field cipher, and nothing here has a searchable field"),))


class Status(BaseModel):
    state: State
    version: str


class Setup(BaseModel):
    code: SecretStr = Field(max_length=64)
    # Four or more random words make a good one.
    passphrase: SecretStr = Field(min_length=12, max_length=1024)


class Unlock(BaseModel):
    passphrase: SecretStr = Field(max_length=1024)


class NewPassphrase(BaseModel):
    current: SecretStr = Field(max_length=1024)
    passphrase: SecretStr = Field(min_length=12, max_length=1024)


class Restore(Setup):
    """Setup from a snapshot, with its passphrase as it was then; or from a
    recovery kit decrypted offline (the network's JSON), with a new one."""
    snapshot: Snapshot | None = None
    network: dict[str, Any] | None = None

    @model_validator(mode="after")
    def _one(self) -> "Restore":
        if (self.snapshot is None) == (self.network is None):
            raise ValueError("give a snapshot or a recovery kit's network, one of them")
        return self


class Gate:
    """What forze's edge guard leaves to the service, inside it. A ticket's
    routes refuse any Origin with 403 manager.origin: curl sends none, and a
    browser's page sends one, even with a GET. While locked, every /api route
    except the vault's answers 503 manager.locked. A restore, which takes a
    snapshot's size, answers 409 manager.set_up past setup before its body is
    read."""

    def __init__(self, app: ASGIApp, vault: Vault) -> None:
        self.app, self.vault = app, vault

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path, refused = scope["path"], None
        if tickets.PATH.fullmatch(path) and any(k == b"origin" for k, _ in scope["headers"]):
            refused = exc.authorization("A ticket's routes are for curl, with no Origin", code="manager.origin")
        elif self.vault.network is None and path.startswith("/api") and path not in VAULT_ROUTES:
            refused = locked()
        elif path == "/api/restore" and self.vault.state != "setup":
            refused = set_up()
        if refused:
            return await build_core_exception_response(refused, scope)(scope, receive, send)
        await self.app(scope, receive, send)


class Spa(StaticFiles):
    """The built web UI: its files, and its index.html for a path that is none
    of them, so a reload on /machines finds the UI. Never for /api, whose
    unknown routes stay 404."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        try:
            response = await super().get_response(path, scope)
        except HTTPException as e:
            if e.status_code != 404 or path == "api" or path.startswith("api/"):
                raise
            response = await super().get_response("index.html", scope)
        if response.media_type == "text/html":
            # Never kept: the next release's index names new assets.
            response.headers["cache-control"] = "no-cache"
        return response


def create_app(data: Path, port: int = PORT, web: Path | None = None, origin: str | None = None) -> FastAPI:
    kms = LockableKeyManagement()
    # forze_mock holds the sessions, in memory and nowhere else: they die with the process.
    runtime = build_runtime((MockDepsModule(), authn.deps(),
                             CryptoDepsModule(kms=kms, directory=Directory())), posture=POSTURE)
    vault = Vault(data, kms)
    backups = Backups(vault, data)
    releases, ips, ipapi = Releases(), Ips(), Ips(read=ipapi_lookup, name="ipapi")
    observer = Observer(vault, backups=backups, releases=releases, origin=origin, ips=ips, ipapi=ipapi)

    def keyring():
        return runtime.get_context().deps.provide(KeyringDepKey)

    async def save() -> None:
        async with vault.changes:
            await vault.save()

    login = Login(lambda: vault.network, save)
    # Host → origin: localhost always, the SSH tunnel's, and the front's name,
    # with its port, or with 443 and without, as the edge guard takes it.
    origins = {f"localhost:{port}": f"http://localhost:{port}"}
    if origin:
        host = urlsplit(origin)
        origins |= {host.netloc: origin} if host.port else {host.netloc: origin, f"{host.netloc}:443": origin}
    auth = authn.Auth(runtime, vault, login)

    def status() -> Status:
        return Status(state=vault.state, version=VERSION)

    # No /openapi.json: scripts/openapi.py reads the app itself.
    app = FastAPI(title="dotdash-manager", version=VERSION, lifespan=runtime_lifespan(runtime),
                  docs_url=None, redoc_url=None, openapi_url=None, generate_unique_id_function=lambda route: route.name)
    app.state.vault, app.state.auth, app.state.observer, app.state.backups = vault, auth, observer, backups
    app.state.origins, app.state.releases, app.state.ips, app.state.ipapi = origins, releases, ips, ipapi
    app.state.tickets = tickets.Tickets()
    register_exception_handlers(app)
    # Inside the guards: a session for every /api route but the vault's, sign-in's and a ticket's.
    authn.attach(app, auth, runtime.get_context, VAULT_ROUTES)
    app.add_middleware(Gate, vault=vault)
    # Outermost, added last.
    app.add_middleware(EdgeGuardMiddleware, origins=set(origins.values()), headers=HEADERS,
                       no_origin_paths={"/api/t/{ticket}", "/api/t/{ticket}/script"},
                       body_limits={**dict.fromkeys(authn.ANONYMOUS | VAULT_ROUTES, LIMIT), "/api/restore": SNAPSHOT})

    @app.get("/api/status")
    async def get_status() -> Status:
        return status()

    @app.post("/api/setup")
    async def setup(body: Setup, response: Response) -> Status:
        await vault.setup(body.code.get_secret_value(), body.passphrase.get_secret_value(), keyring())
        # Signed in, to enrol the first factor.
        await auth.sign_in(response, "pwd")
        observer.start(runtime.get_context())
        return status()

    @app.post("/api/restore")
    async def restore(body: Restore, response: Response) -> Status:
        """The setup screen's Restore: a snapshot, or a recovery kit."""
        code, passphrase = body.code.get_secret_value(), body.passphrase.get_secret_value()
        if body.snapshot is not None:
            await vault.restore(code, passphrase, keyring(), body.snapshot.key, body.snapshot.network)
        else:
            await vault.setup(code, passphrase, keyring(), load(body.network))
        await auth.sign_in(response, "pwd")
        observer.start(runtime.get_context())
        return status()

    @app.post("/api/unlock")
    async def unlock(body: Unlock, request: Request) -> Status:
        async def opens() -> bool:
            try:
                await vault.unlock(body.passphrase.get_secret_value(), keyring())
            except CoreException as e:
                if e.code != WRONG_PASSPHRASE:
                    raise
                return False
            return True

        # Behind sign-in's limit: a wrong passphrase counts as a wrong sign-in.
        await auth.attempt(authn.client(request), opens,
                           exc.authentication("The passphrase does not open manager.key", code=WRONG_PASSPHRASE))
        observer.start(runtime.get_context())
        return status()

    @app.post("/api/lock", status_code=202)
    async def lock(background: BackgroundTasks) -> None:
        # Locking means exiting, once this answer is out: the supervisor starts the service again, locked.
        background.add_task(os.kill, os.getpid(), signal.SIGTERM)

    @app.post("/api/passphrase", status_code=202, dependencies=[Depends(authn.require_recent_auth)])
    async def change_passphrase(body: NewPassphrase, request: Request, background: BackgroundTasks) -> None:
        """A new passphrase, then the service exits as Lock does: it comes back
        locked, with every session gone, to unlock with the new one."""
        try:
            # Behind sign-in's lockout: a wrong one counts as a wrong sign-in.
            await auth.attempt(authn.client(request), lambda: vault.check(body.current.get_secret_value()))
        except CoreException as e:
            if e.code != "manager.sign_in":
                raise
            raise exc.validation("That is not the current passphrase", code="manager.passphrase") from None
        await vault.change_passphrase(body.passphrase.get_secret_value())
        background.add_task(os.kill, os.getpid(), signal.SIGTERM)

    app.include_router(network.router)
    app.include_router(machines.router)
    app.include_router(cdns.router)
    if web:
        app.mount("/", Spa(directory=web, html=True))
    return app


# A proxy every request the manager makes leaves through: http, socks5 or
# socks5h, with a login or not, host:port.
PROXY = re.compile(r"^(http|socks5h?)://([^\s/@]+@)?[A-Za-z0-9.:\[\]-]+:[0-9]{1,5}/?$")


def outbound(proxy: str | None) -> None:
    """Every request the manager makes then leaves through proxy, never
    directly: morzer's to the bucket (its store client honours HTTPS_PROXY),
    and its own to Telegram and acme-dns (httpx honours it too). Its own
    loopback stays direct. None or "none": direct, as before."""
    if not proxy or proxy == "none":
        return
    if not PROXY.fullmatch(proxy):
        # Not the value itself, which may hold a login.
        sys.exit("--proxy takes http://, socks5:// or socks5h:// with host:port, and a login before @ or none")
    for name in ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "https_proxy", "http_proxy", "all_proxy"):
        os.environ[name] = proxy
    os.environ["NO_PROXY"] = os.environ["no_proxy"] = "localhost,127.0.0.1,::1"


def main() -> None:
    parser = argparse.ArgumentParser(prog="dotdash-manager")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve", help=f"serve http://localhost:{PORT}, bound to {HOST} alone")
    data_home = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    serve.add_argument("--data", type=Path, default=data_home / "dotdash-manager",
                       help="where manager.key and network.sealed live (default: %(default)s)")
    serve.add_argument("--port", type=int, default=PORT, help="default: %(default)s")
    serve.add_argument("--web", type=Path, default=WEB,
                       help="the built web UI; without one, the API alone (default: %(default)s)")
    serve.add_argument("--origin", default=os.environ.get("DOTDASH_MANAGER_ORIGIN"),
                       help="also answer at this https:// origin, a front of yours serving it under a name, which sets "
                            "X-Forwarded-For and drops the client's (default: $DOTDASH_MANAGER_ORIGIN)")
    serve.add_argument("--proxy", default=os.environ.get("DOTDASH_MANAGER_PROXY"),
                       help="send every request to the bucket, Telegram and acme-dns through this proxy, "
                            "http://, socks5:// or socks5h://[user:pass@]host:port (default: $DOTDASH_MANAGER_PROXY)")
    args = parser.parse_args()
    outbound(args.proxy)
    origin = (args.origin or "").lower().rstrip("/").removesuffix(":443") or None
    if origin and not ORIGIN.fullmatch(origin):
        sys.exit("--origin takes https:// and a name, with a port or not: https://manager.example.net")

    args.data.mkdir(mode=0o700, parents=True, exist_ok=True)
    # One process per data directory, held for the process's life.
    lock = os.open(args.data / "lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit(f"another dotdash-manager serves {args.data}")

    web = args.web if (args.web / "index.html").is_file() else None
    if web is None:
        print(f"No web UI at {args.web}: serving the API alone", file=sys.stderr, flush=True)
    app = create_app(args.data, args.port, web, origin)
    if code := app.state.vault.code:
        print(f"Set up at http://localhost:{args.port} with this one-time code: {code}", file=sys.stderr, flush=True)
    # Behind a front, the client is the address it names, from 127.0.0.1 alone.
    # The concurrency cap answers 503 past it rather than run out of memory.
    uvicorn.run(app, host=HOST, port=args.port, proxy_headers=origin is not None, forwarded_allow_ips="127.0.0.1",
                limit_concurrency=256, server_header=False)
