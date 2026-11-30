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
and the UI asks for the passkey (or TOTP and passphrase) again. That is
forze#988's require_recent_auth; the fallback stamps a session's refresh family
when it signs in. Signing in again is the step-up: it replaces the cookies.

Recovery codes, made after a step-up, sign in with the passphrase too, each
once. Losing every factor: POST /api/auth/recovery/start prints a one-time code to the
service log (reading it proves shell access). The code and the passphrase reset
every login factor and every session, and sign in, so enrolment follows.
"""

import hmac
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
import jwt
from fastapi import APIRouter, Depends, FastAPI, Request, Response
from forze.application.contracts.authn import AuthnIdentity, AuthnSpec, IssuedTokens, login_digest
from forze.application.contracts.counter import CounterSpec
from forze.application.execution import ExecutionRuntime
from forze.application.integrations.authn.lockout import (
    LOCKED_LOGIN_CODE,
    LOCKED_LOGIN_MSG,
    LOCKOUT_COUNTER_ROUTE,
    LoginLockoutGuard,
)
from forze.base.exceptions import exc
from forze_fastapi.middlewares import SecurityContextMiddleware
from forze_fastapi.routes import attach_authn_routes
from forze_fastapi.security import AuthnCookieCarrier, AuthnRequirement, CookieTokenAuthn
from forze_identity.authn import AuthnDepsModule, AuthnKernelConfig
from forze_identity.authn.application.specs import session_spec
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
LOCKOUT_KEY = login_digest("operator")
STEP_UP = 600  # seconds a sign-in counts as recent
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
        eligibility=lambda ctx, spec: OperatorOnly())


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
        self.checks: dict[UUID, float] = {}  # refresh family → when it last signed in
        self.recovery: tuple[str, float] | None = None  # the code from the log, and its expiry
        self.recovery_started = -math.inf
        self.clock = time.monotonic

    async def family(self, access_token: str) -> UUID:
        # The middleware verified this token; its session names the refresh family.
        sid = jwt.decode(access_token, options={"verify_signature": False})["sid"]
        return (await self.runtime.get_context().doc.query(session_spec).get(UUID(sid))).family_id

    async def sign_in(self, response: Response) -> AuthnTokenResponseDTO:
        issued = await self.runtime.get_context().authn.token_lifecycle(SPEC).issue_tokens(OPERATOR)
        self.checks[await self.family(issued.access.token.token)] = self.clock()
        return COOKIES.apply(response, _body(issued))

    async def attempt(self, check: Callable[[], Awaitable[bool]]) -> None:
        """Runs one sign-in check behind forze's login lockout. Every refusal is the same."""
        guard = LoginLockoutGuard(counter=self.runtime.get_context().counter(CounterSpec(name=LOCKOUT_COUNTER_ROUTE)))
        if until := await guard.locked_until(LOCKOUT_KEY):
            raise exc.throttled(LOCKED_LOGIN_MSG, code=LOCKED_LOGIN_CODE, details={"retry_at": until})
        if not await check():
            await guard.record_failure(LOCKOUT_KEY)
            raise exc.authentication("Sign-in refused", code="manager.sign_in")
        await guard.record_success(LOCKOUT_KEY)

    async def require_recent(self, request: Request) -> None:
        # Only setup or a recovery makes a session with no factor, and there is
        # nothing to check again with: it enrols one first.
        if not self.login.has_factor:
            return
        token = request.cookies.get(COOKIES.access_cookie)
        if not token:
            raise exc.authentication("Sign in first", code="auth_required")
        if self.clock() - self.checks.get(await self.family(token), -math.inf) > STEP_UP:
            raise exc.authorization("Sign in again: this asks for a check in the last 10 minutes",
                                    code="manager.step_up")

    def start_recovery(self) -> None:
        if (wait := self.recovery_started + RECOVERY_EVERY - self.clock()) > 0:
            raise exc.throttled("A recovery started a moment ago", code="manager.backoff", details={"retry_after": wait})
        code, self.recovery_started = secrets.token_urlsafe(16), self.clock()
        self.recovery = code, self.recovery_started + RECOVERY_TTL
        print(f"Recovery code, for 10 minutes and once: {code}", file=sys.stderr, flush=True)

    async def recover(self, code: str, passphrase: str) -> None:
        async def check() -> bool:
            have = self.recovery
            return (have is not None and have[1] > self.clock() and hmac.compare_digest(have[0].encode(), code.encode())
                    and await self.vault.check(passphrase))

        await self.attempt(check)
        self.recovery = None
        await self.login.reset()
        await self.runtime.get_context().authn.token_lifecycle(SPEC).revoke_tokens(OPERATOR)
        self.checks.clear()


async def require_recent_auth(request: Request) -> None:
    """forze#988's require_recent_auth, as a dependency: attach it to a route that
    publishes, shows a device's links or changes login factors."""
    await request.app.state.auth.require_recent(request)


class Ceremony(BaseModel):
    ceremony: str
    options: dict[str, Any]


class Assertion(BaseModel):
    ceremony: str = Field(max_length=64)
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
    enrolment: str = Field(max_length=64)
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
    async def passkey_options() -> Ceremony:
        return login.begin_login()

    @r.post("/passkey", **signed_in)
    async def passkey(body: Assertion, response: Response) -> AuthnTokenResponseDTO:
        await auth.attempt(lambda: login.verify_webauthn(body.ceremony, body.credential))
        return await auth.sign_in(response)

    @r.post("/totp", **signed_in)
    async def totp(body: TotpSignIn, response: Response) -> AuthnTokenResponseDTO:
        # The passphrase first: a code is spent only with the right one.
        await auth.attempt(lambda: _both(auth.vault.check(body.passphrase.get_secret_value()),
                                         lambda: login.verify_totp(body.code)))
        return await auth.sign_in(response)

    @r.post("/recovery-code", **signed_in)
    async def recovery_code(body: CodeSignIn, response: Response) -> AuthnTokenResponseDTO:
        await auth.attempt(lambda: _both(auth.vault.check(body.passphrase.get_secret_value()),
                                         lambda: login.consume_code(body.code.get_secret_value())))
        return await auth.sign_in(response)

    @r.post("/recovery/start", status_code=202)
    async def recovery_start() -> None:
        auth.start_recovery()

    @r.post("/recovery/finish", **signed_in)
    async def recovery_finish(body: CodeSignIn, response: Response) -> AuthnTokenResponseDTO:
        await auth.recover(body.code.get_secret_value(), body.passphrase.get_secret_value())
        return await auth.sign_in(response)

    @r.get("/factors")
    async def factors() -> Factors:
        f = login.factors
        return Factors(passkeys=f.passkeys, totp=f.totp is not None, recovery_codes=len(f.recovery_codes))

    @r.post("/factors/passkeys/options", dependencies=recent)
    async def new_passkey_options() -> Ceremony:
        return login.begin_registration()

    @r.post("/factors/passkeys", dependencies=recent)
    async def new_passkey(body: NewPasskey) -> PasskeyInfo:
        return await login.finish_registration(body.ceremony, body.credential, body.label)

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


async def _both(first: Awaitable[bool], then: Callable[[], Awaitable[bool]]) -> bool:
    return await first and await then()
