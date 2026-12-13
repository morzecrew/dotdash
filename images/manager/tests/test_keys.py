import base64
import hashlib
import json
import shutil
import subprocess
import uuid

import pytest
from cryptography.hazmat.primitives.asymmetric.mldsa import MLDSA65PrivateKey
from dotdash_manager import Refused
from dotdash_manager.core import keys as state
from dotdash_manager.core.roster import loads


def test_public_key_is_x25519():
    # RFC 7748 §6.1, Alice.
    private = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
    public = state.public_key(state.b64url(private))
    assert base64.urlsafe_b64decode(public + "=").hex() == "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"


def test_fill_keeps_what_it_made():
    net = loads('subscription = true\n'
                '[[group]]\nname = "g"\ndevices = ["phone"]\n[[group]]\nname = "h"\n[[client]]\nname = "home"\ndevice = "phone"\n')
    first = state.fill(net)
    assert set(first["keys"]) == {"g", "h"} and set(first["keys"]["g"]) == set(state.SHARED_KEYS)
    assert first["keys"]["g"]["relay_seed"] != first["keys"]["h"]["relay_seed"] and len(first["keys"]["g"]["relay_seed"]) == 64
    assert set(first["ids"]) == {"phone@g"} and "home" in first["passwords"]
    assert state.fill(net, first) == first


def test_one_taken_out_and_added_again_gets_a_new_id_and_password():
    head = 'subscription = true\n'
    full = loads(head + '[[group]]\nname = "g"\ndevices = ["phone", "tv"]\n[[server]]\nname = "s"\n[[relay]]\nname = "r1"\n'
                 '[[canary]]\nname = "c1"\nwatches = "r1"\n[[client]]\nname = "home"\ndevice = "phone"\n')
    first = state.fill(full)
    # A relay has no id here: each group's servers derive it.
    assert set(first["ids"]) == {"phone@g", "tv@g", "canary-c1@g"}
    gone = state.fill(loads(head + '[[group]]\nname = "g"\ndevices = ["tv"]\n'), first)
    assert set(gone["ids"]) == {"tv@g"} and gone["passwords"] == {}
    assert gone["ids"]["tv@g"] == first["ids"]["tv@g"] and gone["keys"] == first["keys"]
    back = state.fill(full, gone)
    for name in "phone@g", "canary-c1@g":
        assert back["ids"][name] != first["ids"][name]
    assert back["passwords"]["home"] != first["passwords"]["home"]


def test_ids_that_differ_only_in_bytes_6_and_7_are_one_to_xray(monkeypatch):
    from dotdash_manager import Refused
    a = "3f2c1f0e-8a4b-4c1d-9e2f-0a1b2c3d4e5f"
    a67, fresh = a[:14] + "ffff" + a[18:], "6b1d2c3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e"
    for other in a, a67, a67.upper():
        with pytest.raises(Refused, match="phone and tv have ids that differ only in bytes 6 and 7"):
            state.check_ids({"phone": a, "tv": other})
    state.check_ids({"phone": a, "tv": a[:12] + "0" + a[13:], "pc": a[:19] + "0" + a[20:]})
    # A new one is drawn again until Xray tells it from the others.
    made = iter([uuid.UUID(a67), uuid.UUID(fresh)])
    monkeypatch.setattr(state.uuid, "uuid4", lambda: next(made))
    assert state.new_id({"phone": a}) == fresh


def test_a_groups_keys_outlive_its_name():
    """One renamed gets new keys, and its old ones are kept to name it back."""
    head = ''
    st = state.fill(loads(head + '[[group]]\nname = "a"\ndevices = ["phone"]\n'))
    renamed = state.fill(loads(head + '[[group]]\nname = "c"\ndevices = ["phone"]\n'), st)
    assert renamed["keys"]["a"] == st["keys"]["a"] and renamed["keys"]["c"]["reality_key"] != st["keys"]["a"]["reality_key"]
    # Its devices are another group's: new keys, so new links anyway.
    assert set(renamed["ids"]) == {"phone@c"}


# A throwaway made for this test by `morzer state key generate` (0.19.1), which
# printed the public key beside it. It signs nothing anywhere.
MORZER_KEY = "untrusted comment: morzer morzer desired-state authority installation signing key\nRWQAAEIykOkG1sCEYWpfFBwAr5YdKQQ+0c+phVaZSJB7RW5cvY8AAAAAAAAAAAAAAAAAAAAAzXN+AdhkV6RQrNlLM9nx46bcU99Evhl2KU7FpBV8mP25xfYYaR3/NgdgLMDjOi4IsaYeTOB1qNU0NPCqAqdPSNKvCXay9NJcV6dwuDXFOsWREqdzGzGFo/sH5+HJEYM0ssYtMYJWSDA=\n"
MORZER_PUBLIC = "RWTNc34B2GRXpAdgLMDjOi4IsaYeTOB1qNU0NPCqAqdPSNKvCXay9NJc"


def test_the_authority_key_is_minisigns_as_morzer_writes_it():
    assert state.signing_public(MORZER_KEY) == MORZER_PUBLIC
    made, public = state.signing_key()
    assert state.signing_public(made) == public and public.startswith("RW") and made != state.signing_key()[0]
    raw = base64.b64decode(made.splitlines()[1])
    for bad, says in [("nope", "not a minisign secret key"),
                      (base64.b64encode(raw[:2] + b"Sc" + raw[4:]).decode(), "has a password"),
                      (base64.b64encode(raw[:-1] + bytes([raw[-1] ^ 1])).decode(), "damaged")]:
        with pytest.raises(Refused, match=says):
            state.signing_public(bad)


def test_the_authority_ml_dsa_key_is_derived_from_its_minisign_key():
    """Machines pin the public key: the same minisign key gives the same one,
    load after load and release after release."""
    seed, public = state.authority_pq(MORZER_KEY)
    assert seed == "mldsa65-seed:Yv0AOJdzNomDjySZAaxm5Wiczk6eA6o82LTyDv8AoiI=\n"
    assert public.startswith("mldsa65:") and len(base64.b64decode(public[8:])) == 1952
    assert hashlib.sha256(public.encode()).hexdigest()[:16] == "4043620fe0b1b6d8"
    assert state.authority_pq(state.signing_key()[0]) != (seed, public)


@pytest.mark.skipif(not shutil.which("morzer"), reason="morzer is not installed here")
def test_an_ml_dsa_key_reads_as_morzer_writes_and_derives_it(tmp_path):
    """morzer's own authority key and ML-DSA key: the minisign one reads here,
    and the ML-DSA seed file gives the public key morzer printed for it, so
    a seed file of authority_pq's gives morzer the public key machines pin."""
    out = subprocess.run(["morzer", "state", "key", "generate", str(tmp_path / "k"), "--json"], capture_output=True,
                         text=True, check=True).stdout
    minisign, pq = json.loads(out)["data"]["public_keys"]
    assert state.signing_public((tmp_path / "k").read_text()) == minisign
    seed = base64.b64decode((tmp_path / "k.mldsa65").read_text().strip().removeprefix("mldsa65-seed:"))
    public = MLDSA65PrivateKey.from_seed_bytes(seed).public_key().public_bytes_raw()
    assert pq == f"mldsa65:{base64.b64encode(public).decode()}"
