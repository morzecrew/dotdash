import asyncio
import base64
import json
import os
import stat
import struct

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.sealed import FLOOR, LEGACY, Kdf, create_keys, is_legacy, open_keys, seal, unseal
from dotdash_manager.app.aggregate import Aggregate
from dotdash_manager.app.vault import Vault
from forze.application.contracts.crypto import AesGcmAead, KeyRef, StaticKeyDirectory
from forze.application.integrations.crypto import Keyring
from forze.base.exceptions import CoreException
from forze_kms.local import LockableKeyManagement

PASS = "correct horse battery staple"
# forze's header: magic, version, KDF id, iterations, lanes, memory KiB, salt, nonce.
HEADER = struct.Struct(">4sBBIII16s12s")


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", FLOOR)


def keyring(keys=None, kms=None) -> Keyring:
    kms = kms or LockableKeyManagement()
    if keys is not None:
        kms.unlock(keys)
    return Keyring(kms=kms, aead=AesGcmAead(), directory=StaticKeyDirectory(KeyRef(key_id="k1")))


def refused(code, f, *args):
    with pytest.raises(CoreException) as e:
        f(*args)
    assert e.value.code == code, e.value
    return e.value


def legacy(path, keys, passphrase=PASS, kdf=FLOOR) -> None:
    """manager.key as releases before 0.25 wrote it."""
    salt, nonce = os.urandom(16), os.urandom(12)
    header = LEGACY.pack(b"DDMK", 1, 1, *kdf, salt, nonce)
    kek = Argon2id(salt=salt, length=32, iterations=kdf.passes, lanes=kdf.lanes, memory_cost=kdf.memory)
    payload = json.dumps({k: base64.b64encode(v).decode() for k, v in keys.items()}).encode()
    path.write_bytes(header + AESGCM(kek.derive(passphrase.encode())).encrypt(nonce, payload, header))
    path.chmod(0o600)


def test_a_network_sealed_comes_back_after_a_restart(tmp_path):
    key, net = tmp_path / "manager.key", tmp_path / "network.sealed"
    keys = create_keys(key, PASS)
    assert set(keys) == {"k1"} and len(keys["k1"]) == 32 and stat.S_IMODE(key.stat().st_mode) == 0o600
    assert key.read_bytes().startswith(b"FZKF") and not is_legacy(key)
    asyncio.run(seal(keyring(dict(keys)), net, {"groups": {"g": {"reality_key": "secret"}}}))
    assert b"secret" not in net.read_bytes() and b"k1" not in key.read_bytes()[HEADER.size:]
    # A restart: a new keyring, unlocked from the file alone.
    again = open_keys(key, PASS)
    assert again == keys and asyncio.run(unseal(keyring(again), net)) == {"groups": {"g": {"reality_key": "secret"}}}
    assert sorted(p.name for p in tmp_path.iterdir()) == ["manager.key", "network.sealed"], "nothing left beside them"


def test_nothing_seals_or_opens_until_unlocked(tmp_path):
    refused("core.crypto.locked", asyncio.run, seal(keyring(), tmp_path / "network.sealed", {}))
    keys = create_keys(tmp_path / "manager.key", PASS)
    asyncio.run(seal(keyring(keys), tmp_path / "network.sealed", {}))
    # Locked, not "does not open": the unlock screen, not a restore.
    refused("core.crypto.locked", asyncio.run, unseal(keyring(), tmp_path / "network.sealed"))


def test_a_wrong_passphrase_or_a_changed_byte_get_the_one_error(tmp_path):
    key = tmp_path / "manager.key"
    create_keys(key, PASS)
    good = key.read_bytes()
    refused("manager.passphrase", open_keys, key, PASS + " ")
    # A byte of the salt (header, so AAD), then of the sealed keys.
    for at in HEADER.size - 20, len(good) - 1:
        key.write_bytes(good[:at] + bytes([good[at] ^ 1]) + good[at + 1:])
        refused("manager.passphrase", open_keys, key, PASS)


