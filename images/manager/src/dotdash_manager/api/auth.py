"""Sign-in: a passkey, or a TOTP code with the passphrase, then a session in two
HttpOnly cookies.

forze runs the sessions: forze_identity's token lifecycle (access tokens of 10
minutes, refresh tokens of 8 hours, rotated, a reused one revoking its family)
on forze_mock's in-memory documents, its cookie carrier and cookie ingress, and
its generated refresh and logout routes. The signing secret and the refresh
pepper are random per process, so every session dies with it.

Every /api route needs a session, except the ANONYMOUS ones, the vault's and a
ticket's two (app.tickets), so a route a later phase adds is covered without
doing anything. Routes that
publish, show a device's links or change login factors also take
require_recent_auth: a sign-in younger than 10 minutes, else 403 manager.step_up,
and the UI asks for the passkey (or TOTP and passphrase) again. Each sign-in
issues its tokens with forze's AuthnContext (how, amr, and when, auth_time),
which a refresh carries unchanged, and forze's RecentAuthRequired checks it.
Signing in again is the step-up: it replaces the cookies.

Recovery codes, made after a step-up, sign in with the passphrase too, each
once. Losing every factor: POST /api/auth/recovery/start prints a one-time code to the
service log (reading it proves shell access). Starting again while it lives
prints the same code again, at most once a minute, so nobody can replace it
with one of theirs. The code and the passphrase reset every login factor and
every session, and sign in, so enrolment follows.

Every check of a secret (sign-in, unlock, the passphrase on a change, the
recovery) goes through attempt(): forze's limit per source, and the cheap half
of the check first. A TOTP or recovery code is checked before the passphrase,
so a guess costs no Argon2id unless it carries a valid code; the code is spent
only once both pass.

A source is the client's address, or its /64 for IPv6, which one subscriber
holds whole; behind the front (api.app), the address it names in
X-Forwarded-For. One source's failures lock that source alone, never the
operator's: a stranger's guesses can't keep anyone else out. Spreading guesses
over many addresses buys nothing either: every factor is out of reach of
guessing (a passkey; a TOTP code with the passphrase; a recovery code of 80
bits with the passphrase; a ticket of 128 bits), and the one check of the
passphrase alone, unlock, runs one Argon2id at a time (app.vault). forze
counts a check before it runs, so checks sent at once get no more tries, and
keeps a bounded number of sources, the least recent dropped first.
"""

import hmac
import ipaddress
import math
import os
import secrets
import sys
import time
from collections.abc import Awaitable, Callable
from collections.abc import Set as AbstractSet
from datetime import timedelta
from typing import Any
from uuid import UUID

import attrs
from fastapi import APIRouter, Depends, FastAPI, Request, Response
from forze.application.contracts.authn import (
    AuthnContext,
    AuthnIdentity,
    AuthnSpec,
    IssuedTokens,
    SourceLimitDepKey,
    SourceLimitPort,
)
from forze.application.execution import ExecutionRuntime
from forze.application.hooks.authn import RecentAuthRequired
from forze.base.exceptions import CoreException, exc
from forze.base.primitives import utcnow
from forze_fastapi.middlewares import SecurityContextMiddleware
from forze_fastapi.routes import attach_authn_routes
from forze_fastapi.security import AuthnCookieCarrier, AuthnRequirement, CookieTokenAuthn
from forze_identity.authn import AuthnDepsModule, AuthnKernelConfig, SourceLimitConfig
from forze_identity.authn.services import AccessTokenConfig, RefreshTokenConfig
from forze_kits.aggregates.authn import AuthnKernelOp, AuthnTokenResponseDTO, build_authn_registry
from pydantic import BaseModel, Field, SecretStr
from starlette.types import Receive, Scope, Send

from ..app import tickets
from ..app.login import Login, PasskeyInfo
from ..app.vault import Vault

