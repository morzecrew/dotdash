"""The sealed store: manager.key, the master key sealed under the operator's
passphrase, and network.sealed, the whole network sealed under the master key.

This is the fallback for forze#989, in the shape it proposes, so taking forze's
own is wiring: PassphraseKeyFile seals a map of master keys under a passphrase,
and LockableKms refuses every call until it is unlocked, then forwards to
forze's LocalKeyManagement. network.sealed is an envelope made by forze's
keyring over that.

It protects the disk, copies of it and backups, given a strong passphrase. It
does not protect the running process's memory. Python can't reliably zero a
secret (bytes are immutable, and copies linger), so locking means the process
exits.
"""

import base64
import json
import os
import struct
import tempfile
import unicodedata
from pathlib import Path
from typing import NamedTuple

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from forze.application.contracts.crypto import DataKey, KeyRef
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException, exc
from forze_kms.local import LocalKeyManagement


class Kdf(NamedTuple):
    """Argon2id's cost: memory in KiB, passes and lanes."""

    memory: int
    passes: int
    lanes: int


# The cost of a new key file. Unlocking is interactive and rare, so it can be heavy.
KDF = Kdf(256 * 1024, 3, 4)
# RFC 9106's second recommended set. A key file asking for less is refused,
# so editing one can't weaken it.
FLOOR = Kdf(64 * 1024, 3, 4)

# magic, format version, KDF id, the KDF's cost, salt and nonce. The whole
# header is the AAD, so a changed field fails like a wrong passphrase.
HEADER = struct.Struct(">4sBBIII16s12s")
MAGIC, VERSION, ARGON2ID = b"DDMK", 1, 1
KEY_ID = "k1"
WRONG_PASSPHRASE = "manager.passphrase"
NETWORK_AAD = b"dotdash-manager/network/v1"


def locked() -> CoreException:
    return exc.unavailable("Locked: unlock the manager first", code="manager.locked")


def write(path: Path, data: bytes) -> None:
    """Writes data to a file of its own beside path (0600, as mkstemp makes it),
    syncs it, moves it over path and syncs the directory, so a crash leaves
    either the old file or the new one."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    d = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(d)
    finally:
        os.close(d)


def _kek(passphrase: str, salt: bytes, kdf: Kdf) -> bytes:
    # NFC, so a passphrase typed on another keyboard or OS derives the same key.
    return Argon2id(salt=salt, length=32, iterations=kdf.passes, lanes=kdf.lanes,
                    memory_cost=kdf.memory).derive(unicodedata.normalize("NFC", passphrase).encode())


def _seal_keys(path: Path, keys: dict[str, bytes], passphrase: str, kdf: Kdf) -> None:
    salt, nonce = os.urandom(16), os.urandom(12)
    header = HEADER.pack(MAGIC, VERSION, ARGON2ID, *kdf, salt, nonce)
    payload = json.dumps({k: base64.b64encode(v).decode() for k, v in keys.items()}).encode()
    write(path, header + AESGCM(_kek(passphrase, salt, kdf)).encrypt(nonce, payload, header))


def _bad_key_file(why: str) -> CoreException:
    return exc.precondition(f"manager.key {why}", code="manager.key_file")


class PassphraseKeyFile:
    """forze#989's PassphraseKeyFile. The key-encryption key is Argon2id(passphrase,
    salt), derived once per unlock and never stored. The master keys are sealed
    under it with AES-256-GCM, with the header as AAD."""

    @staticmethod
    def create(path: Path, passphrase: str, keys: dict[str, bytes] | None = None) -> dict[str, bytes]:
        """Seals keys, or a random master key, into path, and returns the key map."""
        keys = keys or {KEY_ID: os.urandom(32)}
        _seal_keys(path, keys, passphrase, KDF)
        return keys

    @staticmethod
    def unlock(path: Path, passphrase: str) -> dict[str, bytes]:
        """Returns the master key map. Every passphrase that doesn't open the file
        gets the same error. The caller rate-limits attempts."""
        try:
            st = path.stat()
        except FileNotFoundError:
            raise _bad_key_file("is missing: restore it from a backup, with network.sealed") from None
        if st.st_uid != os.getuid() or st.st_mode & 0o022:
            raise _bad_key_file("must be the service user's own and not group- or world-writable")
        blob = path.read_bytes()
        try:
            magic, version, kdf_id, *cost, salt, nonce = HEADER.unpack_from(blob)
        except struct.error:
            raise _bad_key_file("is not a key file") from None
        if (magic, version, kdf_id) != (MAGIC, VERSION, ARGON2ID):
            raise _bad_key_file("is not a key file this release reads")
        kdf = Kdf(*cost)
        if any(have < floor for have, floor in zip(kdf, FLOOR, strict=True)):
            raise _bad_key_file(f"asks for a cheaper key derivation ({kdf}) than the floor ({FLOOR}): refused")
        try:
            raw = AESGCM(_kek(passphrase, salt, kdf)).decrypt(nonce, blob[HEADER.size:], blob[:HEADER.size])
        except InvalidTag:
            raise exc.authentication("The passphrase does not open manager.key", code=WRONG_PASSPHRASE) from None
        return {k: base64.b64decode(v) for k, v in json.loads(raw).items()}


class LockableKms:
    """forze#989's lockable KMS. Until unlock() it refuses every call with
    manager.locked (503); after that it is LocalKeyManagement over the key map.
    It has no lock(): locking means the process exits."""

    def __init__(self) -> None:
        self._kms: LocalKeyManagement | None = None

    def unlock(self, keys: dict[str, bytes]) -> None:
        self._kms = LocalKeyManagement(keys)

    def _open(self) -> LocalKeyManagement:
        if self._kms is None:
            raise locked()
        return self._kms

    def generate_data_key_sync(self, key_ref: KeyRef) -> DataKey:
        return self._open().generate_data_key_sync(key_ref)

    def unwrap_data_key_sync(self, *, wrapped: bytes, key_ref: KeyRef) -> bytes:
        return self._open().unwrap_data_key_sync(wrapped=wrapped, key_ref=key_ref)

    async def generate_data_key(self, key_ref: KeyRef) -> DataKey:
        return self.generate_data_key_sync(key_ref)

    async def unwrap_data_key(self, *, wrapped: bytes, key_ref: KeyRef) -> bytes:
        return self.unwrap_data_key_sync(wrapped=wrapped, key_ref=key_ref)


async def seal(keyring: Keyring, path: Path, network: dict) -> None:
    """Writes the network to path as one envelope, written whole."""
    write(path, await keyring.encrypt(json.dumps(network).encode(), tenant=None, aad=NETWORK_AAD))


async def unseal(keyring: Keyring, sealed: Path | bytes) -> dict:
    """The network network.sealed, or a snapshot's copy of it, holds."""
    try:
        return json.loads(await keyring.decrypt(sealed.read_bytes() if isinstance(sealed, Path) else sealed,
                                                aad=NETWORK_AAD))
    except CoreException as e:
        if not e.code.startswith("core.crypto."):
            raise
        raise exc.precondition("network.sealed does not open under manager.key: restore both from one backup",
                               code="manager.network_file") from e
