"""The sealed store: manager.key, the master key sealed under the operator's
passphrase by forze's PassphraseKeyFile, and network.sealed, the whole network
sealed under it by forze's keyring. Until the passphrase opens manager.key,
forze's LockableKeyManagement refuses every call.

It protects the disk, copies of it and backups, given a strong passphrase. It
does not protect the running process's memory. Python can't reliably zero a
secret (bytes are immutable, and copies linger), so locking means the process
exits.

A manager.key from before 0.25 is in the manager's own layout, which it wrote
until forze had one. open_keys() still opens it, and the vault moves it to
forze's at that unlock (app.vault).

manager.key holds one master key, under an id of its own: k1 first, a new one
with each new master key. Directory names it to the keyring, and in a
re-key's overlap the one before it too, so what is sealed under that still
opens to be sealed again (forze's rotation).
"""

import base64
import json
import os
import struct
import tempfile
import unicodedata
from pathlib import Path
from typing import NamedTuple

import attrs
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from forze.application.contracts.crypto import KeyRef
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException, exc
from forze_kms.local import PassphraseKeyFile


class Kdf(NamedTuple):
    """Argon2id's cost: memory in KiB, passes and lanes."""

    memory: int
    passes: int
    lanes: int


# The cost of a new key file. Unlocking is interactive and rare, so it can be heavy.
KDF = Kdf(256 * 1024, 3, 4)
# RFC 9106's second recommended set, forze's floor too: a key file asking for
# less is refused, so editing one can't weaken it. Tests seal at it.
FLOOR = Kdf(64 * 1024, 3, 4)
# forze's ceiling, so a crafted file can't make unlocking take without bound.
CEILING = Kdf(4 * 1024 * 1024, 64, 64)

KEY_ID = "k1"
WRONG_PASSPHRASE = "manager.passphrase"
NETWORK_AAD = b"dotdash-manager/network/v1"
# The layout before 0.25: magic, format version, KDF id, the KDF's cost, salt
# and nonce, then AES-256-GCM over the key map as JSON, the header its AAD.
LEGACY = struct.Struct(">4sBBIII16s12s")
LEGACY_MAGIC = b"DDMK"


@attrs.define
class Directory:
    """forze's key directory: the keyring's current key id, and in a re-key's
    overlap the previous one, which it opens envelopes under too."""

    key_id: str = KEY_ID
    previous: str | None = None

    def resolve_sync(self, tenant: object) -> KeyRef:
        return KeyRef(key_id=self.key_id)

    def resolve_previous_sync(self, tenant: object) -> KeyRef | None:
        return KeyRef(key_id=self.previous) if self.previous else None

    async def resolve(self, tenant: object) -> KeyRef:
        return self.resolve_sync(tenant)

    async def resolve_previous(self, tenant: object) -> KeyRef | None:
        return self.resolve_previous_sync(tenant)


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
    sync_dir(path.parent)


def sync_dir(path: Path) -> None:
    """Makes a rename in the directory at path durable."""
    d = os.open(path, os.O_RDONLY)
    try:
        os.fsync(d)
    finally:
        os.close(d)


def _bad_key_file(why: str) -> CoreException:
    return exc.precondition(f"manager.key {why}", code="manager.key_file")


def _wrong() -> CoreException:
    return exc.authentication("The passphrase does not open manager.key", code=WRONG_PASSPHRASE)


def _file(path: Path) -> PassphraseKeyFile:
    return PassphraseKeyFile(path, iterations=KDF.passes, lanes=KDF.lanes, memory_kib=KDF.memory)


def is_legacy(path: Path) -> bool:
    """Whether manager.key at path is in the layout before 0.25."""
    try:
        with path.open("rb") as f:
            return f.read(len(LEGACY_MAGIC)) == LEGACY_MAGIC
    except FileNotFoundError:
        return False


def create_keys(path: Path, passphrase: str, key_id: str = KEY_ID) -> dict[str, bytearray]:
    """A new key file at path, where there is none, holding a random master
    key under key_id, and its key map."""
    _file(path).create(passphrase, key_id=key_id)
    # ponytail: a second derivation, as forze's create returns no keys; setup
    # and a passphrase change alone pay it.
    return open_keys(path, passphrase)


def open_keys(path: Path, passphrase: str) -> dict[str, bytearray]:
    """The master key map in manager.key, in either layout. Every passphrase
    that doesn't open it gets the same error. The caller rate-limits attempts."""
    if not path.exists():
        raise _bad_key_file("is missing: restore it from a backup, with network.sealed")
    if is_legacy(path):
        return _open_legacy(path, passphrase)
    try:
        return _file(path).unlock(passphrase)
    except CoreException as e:
        if e.code == "core.crypto.unlock_failed":
            raise _wrong() from None
        if e.code.startswith("core.crypto.key_file"):
            raise exc.precondition(e.summary, code="manager.key_file") from None
        raise


def _open_legacy(path: Path, passphrase: str) -> dict[str, bytearray]:
    # ponytail: drop once every manager unlocked on 0.25 and the snapshots
    # from before are gone.
    st = path.stat()
    if st.st_uid != os.getuid() or st.st_mode & 0o022:
        raise _bad_key_file("must be the service user's own and not group- or world-writable")
    blob = path.read_bytes()
    try:
        _, version, kdf_id, *cost, salt, nonce = LEGACY.unpack_from(blob)
    except struct.error:
        raise _bad_key_file("is not a key file") from None
    if (version, kdf_id) != (1, 1):
        raise _bad_key_file("is not a key file this release reads")
    kdf = Kdf(*cost)
    if any(not low <= have <= high for low, have, high in zip(FLOOR, kdf, CEILING, strict=True)):
        raise _bad_key_file(f"asks for a key derivation ({kdf}) outside {FLOOR} to {CEILING}: refused")
    kek = Argon2id(salt=salt, length=32, iterations=kdf.passes, lanes=kdf.lanes, memory_cost=kdf.memory)
    try:
        raw = AESGCM(kek.derive(unicodedata.normalize("NFC", passphrase).encode())).decrypt(
            nonce, blob[LEGACY.size:], blob[:LEGACY.size])
    except InvalidTag:
        raise _wrong() from None
    return {k: bytearray(base64.b64decode(v)) for k, v in json.loads(raw).items()}


async def seal(keyring: Keyring, path: Path, network: dict) -> None:
    """Writes the network to path as one envelope, written whole."""
    write(path, await keyring.encrypt(json.dumps(network).encode(), tenant=None, aad=NETWORK_AAD))


async def unseal(keyring: Keyring, sealed: Path | bytes) -> dict:
    """The network network.sealed, or a snapshot's copy of it, holds."""
    try:
        return json.loads(await keyring.decrypt(sealed.read_bytes() if isinstance(sealed, Path) else sealed,
                                                aad=NETWORK_AAD))
    except CoreException as e:
        if not e.code.startswith("core.crypto.") or e.code == "core.crypto.locked":
            raise
        raise exc.precondition("network.sealed does not open under manager.key: restore both from one backup",
                               code="manager.network_file") from e