SPEC = AuthnSpec(name="manager", enabled_methods=frozenset({"token"}))
# One operator for now.
OPERATOR = AuthnIdentity(principal_id=UUID(int=1))
# Failed checks one source may make in a window, which ends at a multiple of its length.
LIMIT = SourceLimitConfig(threshold=5, window=timedelta(minutes=15))
type Address = ipaddress.IPv4Address | ipaddress.IPv6Address
# The address of a client with none, as the test client's: one source for all of them.
NO_ADDRESS = ipaddress.ip_address("0.0.0.0")
# How long a sign-in counts as recent.
RECENT = RecentAuthRequired(max_age=timedelta(minutes=10))
RECOVERY_TTL, RECOVERY_EVERY = 600, 60
# Secure works on http://localhost: Chrome (89) and Firefox (75) take it as a
# secure origin for cookies. Cookies for localhost are shared by every port, so
# the names are distinctive. No __Host- prefix: Chrome refuses one there.
COOKIES = AuthnCookieCarrier(access_cookie="ddm_access", refresh_cookie="ddm_refresh", access_path="/api",
                             refresh_path="/api/auth", samesite="strict")
ANONYMOUS = frozenset({f"/api/auth/{p}" for p in (
    "passkey/options", "passkey", "totp", "recovery-code", "recovery/start", "recovery/finish", "refresh", "logout")})


class OperatorOnly:
    """forze's eligibility gate: the operator is the only principal."""

    async def require_authentication_allowed(self, principal_id: UUID, *, for_update: bool = False) -> None:
        if principal_id != OPERATOR.principal_id:
            raise exc.authentication("Principal not found")


def deps() -> AuthnDepsModule:
    return AuthnDepsModule(
        kernel=AuthnKernelConfig(
            access_token_secret=os.urandom(32), refresh_token_pepper=os.urandom(32),
            access_token=AccessTokenConfig(issuer="dotdash-manager", audience="dotdash-manager",
                                           expires_in=timedelta(minutes=10)),
            refresh_token=RefreshTokenConfig(expires_in=timedelta(hours=8))),
        authn={SPEC.name: SPEC.enabled_methods}, token_lifecycle={SPEC.name},
        eligibility=lambda ctx, spec: OperatorOnly(), source_limit=LIMIT)


def origin_of(request: Request) -> str:
    """The origin request came to, of those the service answers (the edge
    guard let nothing else through): passkeys are bound to its name."""
    return request.app.state.origins[request.headers["host"].lower()]


def client(request: Request) -> Address:
    """The address request counts against: behind the front, the one it names."""
    try:
        return ipaddress.ip_address(request.client.host)
    except (AttributeError, ValueError):
        return NO_ADDRESS


