"""age, for the recovery kit: the network encrypted to a recipient whose
identity the operator keeps offline, the only way back from a lost passphrase;
and for the identity machines encrypt their facts to.

The age and age-keygen binaries, as the image carries them. Nothing touches a
disk: a new identity comes on age-keygen's stdout, the network goes on age's
stdin and the kit comes back on its stdout.
"""

import re
import subprocess

# An X25519 recipient: age1 and 58 bech32 characters. A plugin's (a hardware
# key's) needs its plugin beside age, which the image doesn't carry.
RECIPIENT = r"^age1[02-9ac-hj-np-z]{58}$"
TIMEOUT = 60


class Failed(Exception):
    """age didn't do it; the message says why."""


def _run(argv: list[str], data: bytes | None = None) -> str:
    try:
        r = subprocess.run(argv, input=data, capture_output=True, timeout=TIMEOUT, check=False)
    except FileNotFoundError:
        raise Failed(f"{argv[0]} is not installed here") from None
    except subprocess.TimeoutExpired:
        raise Failed(f"{argv[0]} gave no answer in {TIMEOUT} s") from None
    if r.returncode:
        raise Failed(r.stderr.decode(errors="replace").strip() or f"{argv[0]} failed")
    return r.stdout.decode()


def keygen() -> tuple[str, str]:
    """A new identity and its recipient."""
    out = _run(["age-keygen"])
    identity = next(line for line in out.splitlines() if line.startswith("AGE-SECRET-KEY-"))
    return identity, re.search(r"^# public key: (age1\S+)$", out, re.M).group(1)


def recipient(identity: str) -> str:
    """An identity's recipient, from age-keygen -y on stdin."""
    out = _run(["age-keygen", "-y"], identity.encode()).strip()
    if not re.fullmatch(RECIPIENT, out):
        raise Failed("not an age identity (AGE-SECRET-KEY-1…)")
    return out


def encrypt(recipient: str, data: bytes) -> str:
    """data encrypted to recipient, ASCII-armoured, as `age -d -i <identity>` reads it."""
    if not re.fullmatch(RECIPIENT, recipient):
        raise Failed("not an age recipient (age1…)")
    return _run(["age", "--armor", f"--recipient={recipient}"], data)
