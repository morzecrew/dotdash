"""Limits per source on every route that checks a secret before a session:
sign-in, unlock, recovery and tickets. A source is the client's address, or
its /64 for IPv6, which one subscriber holds whole. Behind the front
(api.app) it is the address the front names in X-Forwarded-For.

One source's failures lock that source alone, never the operator's: a
stranger's guesses can't keep anyone else out. Spreading guesses over many
addresses buys nothing either: every factor is out of reach of guessing (a
passkey; a TOTP code with the passphrase; a recovery code of 80 bits with
the passphrase; a ticket of 128 bits), and the one check of the passphrase
alone, unlock, runs one Argon2id at a time (app.vault).

The sources kept are capped, oldest dropped first, so a flood from many
addresses costs a bounded amount of memory. A dropped source gets its tries
back, which the factors make worthless.

forze's lockout counts by account, so a stranger's guesses would lock the
operator out; this moves to forze once it limits by source (forze#1043).
"""

import ipaddress
import time
from collections import OrderedDict
from collections.abc import Callable

# Sources remembered at once: about 100 bytes each.
SOURCES = 1 << 16


def source(host: str | None) -> str:
    """The source a client address counts against: itself, or its /64 for IPv6."""
    try:
        ip = ipaddress.ip_address(host or "")
    except ValueError:
        return host or "unknown"
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            return str(ip.ipv4_mapped)
        return str(ipaddress.IPv6Network((ip, 64), strict=False))
    return str(ip)


class Throttle:
    """FAILS failures from one source in a fixed window of WINDOW seconds lock
    that source until the window ends."""

    def __init__(self, fails: int, window: float, clock: Callable[[], float] = time.monotonic,
                 size: int = SOURCES) -> None:
        self.fails, self.window, self.clock, self.size = fails, window, clock, size
        self.seen: OrderedDict[str, tuple[float, int]] = OrderedDict()  # source → (window start, failures)

    def wait(self, source: str) -> float:
        """Seconds before source may try again: 0 when it may now."""
        start, failed = self.seen.get(source, (0.0, 0))
        left = start + self.window - self.clock()
        return left if failed >= self.fails and left > 0 else 0.0

    def fail(self, source: str) -> None:
        now = self.clock()
        start, failed = self.seen.pop(source, (now, 0))
        if now >= start + self.window:
            start, failed = now, 0
        self.seen[source] = (start, failed + 1)
        while len(self.seen) > self.size:
            self.seen.popitem(last=False)

    def forget(self, source: str) -> None:
        self.seen.pop(source, None)