@attrs.define(slots=True, frozen=True)
class ApiSecurity(SecurityContextMiddleware):
    """forze's security middleware on /api alone, but a ticket's two routes:
    the SPA's own files need no session, and a ticket is its routes' own
    credential (app.tickets)."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and (not scope["path"].startswith("/api") or tickets.PATH.fullmatch(scope["path"])):
            return await self.app(scope, receive, send)
        await SecurityContextMiddleware.__call__(self, scope, receive, send)


def _body(issued: IssuedTokens) -> AuthnTokenResponseDTO:
    access, refresh = issued.access, issued.refresh
    return AuthnTokenResponseDTO(access_token=access.token.token, access_token_type=access.token.scheme,
                                 access_expires_in=int(access.lifetime.expires_in.total_seconds()),
                                 refresh_token=refresh.token.token,
                                 refresh_expires_in=int(refresh.lifetime.expires_in.total_seconds()))


class Auth:
    def __init__(self, runtime: ExecutionRuntime, vault: Vault, login: Login) -> None:
        self.runtime, self.vault, self.login = runtime, vault, login
        self.recovery: tuple[str, float] | None = None  # the code from the log, and its expiry
        self.recovery_printed = -math.inf
        self.clock = time.monotonic

    async def sign_in(self, response: Response, *amr: str) -> AuthnTokenResponseDTO:
        """A session for the operator, whose sign-in used the methods amr (RFC 8176), now."""
        identity = attrs.evolve(OPERATOR, context=AuthnContext(amr=frozenset(amr), auth_time=utcnow()))
        issued = await self.runtime.get_context().authn.token_lifecycle(SPEC).issue_tokens(identity)
        return COOKIES.apply(response, _body(issued))

    async def attempt[T](self, address: Address, check: Callable[[], Awaitable[T]],
                         refused: CoreException | None = None) -> T:
        """Runs one check of a secret from address, within its source's limit
        (429 source_limited past it), and returns what it found. Every refusal
        is the same: refused, or a refused sign-in. One that passes clears its
        source's failures."""
        ctx = self.runtime.get_context()
        limit: SourceLimitPort = ctx.deps.provide(SourceLimitDepKey)(ctx)
        async with limit.attempt(address) as attempt:
            ok = await check()
            if not ok:
                attempt.fail()
        if not ok:
            raise refused or exc.authentication("Sign-in refused", code="manager.sign_in")
        await limit.forget(address)
        return ok

    async def require_recent(self) -> None:
        # Only setup or a recovery makes a session with no factor, and there is
        # nothing to check again with: it enrols one first.
        if not self.login.has_factor:
            return
        try:
            await RECENT(self.runtime.get_context())(None)
        except CoreException as e:
            if e.code != "insufficient_user_authentication":
                raise
            # 403, not forze's 401, which the UI answers with a refresh.
            raise exc.authorization("Sign in again: this asks for a check in the last 10 minutes",
                                    code="manager.step_up") from None

    def start_recovery(self) -> None:
        """A code in the log: a new one, or the live one again, at most once a
        minute. Nobody but the log's reader learns it, so nobody can replace
        it either."""
        now = self.clock()
        if self.recovery is None or self.recovery[1] <= now:
            self.recovery, self.recovery_printed = (secrets.token_urlsafe(16), now + RECOVERY_TTL), -math.inf
        if now - self.recovery_printed < RECOVERY_EVERY:
            return
        self.recovery_printed = now
        code, until = self.recovery
        print(f"Recovery code, for {math.ceil((until - now) / 60)} more minutes and once: {code}", file=sys.stderr,
              flush=True)

    async def recover(self, address: Address, code: str, passphrase: str) -> None:
        async def check() -> bool:
            have = self.recovery
            return (have is not None and have[1] > self.clock() and hmac.compare_digest(have[0].encode(), code.encode())
                    and await self.vault.check(passphrase))

        await self.attempt(address, check)
        self.recovery = None
        await self.login.reset()
        await self.runtime.get_context().authn.token_lifecycle(SPEC).revoke_tokens(OPERATOR)


async def require_recent_auth(request: Request) -> None:
    """forze's RecentAuthRequired, as a dependency: attach it to a route that
    publishes, shows a device's links or changes login factors."""
    await request.app.state.auth.require_recent()


class Ceremony(BaseModel):
    ceremony: str
    options: dict[str, Any]


class Assertion(BaseModel):
    ceremony: str = Field(max_length=256)
    credential: dict[str, Any]


class NewPasskey(Assertion):
    label: str = Field("Passkey", min_length=1, max_length=64)


class TotpSignIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")
    passphrase: SecretStr = Field(max_length=1024)


class CodeSignIn(BaseModel):
    code: SecretStr = Field(max_length=64)
    passphrase: SecretStr = Field(max_length=1024)


class TotpEnrolment(BaseModel):
    enrolment: str
    secret: str
    uri: str


class TotpConfirm(BaseModel):
    enrolment: str = Field(max_length=256)
    code: str = Field(pattern=r"^\d{6}$")


class Factors(BaseModel):
    passkeys: list[PasskeyInfo]
    totp: bool
    recovery_codes: int


class RecoveryCodes(BaseModel):
    codes: list[str]