def test_a_key_file_asking_for_less_than_the_floor_is_refused(tmp_path):
    key = tmp_path / "manager.key"
    create_keys(key, PASS)
    good = key.read_bytes()
    magic, version, kdf_id, passes, lanes, memory, salt, nonce = HEADER.unpack_from(good)
    # Edited down: refused as such, not as a wrong passphrase, so before any derivation.
    for cost in (passes, lanes, memory // 4), (1, lanes, memory), (passes, 1, memory):
        key.write_bytes(HEADER.pack(magic, version, kdf_id, *cost, salt, nonce) + good[HEADER.size:])
        refused("manager.key_file", open_keys, key, PASS)


def test_a_key_file_others_can_write_or_that_is_missing_is_refused(tmp_path):
    key = tmp_path / "manager.key"
    refused("manager.key_file", open_keys, key, PASS)
    create_keys(key, PASS)
    key.chmod(0o620)
    refused("manager.key_file", open_keys, key, PASS)
    key.chmod(0o600)
    key.write_bytes(b"DDMK")
    refused("manager.key_file", open_keys, key, PASS)


def test_a_changed_network_sealed_is_refused(tmp_path):
    keys, net = create_keys(tmp_path / "manager.key", PASS), tmp_path / "network.sealed"
    asyncio.run(seal(keyring(dict(keys)), net, {}))
    blob = net.read_bytes()
    net.write_bytes(blob[:-1] + bytes([blob[-1] ^ 1]))
    refused("manager.network_file", asyncio.run, unseal(keyring(keys), net))


def test_a_key_file_from_before_0_25_still_opens(tmp_path):
    key, keys = tmp_path / "manager.key", {"k1": os.urandom(32)}
    legacy(key, keys)
    assert is_legacy(key) and open_keys(key, PASS) == keys
    refused("manager.passphrase", open_keys, key, PASS + " ")
    legacy(key, keys, kdf=Kdf(8 * 1024, 1, 1))  # sealed for real, the passphrase would open it
    refused("manager.key_file", open_keys, key, PASS)
    # A header asking for 64 GiB: refused before deriving.
    key.write_bytes(LEGACY.pack(b"DDMK", 1, 1, 64 << 20, 3, 4, bytes(16), bytes(12)) + bytes(64))
    refused("manager.key_file", open_keys, key, PASS)


def test_an_unlock_moves_a_key_file_from_before_0_25_to_a_new_key_in_forzes(tmp_path):
    key, net, keys = tmp_path / "manager.key", tmp_path / "network.sealed", {"k1": os.urandom(32)}
    legacy(key, keys)
    asyncio.run(seal(keyring(dict(keys)), net, network := Aggregate().dump()))
    old = key.read_bytes(), net.read_bytes()

    async def unlock(passphrase):
        kms = LockableKeyManagement()
        v = Vault(tmp_path, kms)
        await v.unlock(passphrase, keyring(kms=kms))
        await v.save()  # sealed after: under the new key

    asyncio.run(unlock(PASS))
    assert not is_legacy(key) and open_keys(key, PASS) != keys
    assert sorted(p.name for p in tmp_path.iterdir()) == ["history.db", "manager.key", "network.sealed"]
    # The old key opens nothing sealed after; the new one opens it at the next start.
    refused("manager.network_file", asyncio.run, unseal(keyring(dict(keys)), net))
    assert asyncio.run(unseal(keyring(open_keys(key, PASS)), net)) == network
    asyncio.run(unlock(PASS))
    # A snapshot from before restores, and moves the same way.
    for p in tmp_path.iterdir():
        p.unlink()

    async def restore():
        kms = LockableKeyManagement()
        v = Vault(tmp_path, kms)
        await v.restore(v.code, PASS, keyring(kms=kms), base64.b64encode(old[0]).decode(),
                        base64.b64encode(old[1]).decode())

    asyncio.run(restore())
    assert not is_legacy(key)
    assert asyncio.run(unseal(keyring(open_keys(key, PASS)), net)) == network
