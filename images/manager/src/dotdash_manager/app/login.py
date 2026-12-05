"""The operator's login factors: passkeys, a TOTP secret and recovery codes,
kept in the sealed network aggregate (its login), so nothing of them is on disk
in the clear.

forze 0.27 has passkeys, TOTP and recovery codes of its own, a sealed SQLite
store (forze#1040), the passphrase as a knowledge factor (forze#1041) and a
relying party per origin (forze#1042), and still doesn't fit here:

- its store seals its own key once, under the master key of the day, which a
  new passphrase replaces (app.vault): the store would not open after one;
- the factors would leave network.sealed, so the snapshots and recovery kits;
- the factors here don't move: its passkeys need the relying party and the
  backup eligibility they were enrolled with, which these don't record, and
  its recovery codes are a peppered HMAC of another alphabet, not SHA-256;
- a passkey sign-in with no login lists no passkeys, as one that isn't
  discoverable needs;
- a TOTP or recovery code follows a first factor and is spent when checked, so
  the passphrase, an Argon2id, would be checked first, or a typo in it would
  spend a recovery code;
- it keeps a row for every ceremony started, a stranger's too.

The methods are named as forze's ports. There is one operator, so they take
no identity.

- Passkeys: py_webauthn verifies each ceremony, with user verification
  required, attestation none and the RP id of the origin it came to:
  localhost, or the name the service is served under (api.app), so a passkey
  works at the name it was enrolled at alone. A ceremony works once, is bound
  to its kind and lasts 5 minutes. It is kept by the browser, not here: its
  challenge (or a TOTP enrolment's secret), its kind and its expiry, signed
  with a key of the process's own, so starting ceremonies costs the service no
  memory however many are started. Only those answered are kept, until they
  expire, so each works once. A sign counter that doesn't move forward is
  refused (0 stays allowed: synced passkeys always report it).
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
import struct
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from urllib.parse import urlsplit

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

if TYPE_CHECKING:
    from .aggregate import Aggregate

RP_NAME, USER = "dotdash-manager", "operator"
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
    # A random user handle, as forze's, so what the authenticator keeps says nothing.
    user_handle: str = Field(default_factory=lambda: bytes_to_base64url(os.urandom(32)))
    passkeys: list[Passkey] = []
    totp: Totp | None = None
    recovery_codes: list[str] = []  # SHA-256 digests


def rp_id(origin: str) -> str:
    return urlsplit(origin).hostname


class Login:
    def __init__(self, network: "Callable[[], Aggregate]", save: Callable[[], Awaitable[None]]) -> None:
        self.network, self.save = network, save
        self._key = os.urandom(32)  # signs ceremonies; they die with the process
        self._spent: dict[str, float] = {}  # ceremonies answered, until they expire
        self.clock, self.wall = time.monotonic, time.time

    @property
    def factors(self) -> Factors:
        return self.network().login

    @property
    def has_factor(self) -> bool:
        return bool(self.factors.passkeys or self.factors.totp)

    async def _save(self) -> None:
        await self.save()

    def _refuse_last(self) -> None:
        if len(self.factors.passkeys) + (self.factors.totp is not None) <= 1:
            raise exc.conflict("That is the last login factor: enrol another first", code="manager.last_factor")

    def _mac(self, body: str) -> str:
        return bytes_to_base64url(hmac.digest(self._key, body.encode(), "sha256")[:16])

    def _begin(self, kind: str, value: bytes) -> str:
        body = f"{kind}.{int(self.clock()) + TTL}.{bytes_to_base64url(value)}"
        return f"{body}.{self._mac(body)}"

    def _get(self, ceremony: str, kind: str) -> bytes | None:
        body, _, mac = ceremony.rpartition(".")
        if not hmac.compare_digest(mac.encode(), self._mac(body).encode()):
            return None
        have, expires, value = body.split(".")  # signed here: well formed
        return base64url_to_bytes(value) if have == kind and int(expires) > self.clock() and ceremony not in self._spent \
            else None

    def _take(self, ceremony: str, kind: str) -> bytes | None:
        value = self._get(ceremony, kind)
        if value is not None:
            now = self.clock()
            self._spent = {c: e for c, e in self._spent.items() if e > now}
            self._spent[ceremony] = int(ceremony.split(".")[1])
        return value

    def _descriptors(self) -> list[PublicKeyCredentialDescriptor]:
        return [PublicKeyCredentialDescriptor(id=base64url_to_bytes(p.id),
                                              transports=[AuthenticatorTransport(t) for t in p.transports])
                for p in self.factors.passkeys]

    # forze's WebAuthn ceremonies.

    def begin_registration(self, origin: str) -> dict:
        options = generate_registration_options(
            rp_id=rp_id(origin), rp_name=RP_NAME, user_name=USER, user_id=base64url_to_bytes(self.factors.user_handle),
            timeout=TTL * 1000, exclude_credentials=self._descriptors(),
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.PREFERRED, user_verification=UserVerificationRequirement.REQUIRED))
        return {"ceremony": self._begin("register", options.challenge), "options": json.loads(options_to_json(options))}

    async def finish_registration(self, ceremony: str, response: dict, label: str, origin: str) -> PasskeyInfo:
        challenge = self._take(ceremony, "register")
        try:
            if challenge is None:
                raise ValueError("no such ceremony, or it expired")
            credential = parse_registration_credential_json(response)
            verified = verify_registration_response(credential=credential, expected_challenge=challenge,
                                                    expected_rp_id=rp_id(origin), expected_origin=origin,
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

    def begin_login(self, origin: str) -> dict:
        options = generate_authentication_options(rp_id=rp_id(origin), timeout=TTL * 1000, allow_credentials=self._descriptors(),
                                                  user_verification=UserVerificationRequirement.REQUIRED)
        return {"ceremony": self._begin("login", options.challenge), "options": json.loads(options_to_json(options))}

    async def verify_webauthn(self, ceremony: str, response: dict, origin: str) -> Passkey | None:
        """The registered passkey whose assertion answers the ceremony, or None.
        Every refusal looks the same to the caller; the log says which it was."""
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
                credential=credential, expected_challenge=challenge, expected_rp_id=rp_id(origin), expected_origin=origin,
                credential_public_key=base64url_to_bytes(passkey.public_key),
                credential_current_sign_count=passkey.sign_count, require_user_verification=True)
        except Exception as e:
            log.warning("passkey sign-in refused: %s", e)
            return None
        passkey.sign_count, passkey.backed_up = verified.new_sign_count, verified.credential_backed_up
        passkey.last_used_at = datetime.now(UTC)
        await self._save()
        return passkey

    async def revoke_passkey(self, id: str) -> None:
        if not any(p.id == id for p in self.factors.passkeys):
            raise exc.not_found("No such passkey", code="manager.no_passkey")
        self._refuse_last()
        self.factors.passkeys = [p for p in self.factors.passkeys if p.id != id]
        await self._save()

    # forze's TotpLifecyclePort.

    def begin_enrolment(self) -> dict:
        """The secret, shown this once, and its otpauth:// URI for a QR code."""
        secret = base64.b32encode(os.urandom(20)).decode()
        return {"enrolment": self._begin("totp", secret.encode()), "secret": secret,
                "uri": f"otpauth://totp/{RP_NAME}:{USER}?secret={secret}&issuer={RP_NAME}"}

    async def confirm_enrolment(self, enrolment: str, code: str) -> None:
        """A code from the app confirms the enrolment, which replaces any TOTP before it."""
        secret = (self._get(enrolment, "totp") or b"").decode()
        step = secret and totp_step(secret, code, 0, self.wall())
        if not step:
            raise exc.validation("Wrong code, or the enrolment expired", code="manager.totp")
        self._take(enrolment, "totp")
        self.factors.totp = Totp(secret=secret, last_step=step)
        await self._save()

    async def disable_totp(self) -> None:
        if self.factors.totp is None:
            raise exc.not_found("TOTP is not enrolled", code="manager.no_totp")
        self._refuse_last()
        self.factors.totp = None
        await self._save()

    def peek_totp(self, code: str) -> bool:
        """Whether code would pass verify_totp now, spending nothing."""
        totp = self.factors.totp
        return bool(totp and totp_step(totp.secret, code, totp.last_step, self.wall()))

    async def verify_totp(self, code: str) -> bool:
        totp = self.factors.totp
        step = totp and totp_step(totp.secret, code, totp.last_step, self.wall())
        if not step:
            return False
        # Kept before anything awaits, so of two requests with one code exactly one passes.
        totp.last_step = step
        await self._save()
        return True

    # forze's RecoveryCodesPort.

    async def generate_codes(self) -> list[str]:
        """Ten new codes, shown this once. They replace the codes before them."""
        codes = [base64.b32encode(os.urandom(10)).decode().lower() for _ in range(CODES)]
        codes = ["-".join(c[i:i + 4] for i in range(0, 16, 4)) for c in codes]
        self.factors.recovery_codes = [code_digest(c) for c in codes]
        await self._save()
        return codes

    def has_code(self, code: str) -> bool:
        """Whether code is an unspent recovery code, spending nothing."""
        digest = code_digest(code)
        return bool([d for d in self.factors.recovery_codes if hmac.compare_digest(d, digest)])

    async def consume_code(self, code: str) -> bool:
        digest = code_digest(code)
        if not [d for d in self.factors.recovery_codes if hmac.compare_digest(d, digest)]:
            return False
        self.factors.recovery_codes.remove(digest)
        await self._save()
        return True

    async def reset(self) -> None:
        """Forgets every factor and recovery code: the recovery from the log."""
        self.network().login = Factors()
        await self._save()