def attach(app: FastAPI, auth: Auth, ctx_dep: Callable, anonymous: AbstractSet[str]) -> None:
    """The sign-in routes, and a session asked of every other /api route but the anonymous ones."""
    app.add_middleware(ApiSecurity, ctx_dep=ctx_dep, when_multiple_credentials="reject",
                       authn=AuthnRequirement(ingress=(CookieTokenAuthn(authn_spec=SPEC,
                                                                        cookie_name=COOKIES.access_cookie),)),
                       anonymous_paths=anonymous | ANONYMOUS)
    login, signed_in = auth.login, {"response_model_exclude_none": True}
    recent = [Depends(require_recent_auth)]
    r = APIRouter(prefix="/api/auth")
    attach_authn_routes(r, registry=build_authn_registry(SPEC).freeze(), ctx_dep=ctx_dep, cookies=COOKIES,
                        include={AuthnKernelOp.REFRESH_TOKENS, AuthnKernelOp.LOGOUT})

    @r.post("/passkey/options")
    async def passkey_options(request: Request) -> Ceremony:
        return login.begin_login(origin_of(request))

    @r.post("/passkey", **signed_in)
    async def passkey(body: Assertion, request: Request, response: Response) -> AuthnTokenResponseDTO:
        key = await auth.attempt(client(request),
                                 lambda: login.verify_webauthn(body.ceremony, body.credential, origin_of(request)))
        return await auth.sign_in(response, "swk" if key.backed_up else "hwk")

    async def code_then_passphrase(valid: bool, passphrase: SecretStr, spend: Callable[[], Awaitable[bool]]) -> bool:
        # The code first, which costs nothing, then the passphrase, an Argon2id;
        # the code is spent only with the right one, and checked again as it is.
        return valid and await auth.vault.check(passphrase.get_secret_value()) and await spend()

    @r.post("/totp", **signed_in)
    async def totp(body: TotpSignIn, request: Request, response: Response) -> AuthnTokenResponseDTO:
        await auth.attempt(client(request), lambda: code_then_passphrase(
            login.peek_totp(body.code), body.passphrase, lambda: login.verify_totp(body.code)))
        return await auth.sign_in(response, "otp", "pwd")

    @r.post("/recovery-code", **signed_in)
    async def recovery_code(body: CodeSignIn, request: Request, response: Response) -> AuthnTokenResponseDTO:
        code = body.code.get_secret_value()
        await auth.attempt(client(request), lambda: code_then_passphrase(
            login.has_code(code), body.passphrase, lambda: login.consume_code(code)))
        return await auth.sign_in(response, "recovery", "pwd")

    @r.post("/recovery/start", status_code=202)
    async def recovery_start() -> None:
        auth.start_recovery()

    @r.post("/recovery/finish", **signed_in)
    async def recovery_finish(body: CodeSignIn, request: Request, response: Response) -> AuthnTokenResponseDTO:
        await auth.recover(client(request), body.code.get_secret_value(), body.passphrase.get_secret_value())
        return await auth.sign_in(response, "pwd")

    @r.get("/factors")
    async def factors() -> Factors:
        f = login.factors
        return Factors(passkeys=f.passkeys, totp=f.totp is not None, recovery_codes=len(f.recovery_codes))

    @r.post("/factors/passkeys/options", dependencies=recent)
    async def new_passkey_options(request: Request) -> Ceremony:
        return login.begin_registration(origin_of(request))

    @r.post("/factors/passkeys", dependencies=recent)
    async def new_passkey(body: NewPasskey, request: Request) -> PasskeyInfo:
        return await login.finish_registration(body.ceremony, body.credential, body.label, origin_of(request))

    @r.delete("/factors/passkeys/{id}", dependencies=recent, status_code=204)
    async def revoke_passkey(id: str) -> None:
        await login.revoke_passkey(id)

    @r.post("/factors/totp", dependencies=recent)
    async def new_totp() -> TotpEnrolment:
        return login.begin_enrolment()

    @r.post("/factors/totp/confirm", dependencies=recent, status_code=204)
    async def confirm_totp(body: TotpConfirm) -> None:
        await login.confirm_enrolment(body.enrolment, body.code)

    @r.delete("/factors/totp", dependencies=recent, status_code=204)
    async def disable_totp() -> None:
        await login.disable_totp()

    @r.post("/factors/recovery-codes", dependencies=recent)
    async def recovery_codes() -> RecoveryCodes:
        return RecoveryCodes(codes=await login.generate_codes())

    app.include_router(r)

