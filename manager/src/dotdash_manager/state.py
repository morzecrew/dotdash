"""What the manager made and keeps beside the roster, dotdash-state.json: each
server group's keys, every device's id, the client machines' proxy passwords
and what went out. Every credential in the network is in it, so it is written
0600."""

import base64
import fcntl
import hashlib
import json
import os
import secrets
import sys
import tempfile
import uuid
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from . import Refused
from .roster import Network

# Each secret a group's servers share, as its generator in bundles/server/secrets.schema.yaml makes it.
SHARED_KEYS = {
    "reality_key": lambda: b64url(secrets.token_bytes(32)),
    "vless_seed": lambda: secrets.token_hex(64),
    "reality_short_id": lambda: secrets.token_hex(8),
    "xhttp_path": lambda: secrets.token_hex(16),
    "kcp_seed": lambda: secrets.token_hex(16),
    "subscription_key": lambda: secrets.token_hex(32),
    "relay_seed": lambda: secrets.token_hex(32),
    "hysteria2_key": lambda: secrets.token_hex(32),
    "hysteria2_seed": lambda: secrets.token_hex(32),
}


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def public_key(reality_key: str) -> str:
    """A REALITY key's public half, which tells a server that applied the
    manager's keys from one that has not."""
    private = base64.urlsafe_b64decode(reality_key + "=" * (-len(reality_key) % 4))
    return b64url(X25519PrivateKey.from_private_bytes(private).public_key().public_bytes_raw())


def xray_id(i: str) -> str:
    """An id as Xray looks it up: bytes 6 and 7, its third group, zeroed
    (ProcessUUID, Xray's proxy/vless/validator.go). Two ids equal here are one
    user to it, logged and routed as the one listed last, and the xray image
    refuses the list."""
    i = i.lower()
    return i[:14] + "0000" + i[18:]


def new_id(ids: dict[str, str]) -> str:
    """A random id that none in ids is to Xray, a device's old one included."""
    taken = {xray_id(i) for i in ids.values()}
    while xray_id(i := str(uuid.uuid4())) in taken:
        pass
    return i


def check_ids(ids: dict[str, str]) -> None:
    """Refuses two ids that are one to Xray, as a server's image would."""
    seen: dict[str, str] = {}
    for name, i in ids.items():
        if (first := seen.setdefault(xray_id(i), name)) != name:
            raise Refused(f"{first} and {name} have ids that differ only in bytes 6 and 7, which Xray ignores, so it "
                          f"would take both for one device and the xray image refuses them: renew one of them")


def hysteria2_auth(key: str, i: str) -> str:
    """A device's Hysteria2 password under a key, a group's hysteria2_key or
    a relay's own, as the xray image derives it ($hysteriaUsers and
    $gatewayClients' object forms): the first 32 hex characters of
    sha256("<key>:hysteria2:<id>"), the id lowercase."""
    return hashlib.sha256(f"{key}:hysteria2:{i.lower()}".encode()).hexdigest()[:32]


def pseudonym(seed: str, name: str) -> str:
    """What a group's lists for its relays name a device by, as its servers
    derive it (tasks/relays.sh): the first 12 hex characters of
    sha256("<relay_seed>:device:<name>"). A relay, without relay_seed, can't
    turn it back into the name."""
    return hashlib.sha256(f"{seed}:device:{name}".encode()).hexdigest()[:12]


def pseudonyms(net: Network, state: dict) -> dict[str, str]:
    """Each group's devices and canaries by what a relay counts them as in its
    facts, <pseudonym>@<group>."""
    return {f"{pseudonym(state['keys'][g.name]['relay_seed'], n)}@{g.name}": n
            for g in net.group for n in net.clients_of(g.name)}


def load(path: Path, net: Network) -> dict:
    """The state, with whatever the roster now needs and it lacks made, and
    the ids and passwords of whoever left it dropped: one taken out and added
    again gets a new id (so new links and subscription URL) or password, and
    what leaked of the old ones lets no one in. A group's keys are kept by
    its name, and kept after it leaves the roster: one renamed gets new keys,
    and its old ones are there to name it back."""
    state = json.loads(path.read_text()) if path.exists() else {}
    keys = state.setdefault("keys", {})
    # A state from before groups holds one set of keys, the servers' then:
    # the first group's now, and so its rotation's second key too.
    if net.group and "reality_key" in keys:
        keys = state["keys"] = {net.group[0].name: keys}
        if "reality_key" in state.get("rotation", {}).get("second", {}):
            state["rotation"]["second"] = {net.group[0].name: state["rotation"]["second"]}
    # The relays sent via, from before a relay's document named via always.
    state.pop("via", None)
    for g in net.group:
        for name, make in SHARED_KEYS.items():
            keys.setdefault(g.name, {}).setdefault(name, make())
    names = [n for g in net.group for n in net.clients_of(g.name)]
    ids = state["ids"] = {n: i for n, i in state.get("ids", {}).items() if n in names}
    for name in names:
        if name not in ids:
            ids[name] = new_id(ids)
    clients = {c.name for c in net.client}
    passwords = state["passwords"] = {n: p for n, p in state.get("passwords", {}).items() if n in clients}
    for name in clients:
        passwords.setdefault(name, secrets.token_urlsafe(18))
    state.setdefault("published", {})
    return state


def saved_ids(path: Path) -> dict[str, str]:
    """The ids the state on disk holds: a run before this one made them, as a
    sync does before it hands them out."""
    return json.loads(path.read_text()).get("ids", {}) if path.exists() else {}


def lock(path: Path) -> int:
    """Hold <state>.lock beside the state until the process exits: one run at
    a time reads, changes and writes the state, so a timer's sync and a rotate
    typed meanwhile can't lose each other's changes."""
    fd = os.open(path.with_name(f"{path.stem}.lock"), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print(f"waiting for another dotdash-manager run on {path}", file=sys.stderr)
        fcntl.flock(fd, fcntl.LOCK_EX)
    return fd


def save(path: Path, state: dict) -> None:
    """Written whole to a file of its own beside it (0600, as mkstemp makes
    it), synced, then moved over it: a crash leaves the old state or the new."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(state, f, indent=1, sort_keys=True)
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
