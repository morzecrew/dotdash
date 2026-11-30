"""The operator's login factors: passkeys, a TOTP secret and recovery codes,
kept under "login" in the sealed network store, so nothing of them is on disk
in the clear.

These are the in-app fallbacks for forze#986 (passkeys) and forze#987 (TOTP and
recovery codes). The methods are named as those issues name them, so moving to
forze's own is wiring. There is one operator, so they take no identity.

- Passkeys: py_webauthn verifies each ceremony, with user verification
  required, attestation none and the RP id localhost. A ceremony's challenge
  stays here, works once, is bound to its kind and lasts 5 minutes. A sign
  counter that doesn't move forward is refused (0 stays allowed: synced
  passkeys always report it).
- TOTP: RFC 6238 over HMAC-SHA-1, 6 digits, 30 s steps, ±1 step. The last step
  accepted is kept, so a code works once, and no earlier code works after it.
- Recovery codes: ten, of 80 random bits each, each single use. They are kept as
  SHA-256 digests: the store is sealed under the master key already, so a key
  for the hash would sit beside it and add nothing.
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import struct
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from forze.base.exceptions import exc
from pydantic import BaseModel, Field
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import (
    base64url_to_bytes,
    bytes_to_base64url,
    parse_authentication_credential_json,
    parse_registration_credential_json,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

RP_ID, RP_NAME, USER = "localhost", "dotdash-manager", "operator"
TTL = 300  # seconds a ceremony or a TOTP enrolment waits for its answer
STEP, WINDOW, DIGITS = 30, 1, 6
CODES = 10
log = logging.getLogger("dotdash_manager.login")


def hotp(key: bytes, counter: int, digits: int = DIGITS, digest: str = "sha1") -> str:
    """RFC 4226: HMAC over the counter, dynamically truncated."""
    mac = hmac.digest(key, struct.pack(">Q", counter), digest)
    at = mac[-1] & 0x0F
    return str((int.from_bytes(mac[at:at + 4]) & 0x7FFFFFFF) % 10 ** digits).zfill(digits)


def totp_step(secret: str, code: str, after: int, now: float) -> int | None:
    """The time step within ±WINDOW of now, and later than after, whose code is code."""
    key, step = base64.b32decode(secret), int(now) // STEP
    for s in range(max(step - WINDOW, after + 1), step + WINDOW + 1):
        if hmac.compare_digest(hotp(key, s), code):
            return s
    return None


def code_digest(code: str) -> str:
    return hashlib.sha256(code.replace("-", "").replace(" ", "").lower().encode()).hexdigest()


class PasskeyInfo(BaseModel):
    """What the UI may show of a passkey: never its key."""

    id: str  # the credential id, base64url
    label: str
    transports: list[str] = []
    backed_up: bool = False
    created_at: datetime
    last_used_at: datetime | None = None


class Passkey(PasskeyInfo):
    public_key: str  # COSE, base64url
    sign_count: int = 0


class Totp(BaseModel):
    secret: str  # base32
    last_step: int = 0


class Factors(BaseModel):
    # forze#986: a random user handle, so what the authenticator keeps says nothing.
    user_handle: str = Field(default_factory=lambda: bytes_to_base64url(os.urandom(32)))
    passkeys: list[Passkey] = []
    totp: Totp | None = None
    recovery_codes: list[str] = []  # SHA-256 digests


class Login:
    def __init__(self, network: Callable[[], dict], save: Callable[[], Awaitable[None]], origin: str) -> None:
        self.network, self.save, self.origin = network, save, origin
        self._factors: Factors | None = None
        # Ceremonies and TOTP enrolments waiting for their answer: id → (kind, challenge or secret, expiry).
        self._pending: dict[str, tuple[str, Any, float]] = {}
        self.clock, self.wall = time.monotonic, time.time

    @property
    def factors(self) -> Factors:
        if self._factors is None:
            self._factors = Factors.model_validate(self.network().get("login", {}))
        return self._factors

    @property
    def has_factor(self) -> bool:
        return bool(self.factors.passkeys or self.factors.totp)

    async def _save(self) -> None:
        self.network()["login"] = self.factors.model_dump(mode="json")
        await self.save()

    def _refuse_last(self) -> None:
        if len(self.factors.passkeys) + (self.factors.totp is not None) <= 1:
            raise exc.conflict("That is the last login factor: enrol another first", code="manager.last_factor")

    def _begin(self, kind: str, value: Any) -> str:
        now = self.clock()
        self._pending = {k: v for k, v in self._pending.items() if v[2] > now}
        # ponytail: a cap, not a quota per caller; anything on the loopback can start ceremonies.
        while len(self._pending) >= 64:
            del self._pending[next(iter(self._pending))]
        ceremony = secrets.token_urlsafe(16)
        self._pending[ceremony] = (kind, value, now + TTL)
        return ceremony

    def _get(self, ceremony: str, kind: str) -> Any:
        have, value, expires = self._pending.get(ceremony, (None, None, 0.0))
        return value if have == kind and expires > self.clock() else None

    def _take(self, ceremony: str, kind: str) -> Any:
        value = self._get(ceremony, kind)
        self._pending.pop(ceremony, None)
        return value

    def _descriptors(self) -> list[PublicKeyCredentialDescriptor]:
        return [PublicKeyCredentialDescriptor(id=base64url_to_bytes(p.id),
                                              transports=[AuthenticatorTransport(t) for t in p.transports])
                for p in self.factors.passkeys]

    # forze#986: WebAuthnCeremonyPort and WebAuthnVerifierPort.

    def begin_registration(self) -> dict:
        options = generate_registration_options(
            rp_id=RP_ID, rp_name=RP_NAME, user_name=USER, user_id=base64url_to_bytes(self.factors.user_handle),
            timeout=TTL * 1000, exclude_credentials=self._descriptors(),
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.PREFERRED, user_verification=UserVerificationRequirement.REQUIRED))
        return {"ceremony": self._begin("register", options.challenge), "options": json.loads(options_to_json(options))}

    async def finish_registration(self, ceremony: str, response: dict, label: str) -> PasskeyInfo:
        challenge = self._take(ceremony, "register")
        try:
            if challenge is None:
                raise ValueError("no such ceremony, or it expired")
            credential = parse_registration_credential_json(response)
            verified = verify_registration_response(credential=credential, expected_challenge=challenge,
                                                    expected_rp_id=RP_ID, expected_origin=self.origin,
                                                    require_user_verification=True)
        except Exception as e:
            raise exc.validation(f"The passkey was not registered: {e}", code="manager.passkey") from None
        id = bytes_to_base64url(verified.credential_id)
        if any(p.id == id for p in self.factors.passkeys):
            raise exc.conflict("That passkey is registered already", code="manager.passkey_registered")
        passkey = Passkey(id=id, label=label, public_key=bytes_to_base64url(verified.credential_public_key),
                          sign_count=verified.sign_count, backed_up=verified.credential_backed_up,
                          transports=[t.value for t in credential.response.transports or ()],
                          created_at=datetime.now(UTC))
        self.factors.passkeys.append(passkey)
        await self._save()
        return passkey

    def begin_login(self) -> dict:
        options = generate_authentication_options(rp_id=RP_ID, timeout=TTL * 1000, allow_credentials=self._descriptors(),
                                                  user_verification=UserVerificationRequirement.REQUIRED)
        return {"ceremony": self._begin("login", options.challenge), "options": json.loads(options_to_json(options))}

    async def verify_webauthn(self, ceremony: str, response: dict) -> bool:
        """Whether the assertion answers the ceremony with a registered passkey. Every
        refusal looks the same to the caller; the log says which it was."""
        challenge = self._take(ceremony, "login")
        try:
            if challenge is None:
                raise ValueError("no such ceremony, or it expired")
            credential = parse_authentication_credential_json(response)
            passkey = next((p for p in self.factors.passkeys if p.id == bytes_to_base64url(credential.raw_id)), None)
            if passkey is None:
                raise ValueError("no such passkey")
            handle = credential.response.user_handle
            if handle and bytes_to_base64url(handle) != self.factors.user_handle:
                raise ValueError("the user handle is not the operator's")
            verified = verify_authentication_response(
                credential=credential, expected_challenge=challenge, expected_rp_id=RP_ID, expected_origin=self.origin,
                credential_public_key=base64url_to_bytes(passkey.public_key),
                credential_current_sign_count=passkey.sign_count, require_user_verification=True)
        except Exception as e:
            log.warning("passkey sign-in refused: %s", e)
            return False
        passkey.sign_count, passkey.backed_up = verified.new_sign_count, verified.credential_backed_up
        passkey.last_used_at = datetime.now(UTC)
        await self._save()
        return True

    async def revoke_passkey(self, id: str) -> None:
        if not any(p.id == id for p in self.factors.passkeys):
            raise exc.not_found("No such passkey", code="manager.no_passkey")
        self._refuse_last()
        self.factors.passkeys = [p for p in self.factors.passkeys if p.id != id]
        await self._save()

    # forze#987: TotpLifecyclePort and TotpVerifierPort.

    def begin_enrolment(self) -> dict:
        """The secret, shown this once, and its otpauth:// URI for a QR code."""
        secret = base64.b32encode(os.urandom(20)).decode()
        return {"enrolment": self._begin("totp", secret), "secret": secret,
                "uri": f"otpauth://totp/{RP_NAME}:{USER}?secret={secret}&issuer={RP_NAME}"}

    async def confirm_enrolment(self, enrolment: str, code: str) -> None:
        """A code from the app confirms the enrolment, which replaces any TOTP before it."""
        secret = self._get(enrolment, "totp")
        step = secret and totp_step(secret, code, 0, self.wall())
        if not step:
            raise exc.validation("Wrong code, or the enrolment expired", code="manager.totp")
        del self._pending[enrolment]
        self.factors.totp = Totp(secret=secret, last_step=step)
        await self._save()

    async def disable_totp(self) -> None:
        if self.factors.totp is None:
            raise exc.not_found("TOTP is not enrolled", code="manager.no_totp")
        self._refuse_last()
        self.factors.totp = None
        await self._save()

    async def verify_totp(self, code: str) -> bool:
        totp = self.factors.totp
        step = totp and totp_step(totp.secret, code, totp.last_step, self.wall())
        if not step:
            return False
        # Kept before anything awaits, so of two requests with one code exactly one passes.
        totp.last_step = step
        await self._save()
        return True

    # forze#987: RecoveryCodesPort.

    async def generate_codes(self) -> list[str]:
        """Ten new codes, shown this once. They replace the codes before them."""
        codes = [base64.b32encode(os.urandom(10)).decode().lower() for _ in range(CODES)]
        codes = ["-".join(c[i:i + 4] for i in range(0, 16, 4)) for c in codes]
        self.factors.recovery_codes = [code_digest(c) for c in codes]
        await self._save()
        return codes

    async def consume_code(self, code: str) -> bool:
        digest = code_digest(code)
        if not [d for d in self.factors.recovery_codes if hmac.compare_digest(d, digest)]:
            return False
        self.factors.recovery_codes.remove(digest)
        await self._save()
        return True

    async def reset(self) -> None:
        """Forgets every factor and recovery code: the recovery from the log."""
        self._factors, self._pending = Factors(), {}
        await self._save()
