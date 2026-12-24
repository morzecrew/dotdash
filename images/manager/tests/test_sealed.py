import asyncio
import stat
import struct

import pytest
from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.sealed import FLOOR, Directory, create_keys, open_keys, seal, unseal
from forze.application.contracts.crypto import AesGcmAead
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
    return Keyring(kms=kms, aead=AesGcmAead(), directory=Directory())


def refused(code, f, *args):
    with pytest.raises(CoreException) as e:
        f(*args)
    assert e.value.code == code, e.value
    return e.value


def test_a_network_sealed_comes_back_after_a_restart(tmp_path):
    key, net = tmp_path / "manager.key", tmp_path / "network.sealed"
    keys = create_keys(key, PASS)
    assert set(keys) == {"k1"} and len(keys["k1"]) == 32 and stat.S_IMODE(key.stat().st_mode) == 0o600
    assert key.read_bytes().startswith(b"FZKF")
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
