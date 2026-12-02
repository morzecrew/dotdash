"""The vault, which is in one of three states: setup, locked or unlocked.

- Setup: there is no network.sealed yet. The service prints a one-time code to
  its log, as Jupyter prints its token. Entering the code proves local access,
  and stops anything else on the machine from racing the operator to set up.
- Locked: every start begins here, until the passphrase opens manager.key and
  network.sealed.
- Unlocked: the network lives in memory.

Locking means the process exits, so there is nothing to purge.

A new passphrase comes with a new master key, so a snapshot from before, which
the old passphrase still opens, gives no key to what is sealed after it. The
network is sealed to network.sealed.next under the new key, then manager.key is
written, which commits the change, then the new file takes network.sealed's
place: an unlock finds a change cut short by network.sealed.next, and finishes
it if manager.key opens it, or drops it if not. history.db, beside it, is
sealed again under the new key once manager.key is written (adapters.history).
"""

import asyncio
import base64
import binascii
import hmac
import os
import secrets
import time
from pathlib import Path
from typing import Literal

import attrs
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException, exc
from forze_kms.local import LocalKeyManagement
from pydantic import ValidationError

from ..adapters.history import History
from ..adapters.sealed import KEY_ID, WRONG_PASSPHRASE, LockableKms, PassphraseKeyFile, seal, unseal, write
from ..core.roster import _say
from .aggregate import Aggregate

State = Literal["setup", "locked", "unlocked"]
# A wrong passphrase waits 1 s before the next try, then 2 s, 4 s and so on, up to this.
BACKOFF_CAP = 60


class Vault:
    def __init__(self, data: Path, kms: LockableKms) -> None:
        self.key, self.sealed, self.kms = data / "manager.key", data / "network.sealed", kms
        self.next = data / "network.sealed.next"
        # What the observe loop read, over time: opened with the keyring.
        self.history = History(data / "history.db")
        self.network: Aggregate | None = None
        self.keyring: Keyring | None = None
        # One change to the network at a time: operator edits, observe
        # results, publishes. Reads take no lock.
        self.changes = asyncio.Lock()
        self.code = secrets.token_urlsafe(16) if self.state == "setup" else None
        # Setup and unlock one at a time: each costs an Argon2id of 256 MiB.
        self._busy = asyncio.Lock()
        self._fails, self._not_before = 0, 0.0

    @property
    def state(self) -> State:
        if self.network is not None:
            return "unlocked"
        # A setup cut short leaves manager.key without network.sealed: set up again.
        return "locked" if self.sealed.exists() else "setup"

    def _setting_up(self, code: str) -> None:
        if self.state != "setup" or self.code is None:
            raise exc.conflict("The manager is set up already", code="manager.set_up")
        if not hmac.compare_digest(code.encode(), self.code.encode()):
            raise exc.authentication("Wrong setup code: the service printed it to its log", code="manager.setup_code")

    async def setup(self, code: str, passphrase: str, keyring: Keyring, network: Aggregate | None = None) -> None:
        """A new manager.key under passphrase, and network.sealed holding
        network: a new one, or a recovery kit's."""
        async with self._busy:
            self._setting_up(code)
            keys = await asyncio.to_thread(PassphraseKeyFile.create, self.key, passphrase)
            self.kms.unlock(keys)
            network = network or Aggregate()
            await seal(keyring, self.sealed, network.dump())
            await self.history.open(keyring)
            self.network, self.keyring, self.code = network, keyring, None

    async def restore(self, code: str, passphrase: str, keyring: Keyring, key: str, sealed: str) -> None:
        """Setup from a snapshot: its manager.key and network.sealed, base64,
        which passphrase, as it was then, opens. Nothing is kept unless both
        open."""
        async with self._busy:
            self._setting_up(code)
            try:
                key_file, blob = base64.b64decode(key, validate=True), base64.b64decode(sealed, validate=True)
            except binascii.Error:
                raise exc.validation("Not a snapshot: its key or network is not base64", code="manager.snapshot") from None
            # In setup, a manager.key here is one a setup cut short left.
            write(self.key, key_file)
            try:
                self.kms.unlock(await asyncio.to_thread(PassphraseKeyFile.unlock, self.key, passphrase))
                network = load(await unseal(keyring, blob))
            except BaseException:
                self.key.unlink(missing_ok=True)
                raise
            write(self.sealed, blob)
            await self.history.open(keyring)
            self.network, self.keyring, self.code = network, keyring, None

    async def unlock(self, passphrase: str, keyring: Keyring) -> None:
        async with self._busy:
            if self.state != "locked":
                raise exc.conflict(f"Nothing to unlock: the manager is {self.state}", code=f"manager.{self.state}")
            if (wait := self._not_before - time.monotonic()) > 0:
                raise exc.throttled("Too many wrong passphrases: wait before the next", code="manager.backoff",
                                    details={"retry_after": wait})
            try:
                keys = await asyncio.to_thread(PassphraseKeyFile.unlock, self.key, passphrase)
            except CoreException as e:
                if e.code == WRONG_PASSPHRASE:
                    self._fails += 1
                    self._not_before = time.monotonic() + min(2 ** (self._fails - 1), BACKOFF_CAP)
                raise
            self._fails = 0
            self.kms.unlock(keys)
            if self.next.exists():  # a passphrase change cut short
                try:
                    await unseal(keyring, self.next)
                except CoreException:
                    self.next.unlink()  # never committed: manager.key is the old one
                else:
                    os.replace(self.next, self.sealed)
            network = Aggregate.load(await unseal(keyring, self.sealed))
            # Before the network, which opens every route, the history's among them.
            await self.history.open(keyring)
            self.network, self.keyring = network, keyring

    async def change_passphrase(self, passphrase: str) -> None:
        """A new master key under passphrase, and the network sealed under it.
        The caller checked the current passphrase, and exits the process next:
        the keyring in use keeps data keys wrapped under the old master key."""
        async with self._busy, self.changes:
            keys = {KEY_ID: os.urandom(32)}
            # A keyring of its own: one with no data key cached yet.
            new = attrs.evolve(self.keyring, kms=LocalKeyManagement(keys))
            await seal(new, self.next, self.network.dump())
            await asyncio.to_thread(PassphraseKeyFile.create, self.key, passphrase, keys)
            os.replace(self.next, self.sealed)
            await self.history.reseal(new)

    async def save(self) -> None:
        """Writes the network whole to network.sealed. Under changes."""
        await seal(self.keyring, self.sealed, self.network.dump())

    async def check(self, passphrase: str) -> bool:
        """Whether passphrase opens manager.key: the second factor beside a TOTP
        or recovery code. The caller rate-limits attempts."""
        async with self._busy:
            try:
                await asyncio.to_thread(PassphraseKeyFile.unlock, self.key, passphrase)
            except CoreException as e:
                if e.code != WRONG_PASSPHRASE:
                    raise
                return False
        return True


def load(data: dict) -> Aggregate:
    """A network from a snapshot or a recovery kit, or 422 manager.snapshot."""
    try:
        return Aggregate.load(data)
    except ValidationError as e:
        raise exc.validation("Not a network this release reads: " + "; ".join(_say(err) for err in e.errors()[:5]),
                             code="manager.snapshot") from None
