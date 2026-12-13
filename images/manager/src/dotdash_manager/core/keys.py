"""The keys and ids the manager makes: the authority's signing keys, each server
group's shared keys, every device's id, the client machines' proxy passwords
and acme-dns's register token, and the rules Xray and the servers hold them to. The aggregate's copies hold them (app.aggregate.Copy),
and render reads them as a state dict of this shape (Copy.state)."""

import base64
import copy
import hashlib
import secrets
import uuid

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.mldsa import MLDSA65PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from .. import Refused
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


def signing_key() -> tuple[str, str]:
    """A new minisign secret key without a password, as `morzer state key
    generate` writes one, and its public key: made here, so it touches no
    disk. Its body is "Ed", the KDF none, "B2", a zero salt and limits, then
    the key id, the Ed25519 seed and public key, and BLAKE2b-256 over "Ed",
    the id and both halves."""
    k = Ed25519PrivateKey.generate()
    kid, sk = secrets.token_bytes(8), k.private_bytes_raw() + k.public_key().public_bytes_raw()
    raw = b"Ed\0\0B2" + bytes(48) + kid + sk + hashlib.blake2b(b"Ed" + kid + sk, digest_size=32).digest()
    key = f"untrusted comment: dotdash-manager authority signing key\n{base64.b64encode(raw).decode()}\n"
    return key, signing_public(key)


def signing_public(key: str) -> str:
    """The public key, its single base64 line, of a minisign secret key file
    without a password, which morzer signs with; Refused for anything else."""
    lines = key.strip().splitlines()
    try:
        raw = base64.b64decode(lines[-1], validate=True)
    except (IndexError, ValueError):
        raw = b""
    if len(raw) != 158 or raw[:2] != b"Ed" or raw[4:6] != b"B2":
        raise Refused("not a minisign secret key: paste the whole file, both lines")
    if raw[2:4] != b"\0\0":
        raise Refused("this minisign key has a password, and morzer signs without a prompt: make one with "
                      "`minisign -G -W` or `morzer state key generate`")
    kid, sk = raw[54:62], raw[62:126]
    if hashlib.blake2b(b"Ed" + kid + sk, digest_size=32).digest() != raw[126:] or \
            Ed25519PrivateKey.from_private_bytes(sk[:32]).public_key().public_bytes_raw() != sk[32:]:
        raise Refused("this minisign secret key is damaged: its checksum or halves don't match")
    return base64.b64encode(b"Ed" + kid + sk[32:]).decode()


def authority_pq(key: str) -> tuple[str, str]:
    """The authority's ML-DSA-65 key, as morzer 0.25 reads it beside its
    minisign key (`mldsa65-seed:<base64>`, at <key>.mldsa65), and its public
    key (`mldsa65:<base64>`), which machines pin with the minisign one as
    sync.authority. Its seed is SHA-256 over a label and the minisign key's
    Ed25519 seed: a function of the sealed key, so an authority made before
    has it from its first load. Breaking Ed25519 yields its scalar, not the
    seed the scalar is hashed from, so not this key."""
    seed = hashlib.sha256(b"dotdash-manager authority mldsa65\n"
                          + base64.b64decode(key.strip().splitlines()[-1])[62:94]).digest()
    public = MLDSA65PrivateKey.from_seed_bytes(seed).public_key().public_bytes_raw()
    return f"mldsa65-seed:{base64.b64encode(seed).decode()}\n", f"mldsa65:{base64.b64encode(public).decode()}"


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


def at_relay(seed: str, i: str) -> str:
    """A device's id at a group's relays, which their lists and its links
    through them carry and no server admits, as its servers derive it
    (tasks/relays.sh): the version 4 UUID made of the first 16 bytes of
    sha256("<relay_seed>:device-at-relay:<id>"), the id lowercase."""
    return str(uuid.UUID(bytes=hashlib.sha256(f"{seed}:device-at-relay:{i.lower()}".encode()).digest()[:16], version=4))


def pseudonyms(net: Network, state: dict) -> dict[str, str]:
    """Each group's devices (<name>@<group>) and canaries
    (canary-<name>@<group>) by what a relay counts them as in its facts,
    <pseudonym>@<group>, the pseudonym of their names in vless_clients."""
    return {f"{pseudonym(state['keys'][g.name]['relay_seed'], n)}@{g.name}": key
            for g in net.group for n, key in net.clients_of(g.name)}


def fill(net: Network, state: dict | None = None) -> dict:
    """The state, with whatever the roster now needs and it lacks made, and
    the ids and passwords of whoever left it dropped: one taken out and added
    again gets a new id (so new links and subscription URL) or password, and
    what leaked of the old ones lets no one in. A group's keys are kept by
    its name, and kept after it leaves the roster: one renamed gets new keys,
    and its old ones are there to name it back."""
    state = copy.deepcopy(state or {})
    keys = state.setdefault("keys", {})
    for g in net.group:
        for name, make in SHARED_KEYS.items():
            keys.setdefault(g.name, {}).setdefault(name, make())
    names = [key for g in net.group for _, key in net.clients_of(g.name)]
    ids = state["ids"] = {n: i for n, i in state.get("ids", {}).items() if n in names}
    for name in names:
        if name not in ids:
            ids[name] = new_id(ids)
    clients, utilities = {c.name for c in net.client}, {u.name for u in net.utility}
    passwords = state["passwords"] = {n: p for n, p in state.get("passwords", {}).items() if n in clients | utilities}
    for name in clients:
        passwords.setdefault(name, secrets.token_urlsafe(18))
    # acme-dns's register_token, which its /register takes from the manager alone.
    for name in utilities:
        passwords.setdefault(name, secrets.token_urlsafe(32))
    state.setdefault("published", {})
    return state
