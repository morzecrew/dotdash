"""The vault, which is in one of three states: setup, locked or unlocked.

- Setup: there is no network.sealed yet. The service prints a one-time code to
  its log, as Jupyter prints its token. Entering the code proves local access,
  and stops anything else on the machine from racing the operator to set up.
- Locked: every start begins here, until the passphrase opens manager.key and
  network.sealed.
- Unlocked: the network lives in memory.

Locking means the process exits, so there is nothing to purge.
"""

import asyncio
import hmac
import secrets
import time
from pathlib import Path
from typing import Literal

from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException, exc

from ..adapters.sealed import WRONG_PASSPHRASE, LockableKms, PassphraseKeyFile, seal, unseal
from .aggregate import Aggregate

State = Literal["setup", "locked", "unlocked"]
# A wrong passphrase waits 1 s before the next try, then 2 s, 4 s and so on, up to this.
BACKOFF_CAP = 60


class Vault:
    def __init__(self, data: Path, kms: LockableKms) -> None:
        self.key, self.sealed, self.kms = data / "manager.key", data / "network.sealed", kms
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

    async def setup(self, code: str, passphrase: str, keyring: Keyring) -> None:
        async with self._busy:
            if self.state != "setup" or self.code is None:
                raise exc.conflict("The manager is set up already", code="manager.set_up")
            if not hmac.compare_digest(code.encode(), self.code.encode()):
                raise exc.authentication("Wrong setup code: the service printed it to its log", code="manager.setup_code")
            keys = await asyncio.to_thread(PassphraseKeyFile.create, self.key, passphrase)
            self.kms.unlock(keys)
            network = Aggregate()
            await seal(keyring, self.sealed, network.dump())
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
            self.network, self.keyring = Aggregate.load(await unseal(keyring, self.sealed)), keyring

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
