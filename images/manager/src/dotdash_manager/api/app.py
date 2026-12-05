"""The service: FastAPI with forze's runtime and error envelope, the vault's
routes, sign-in (api/auth.py), and a guard in front of all of it.

It answers http://localhost:<port>, and with --origin the https:// name a
front of the operator's serves it under, nothing else. It binds 127.0.0.1,
with no flag for any other address. It refuses a request whose Host is
anything else (421), which stops DNS rebinding: a hostile page whose name
resolves to 127.0.0.1 still sends its own name. It refuses any request but GET
and HEAD whose Origin isn't the origin of the Host it came to (403), which
stops cross-site requests beside the cookies' SameSite=Strict, and it sends
no CORS headers at all. With --origin, the client's address is the one the
front names in X-Forwarded-For, taken from 127.0.0.1 alone, which limits act
on (app.throttle); the front must set it, and drop the client's own. A ticket's two
routes alone (app.tickets) take requests with no Origin, from curl, and
refuse any with one. While the service
is locked, every /api route except the vault's answers 503 manager.locked. A
route that reads its body before any session (sign-in's, the vault's) takes
LIMIT bytes, but a restore during setup, SNAPSHOT: larger answers 413. Every
response carries a strict CSP and the other headers in HEADERS, and every /api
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
from fastapi.responses import JSONResponse
from forze import build_runtime
from forze.application.contracts.crypto import KeyringDepKey
from forze.application.execution import CryptoDepsModule
from forze.base.exceptions import CoreException, exc
from forze_fastapi import runtime_lifespan
from forze_fastapi.exceptions import ERROR_CODE_HEADER, build_core_exception_response, register_exception_handlers
from forze_kms.local import LockableKeyManagement
from forze_mock import MockDepsModule
from pydantic import BaseModel, Field, SecretStr, model_validator
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from ..adapters.sealed import WRONG_PASSPHRASE, Directory, locked
from ..app.backups import Backups, Snapshot
from ..app.login import Login
from ..app import tickets
from ..app.observe import Observer
from ..app.releases import Releases
from ..app.vault import State, Vault, load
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
HEADERS = [
    # The web UI's own scripts and styles only, and never in a frame.
    (b"content-security-policy", b"default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"),
    (b"referrer-policy", b"no-referrer"),
    (b"x-content-type-options", b"nosniff"),
]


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


class Guard:
    """Refuses any Host but those of origins with 421, and an unsafe request from
    any Origin but its Host's with 403. While locked, it refuses every /api
    route except the vault's with 503 manager.locked. It caps the body of a
    route that reads one before any session. It adds the security headers to
    every response, its own refusals included. forze_fastapi has none of these
    checks yet but CSRF on cookie-bearing requests: forze#1044."""

    def __init__(self, app: ASGIApp, origins: dict[str, str], vault: Vault) -> None:
        self.app, self.vault = app, vault
        self.origins = {h.encode(): o.encode() for h, o in origins.items()}
        self.home = next(iter(origins.values()))
        self.open = authn.ANONYMOUS | VAULT_ROUTES

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # ponytail: HTTP alone; guard websockets too once a route takes one.
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        api = scope["path"].startswith("/api")
        headers = HEADERS + [(b"cache-control", b"no-store")] * api

        async def secured(message: dict) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = [*message.get("headers", ()), *headers]
            await send(message)

        def header(name: bytes) -> list[bytes]:
            return [v for k, v in scope["headers"] if k == name]

        host = header(b"host")
        if len(host) != 1 or host[0] not in self.origins:
            code = "manager.host"
            misdirected = JSONResponse({"detail": f"Misdirected: browse to {self.home}", "code": code},
                                       status_code=421, headers={ERROR_CODE_HEADER: code})
            return await misdirected(scope, receive, secured)
        origin = self.origins[host[0]]
        # A ticket's routes are curl's, which sends no Origin, and a browser always sends one with a POST.
        ticket = tickets.PATH.fullmatch(scope["path"]) is not None
        if (header(b"origin") if ticket else
                scope["method"] not in ("GET", "HEAD") and header(b"origin") != [origin]):
            refused = exc.authorization("A ticket's routes are for curl, with no Origin" if ticket else
                                        f"Cross-origin request: send it from {origin.decode()}",
                                        code="manager.origin")
            return await build_core_exception_response(refused)(scope, receive, secured)
        if self.vault.network is None and api and scope["path"] not in VAULT_ROUTES:
            return await build_core_exception_response(locked())(scope, receive, secured)
        if scope["path"] in self.open:
            limit = SNAPSHOT if scope["path"] == "/api/restore" and self.vault.state == "setup" else LIMIT
            length = header(b"content-length")
            if length and (not length[0].isdigit() or int(length[0]) > limit):
                code = "manager.too_large"
                large = JSONResponse({"detail": f"Larger than this route takes: {limit} bytes", "code": code},
                                     status_code=413, headers={ERROR_CODE_HEADER: code})
                return await large(scope, receive, secured)
            receive = capped(receive, limit)
        await self.app(scope, receive, secured)


def capped(receive: Receive, limit: int) -> Receive:
    """receive, as a disconnect once the body passes limit: a body with no
    Content-Length that runs on is dropped, not read."""
    seen = 0

    async def read() -> dict:
        nonlocal seen
        message = await receive()
        seen += len(message.get("body", b""))
        return {"type": "http.disconnect"} if seen > limit else message

    return read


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
                             CryptoDepsModule(kms=kms, directory=Directory())))
    vault = Vault(data, kms)
    backups = Backups(vault, data)
    releases = Releases()
    observer = Observer(vault, backups=backups, releases=releases, origin=origin)

    def keyring():
        return runtime.get_context().deps.provide(KeyringDepKey)

    async def save() -> None:
        async with vault.changes:
            await vault.save()

    login = Login(lambda: vault.network, save)
    # Host → origin: localhost always, the SSH tunnel's, and the front's name.
    origins = {f"localhost:{port}": f"http://localhost:{port}"}
    if origin:
        origins[urlsplit(origin).netloc] = origin
    auth = authn.Auth(runtime, vault, login)

    def status() -> Status:
        return Status(state=vault.state, version=VERSION)

    # No /openapi.json: scripts/openapi.py reads the app itself.
    app = FastAPI(title="dotdash-manager", version=VERSION, lifespan=runtime_lifespan(runtime),
                  docs_url=None, redoc_url=None, openapi_url=None, generate_unique_id_function=lambda route: route.name)
    app.state.vault, app.state.auth, app.state.observer, app.state.backups = vault, auth, observer, backups
    app.state.origins, app.state.releases = origins, releases
    app.state.tickets = tickets.Tickets()
    register_exception_handlers(app)
    # Inside the guard: a session for every /api route but the vault's, sign-in's and a ticket's.
    authn.attach(app, auth, runtime.get_context, VAULT_ROUTES)
    app.add_middleware(Guard, origins=origins, vault=vault)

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
    origin = (args.origin or "").lower().rstrip("/") or None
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
