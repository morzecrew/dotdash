"""history.db: numbers over time, beside network.sealed and sealed under the
same master key, which network.sealed, rewritten whole, can't keep.

A point is a key, a stable string, and a number, as the caller names them.
Each batch of points (one observe round) is a row (at, blob): at in clear, the
blob the points as JSON, compressed, then sealed by the vault's keyring (an
envelope under a data key the master key wraps), with its table and at as its
AAD, so no row passes for another time. Nothing in clear names a machine, an
address or a value: only when rounds ran.

- rounds: each batch, {key: number}, kept RAW seconds (7 days).
- hours: each hour's batches summed up once the hour is over, {key: [count,
  mean, median, p90, max]}, kept HOURS seconds (90 days). A round adds them,
  CATCH_UP hours at most, then drops what is past either.

series() reads rounds for a step under an hour, else hours and the rounds of
the hour under way. It reads and writes only once open(), at unlock, gave it
the keyring. A file that doesn't open there, or whose newest rows don't, is
set aside as history.db.unreadable-<time> and a new one started: never
blocking unlock. reseal() moves it under a new master key.

forze has no time series store yet; this one asks of the keyring only
encrypt and decrypt, to move there whole.
"""

import asyncio
import json
import logging
import math
import os
import sqlite3
import time
import zlib
from collections import defaultdict
from collections.abc import Callable
from pathlib import Path
from typing import NamedTuple, Protocol

from .sealed import locked

log = logging.getLogger(__name__)

HOUR = 3600
DAY = 86400
RAW = 7 * DAY
HOURS = 90 * DAY
# Hours summed up per append at most, so a round after a long gap stays short.
CATCH_UP = 24
TABLES = ("rounds", "hours")


class Cipher(Protocol):
    """What it asks of forze's Keyring."""

    async def encrypt(self, plaintext: bytes, *, tenant: None, aad: bytes) -> bytes: ...

    async def decrypt(self, blob: bytes, *, aad: bytes) -> bytes: ...


class Bucket(NamedTuple):
    """One series' points in one step from at: how many, their mean (a ratio,
    for 0 and 1), median, p90 and max."""
    at: int
    n: int
    mean: float
    p50: float
    p90: float
    max: float


def _aad(table: str, at: int) -> bytes:
    return f"dotdash-manager/history/v1/{table}/{at}".encode()


def _rank(values: list, q: float) -> float:
    """The nearest-rank q-quantile of sorted values: an observed value."""
    return values[max(0, math.ceil(q * len(values)) - 1)]


def summary(values: list) -> list:
    """[count, mean, median, p90, max] of values."""
    v = sorted(values)
    return [len(v), round(sum(v) / len(v), 3), _rank(v, 0.5), _rank(v, 0.9), v[-1]]


def merge(parts: list[list]) -> list:
    """Summaries as one. Count, mean and max are exact; the median and p90 are
    the summaries' weighted by count."""
    if len(parts) == 1:
        return parts[0]
    # ponytail: weighted quantiles, close where the parts are alike; keep a
    # histogram per key if a merged p90 ever misleads.
    n = sum(p[0] for p in parts)
    mean, p50, p90 = (round(sum(p[0] * p[i] for p in parts) / n, 3) for i in (1, 2, 3))
    return [n, mean, p50, p90, max(p[4] for p in parts)]


def buckets(rows: list[tuple[str, int, bytes]], name: Callable[[str], str | None],
            step: int) -> dict[str, list[Bucket]]:
    """Each series' buckets from opened rows (table, at, plaintext), by the
    name name gives each key (None leaves it out): the rounds' values summed
    up, then merged with the hours'."""
    names: dict[str, str | None] = {}
    raw: dict[tuple[str, int], list] = defaultdict(list)
    done: dict[tuple[str, int], list[list]] = defaultdict(list)
    for table, at, plain in rows:
        b = at - at % step
        for key, v in json.loads(zlib.decompress(plain)).items():
            if key not in names:
                names[key] = name(key)
            if (n := names[key]) is not None:
                (raw if table == "rounds" else done)[n, b].append(v)
    for k, values in raw.items():
        done[k].append(summary(values))
    out: dict[str, list[Bucket]] = defaultdict(list)
    for (n, b), parts in sorted(done.items(), key=lambda x: x[0][1]):
        out[n].append(Bucket(b, *merge(parts)))
    return dict(out)


