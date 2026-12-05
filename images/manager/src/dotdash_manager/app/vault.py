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
new key goes to manager.key.next and the network, sealed under it, to
network.sealed.next; manager.key.next then takes manager.key's place, which
commits the change, and network.sealed.next network.sealed's: an unlock finds
a change cut short by network.sealed.next, and finishes it if manager.key opens
it, or drops it if not. Meanwhile the keyring seals under the new key and
opens under either (forze's rotation overlap), so history.db, beside it, is
sealed again under the new key once manager.key is written (adapters.history).

A manager.key in the layout before 0.25 gets a new master key the same way,
under the same passphrase, at the unlock or restore that opens it: from then
on it is forze's.
"""

import asyncio
import base64
import binascii
import hmac
import os
import secrets
from pathlib import Path
from typing import Literal

from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException, exc
from forze_kms.local import LockableKeyManagement
from pydantic import ValidationError

from ..adapters.history import History
from ..adapters.sealed import WRONG_PASSPHRASE, create_keys, is_legacy, open_keys, seal, sync_dir, unseal, write
from ..core.roster import _say
from .aggregate import Aggregate

State = Literal["setup", "locked", "unlocked"]


class Vault:
    def __init__(self, data: Path, kms: LockableKeyManagement) -> None:
        self.key, self.sealed, self.kms = data / "manager.key", data / "network.sealed", kms
        self.next, self.key_next = data / "network.sealed.next", data / "manager.key.next"
        # What the observe loop read, over time: opened with the keyring.
        self.history = History(data)
        self.network: Aggregate | None = None
        # The master key the KMS holds, for a re-key's overlap.
        self._keys: dict[str, bytes] = {}
        self.keyring: Keyring | None = None
        # One change to the network at a time: operator edits, observe
        # results, publishes. Reads take no lock.
        self.changes = asyncio.Lock()
        self.code = secrets.token_urlsafe(16) if self.state == "setup" else None
        # Setup, unlock and every check of the passphrase one at a time: each
        # costs an Argon2id of 256 MiB. Their callers limit tries (api.auth).
        self._busy = asyncio.Lock()

    @property
    def state(self) -> State:
        if self.network is not None:
            return "unlocked"
        # A setup cut short leaves manager.key without network.sealed: set up again.
        return "locked" if self.sealed.exists() else "setup"

    def _setting_up(self, code: str) -> None:
        if self.state != "setup" or self.code is None:
            raise set_up()
        if not hmac.compare_digest(code.encode(), self.code.encode()):
            raise exc.authentication("Wrong setup code: the service printed it to its log", code="manager.setup_code")

    async def setup(self, code: str, passphrase: str, keyring: Keyring, network: Aggregate | None = None) -> None:
        """A new manager.key under passphrase, and network.sealed holding
        network: a new one, or a recovery kit's."""
        async with self._busy:
            self._setting_up(code)
            # In setup, a manager.key here is one a setup cut short left.
            self.key.unlink(missing_ok=True)
            self._use(await asyncio.to_thread(create_keys, self.key, passphrase), keyring)
            network = network or Aggregate()
            await seal(keyring, self.sealed, network.dump())
            self.history.open(keyring)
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
            legacy = is_legacy(self.key)
            try:
                self._use(await asyncio.to_thread(open_keys, self.key, passphrase), keyring)
                network = load(await unseal(keyring, blob))
            except BaseException:
                self.key.unlink(missing_ok=True)
                raise
            write(self.sealed, blob)
            self.history.open(keyring)
            if legacy:
                await self._rekey(passphrase, network, keyring)
            self.network, self.keyring, self.code = network, keyring, None

    async def unlock(self, passphrase: str, keyring: Keyring) -> None:
        async with self._busy:
            if self.state != "locked":
                raise exc.conflict(f"Nothing to unlock: the manager is {self.state}", code=f"manager.{self.state}")
            legacy = is_legacy(self.key)
            self._use(await asyncio.to_thread(open_keys, self.key, passphrase), keyring)
            self.key_next.unlink(missing_ok=True)  # a change cut short before it committed
            if self.next.exists():  # a passphrase change cut short
                try:
                    await unseal(keyring, self.next)
                except CoreException:
                    self.next.unlink()  # never committed: manager.key is the old one
                else:
                    os.replace(self.next, self.sealed)
            network = Aggregate.load(await unseal(keyring, self.sealed))
            # Before the network, which opens every route, the history's among them.
            self.history.open(keyring)
            if legacy:
                await self._rekey(passphrase, network, keyring)
            self.network, self.keyring = network, keyring

    async def change_passphrase(self, passphrase: str) -> None:
        """A new master key under passphrase, and the network sealed under it.
        The caller checked the current passphrase, and exits the process next,
        which ends every session."""
        async with self._busy, self.changes:
            await self._rekey(passphrase, self.network, self.keyring)

    def _use(self, keys: dict[str, bytearray], keyring: Keyring) -> None:
        """The KMS on keys, a key file's one master key, and the keyring on its
        id. Unlocking drops the keys before, and every data key the keyring
        cached under them."""
        self._keys = {k: bytes(v) for k, v in keys.items()}
        keyring.directory.key_id, keyring.directory.previous = next(iter(keys)), None
        self.kms.unlock(keys)

    async def _rekey(self, passphrase: str, network: Aggregate, keyring: Keyring) -> None:
        """A new master key, under an id of its own, in manager.key under
        passphrase, network and history.db sealed under it, and the keyring on
        it from then on."""
        old, key_id = self._keys, f"k{secrets.token_hex(4)}"
        self.key_next.unlink(missing_ok=True)  # a change cut short left it
        new = await asyncio.to_thread(create_keys, self.key_next, passphrase, key_id)
        # The overlap: sealing under the new key, opening under either.
        keyring.directory.key_id, keyring.directory.previous = key_id, keyring.directory.key_id
        self.kms.unlock({**old, **new})
        try:
            await seal(keyring, self.next, network.dump())
            os.replace(self.key_next, self.key)
        except BaseException:
            self._use(dict(old), keyring)  # manager.key holds the old one still
            raise
        sync_dir(self.key.parent)
        os.replace(self.next, self.sealed)
        await self.history.reencrypt()
        self._use(new, keyring)

    async def save(self) -> None:
        """Writes the network whole to network.sealed. Under changes."""
        await seal(self.keyring, self.sealed, self.network.dump())

    async def check(self, passphrase: str) -> bool:
        """Whether passphrase opens manager.key: the second factor beside a TOTP
        or recovery code. The caller rate-limits attempts."""
        async with self._busy:
            try:
                await asyncio.to_thread(open_keys, self.key, passphrase)
            except CoreException as e:
                if e.code != WRONG_PASSPHRASE:
                    raise
                return False
        return True


def set_up() -> CoreException:
    return exc.conflict("The manager is set up already", code="manager.set_up")


def load(data: dict) -> Aggregate:
    """A network from a snapshot or a recovery kit, or 422 manager.snapshot."""
    try:
        return Aggregate.load(data)
    except ValidationError as e:
        raise exc.validation("Not a network this release reads: " + "; ".join(_say(err) for err in e.errors()[:5]),
                             code="manager.snapshot") from None
