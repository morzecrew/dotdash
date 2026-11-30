"""The service: FastAPI with forze's runtime and error envelope, the vault's
three routes, and a guard in front of all of it.

It answers http://localhost:<port> only. It binds 127.0.0.1, with no flag for
any other address. It refuses a request whose Host is anything else (421),
which stops DNS rebinding: a hostile page whose name resolves to 127.0.0.1
still sends its own name. While the service is locked, every /api route except
the vault's answers 503 manager.locked.
"""

import argparse
import fcntl
import os
import sys
from importlib.metadata import version
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from forze import build_runtime
from forze.application.contracts.crypto import KeyRef, KeyringDepKey, StaticKeyDirectory
from forze.application.execution import CryptoDepsModule
from forze_fastapi import runtime_lifespan
from forze_fastapi.exceptions import ERROR_CODE_HEADER, build_core_exception_response, register_exception_handlers
from pydantic import BaseModel, Field, SecretStr
from starlette.types import ASGIApp, Receive, Scope, Send

from ..adapters.sealed import KEY_ID, LockableKms, locked
from ..app.vault import State, Vault

HOST, PORT = "127.0.0.1", 8470
VAULT_ROUTES = {"/api/status", "/api/setup", "/api/unlock"}
VERSION = version("dotdash-manager")


class Status(BaseModel):
    state: State
    version: str


class Setup(BaseModel):
    code: SecretStr = Field(max_length=64)
    # Four or more random words make a good one.
    passphrase: SecretStr = Field(min_length=12, max_length=1024)


class Unlock(BaseModel):
    passphrase: SecretStr = Field(max_length=1024)


class Guard:
    """Refuses any Host but localhost:<port> with 421. While locked, it refuses
    every /api route except the vault's with 503 manager.locked."""

    def __init__(self, app: ASGIApp, port: int, vault: Vault) -> None:
        self.app, self.host, self.vault = app, f"localhost:{port}".encode(), vault

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # ponytail: HTTP alone; guard websockets too once a route takes one.
        if scope["type"] == "http":
            if [v for k, v in scope["headers"] if k == b"host"] != [self.host]:
                code = "manager.host"
                misdirected = JSONResponse({"detail": f"Misdirected: browse to http://{self.host.decode()}", "code": code},
                                           status_code=421, headers={ERROR_CODE_HEADER: code})
                return await misdirected(scope, receive, send)
            if self.vault.network is None and scope["path"].startswith("/api") and scope["path"] not in VAULT_ROUTES:
                return await build_core_exception_response(locked())(scope, receive, send)
        await self.app(scope, receive, send)


def create_app(data: Path, port: int = PORT) -> FastAPI:
    kms = LockableKms()
    runtime = build_runtime(CryptoDepsModule(kms=kms, directory=StaticKeyDirectory(KeyRef(key_id=KEY_ID))))
    vault = Vault(data, kms)

    def keyring():
        return runtime.get_context().deps.provide(KeyringDepKey)

    def status() -> Status:
        return Status(state=vault.state, version=VERSION)

    app = FastAPI(title="dotdash-manager", version=VERSION, lifespan=runtime_lifespan(runtime),
                  docs_url=None, redoc_url=None)
    app.state.vault = vault
    register_exception_handlers(app)
    app.add_middleware(Guard, port=port, vault=vault)

    @app.get("/api/status")
    async def get_status() -> Status:
        return status()

    @app.post("/api/setup")
    async def setup(body: Setup) -> Status:
        await vault.setup(body.code.get_secret_value(), body.passphrase.get_secret_value(), keyring())
        return status()

    @app.post("/api/unlock")
    async def unlock(body: Unlock) -> Status:
        await vault.unlock(body.passphrase.get_secret_value(), keyring())
        return status()

    return app


def main() -> None:
    parser = argparse.ArgumentParser(prog="dotdash-manager")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve", help=f"serve http://localhost:{PORT}, bound to {HOST} alone")
    data_home = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    serve.add_argument("--data", type=Path, default=data_home / "dotdash-manager",
                       help="where manager.key and network.sealed live (default: %(default)s)")
    serve.add_argument("--port", type=int, default=PORT, help="default: %(default)s")
    args = parser.parse_args()

    args.data.mkdir(mode=0o700, parents=True, exist_ok=True)
    # One process per data directory, held for the process's life.
    lock = os.open(args.data / "lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit(f"another dotdash-manager serves {args.data}")

    app = create_app(args.data, args.port)
    if code := app.state.vault.code:
        print(f"Set up at http://localhost:{args.port} with this one-time code: {code}", file=sys.stderr, flush=True)
    uvicorn.run(app, host=HOST, port=args.port)