class History:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._db: sqlite3.Connection | None = None
        self._cipher: Cipher | None = None

    def _ready(self) -> tuple[sqlite3.Connection, Cipher]:
        if self._db is None or self._cipher is None:
            raise locked()
        return self._db, self._cipher

    def _connect(self) -> sqlite3.Connection:
        # Its own, as network.sealed is: created 0600 before SQLite opens it.
        os.close(os.open(self.path, os.O_RDWR | os.O_CREAT, 0o600))
        db = sqlite3.connect(self.path)
        for table in TABLES:
            db.execute(f"CREATE TABLE IF NOT EXISTS {table} (at INTEGER PRIMARY KEY, blob BLOB NOT NULL)")
        db.commit()
        return db

    def _set_aside(self, why: object) -> None:
        """The file renamed and a new one started. Never raises: where even
        that fails, nothing is kept until the next unlock."""
        aside = self.path.with_name(f"{self.path.name}.unreadable-{int(time.time())}")
        log.warning("history: %s does not open (%s): set aside as %s, starting anew", self.path.name, why, aside.name)
        try:
            if self._db is not None:
                self._db.close()
            if self.path.exists():
                self.path.replace(aside)
            self.path.with_name(f"{self.path.name}-journal").unlink(missing_ok=True)
            self._db = self._connect()
        except Exception:
            log.exception("history: no %s: nothing is kept until the next unlock", self.path.name)
            self._db = None

    async def _seal(self, table: str, at: int, data: dict) -> bytes:
        plain = zlib.compress(json.dumps(data, separators=(",", ":")).encode())
        return await self._cipher.encrypt(plain, tenant=None, aad=_aad(table, at))

    async def open(self, cipher: Cipher) -> None:
        """At unlock: the file under cipher, or a new one where it doesn't
        open. Never raises for the file."""
        self._cipher = cipher
        try:
            self._db = self._connect()
            if (ok := self._db.execute("PRAGMA quick_check").fetchone()[0]) != "ok":
                raise sqlite3.DatabaseError(ok)
            for table in TABLES:
                for at, blob in self._db.execute(f"SELECT at, blob FROM {table} ORDER BY at DESC LIMIT 1"):
                    await cipher.decrypt(blob, aad=_aad(table, at))
        except Exception as e:  # not a database, damaged, or sealed under another key
            self._set_aside(e)

    async def append(self, at: int, points: dict[str, float]) -> None:
        """One round's points at at, then the hours over summed up and what is
        past its retention dropped."""
        db, _ = self._ready()
        blob = await self._seal("rounds", at, points)
        with db:
            db.execute("INSERT OR REPLACE INTO rounds VALUES (?, ?)", (at, blob))
        await self.prune(at)

    async def prune(self, now: int) -> None:
        db, cipher = self._ready()
        last = db.execute("SELECT max(at) FROM hours").fetchone()[0]
        todo = db.execute("SELECT DISTINCT at - at % ? FROM rounds WHERE at >= ? AND at < ? ORDER BY 1 LIMIT ?",
                          (HOUR, -1 if last is None else last + HOUR, now - now % HOUR, CATCH_UP)).fetchall()
        for (h,) in todo:
            values: dict[str, list] = defaultdict(list)
            for at, blob in db.execute("SELECT at, blob FROM rounds WHERE at >= ? AND at < ?", (h, h + HOUR)).fetchall():
                for k, v in json.loads(zlib.decompress(await cipher.decrypt(blob, aad=_aad("rounds", at)))).items():
                    values[k].append(v)
            blob = await self._seal("hours", h, {k: summary(v) for k, v in values.items()})
            with db:
                db.execute("INSERT OR REPLACE INTO hours VALUES (?, ?)", (h, blob))
        with db:
            db.execute("DELETE FROM rounds WHERE at < ?", (now - RAW,))
            db.execute("DELETE FROM hours WHERE at < ?", (now - HOURS,))

    async def series(self, name: Callable[[str], str | None], start: int, end: int,
                     step: int) -> dict[str, list[Bucket]]:
        """Each series' buckets of step seconds in [start, end), aligned to
        multiples of step, by the name name gives each key; the keys it gives
        None are left out."""
        db, cipher = self._ready()
        last = db.execute("SELECT max(at) FROM hours").fetchone()[0]
        rolled = 0 if last is None or step < HOUR else last + HOUR
        rows = [("hours", at, blob) for at, blob in
                db.execute("SELECT at, blob FROM hours WHERE at >= ? AND at < ?", (start, min(end, rolled)))]
        rows += [("rounds", at, blob) for at, blob in
                 db.execute("SELECT at, blob FROM rounds WHERE at >= ? AND at < ?", (max(start, rolled), end))]
        opened = [(t, at, await cipher.decrypt(blob, aad=_aad(t, at))) for t, at, blob in rows]
        return await asyncio.to_thread(buckets, opened, name, step)

    async def reseal(self, cipher: Cipher) -> None:
        """Every row under cipher, at a passphrase change, in one transaction;
        where that fails, the file is set aside, as unlock would find it.
        Never raises: manager.key is new already, and the caller exits next."""
        if self._db is None or self._cipher is None:
            return
        db, old = self._db, self._cipher
        try:
            with db:
                for table in TABLES:
                    for at, blob in db.execute(f"SELECT at, blob FROM {table}").fetchall():
                        aad = _aad(table, at)
                        db.execute(f"UPDATE {table} SET blob = ? WHERE at = ?",
                                   (await cipher.encrypt(await old.decrypt(blob, aad=aad), tenant=None, aad=aad), at))
        except Exception as e:
            self._set_aside(e)
        self._cipher = cipher
