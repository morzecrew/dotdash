"""history.db: numbers over time, beside network.sealed and sealed under the
same master key, which network.sealed, rewritten whole, can't keep. forze's
series store, in its SQLite file.

A point is a key, a stable string, and a number, as the caller names them; a
round is one observe round's points. Each row is sealed by the keyring, with
its series, tier and second as AAD, so no row passes for another time. Nothing
in clear names a machine, an address or a value: only when rounds ran.

forze keeps the rounds RAW seconds (7 days) and each hour's summary (count,
mean and max exact, median and p90 within 5%) HOURS seconds (90 days). A read
by the hour takes the hours summed up and the rounds of the hour under way.
A file that doesn't open under the keys unlock gave, or is damaged, is set
aside as history.db.unreadable-<time>-<random> and a new one started, never
blocking unlock. reencrypt() seals every row under the keyring's current key,
in a re-key's overlap (app.vault).

It reads and writes only once open(), at unlock, gave it the keyring.
"""

import logging
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import NamedTuple

from forze.application.contracts.crypto import LockableKeyManagementPort
from forze.application.contracts.series import SeriesSpec
from forze.application.integrations.crypto import Keyring
from forze.application.integrations.series import SeriesEngine
from forze.base.exceptions import CoreException
from forze_sqlite import SqliteClient, SqliteSeriesFile

from .sealed import locked

log = logging.getLogger(__name__)

HOUR = 3600
DAY = 86400
# forze's defaults: rounds 7 days, an hourly tier 90 days, median and p90.
SPEC = SeriesSpec(name="history")
RAW = int(SPEC.raw_keep.total_seconds())
HOURS = int(SPEC.rollups[-1].keep.total_seconds())


class Bucket(NamedTuple):
    """One series' points in one step from at: how many, their mean (a ratio,
    for 0 and 1), median, p90 and max."""
    at: int
    n: int
    mean: float
    p50: float
    p90: float
    max: float


def _at(seconds: int) -> datetime:
    return datetime.fromtimestamp(seconds, UTC)


class History:
    def __init__(self, data: Path) -> None:
        self.client = SqliteClient(directory=data)
        self._engine: SeriesEngine | None = None

    def _ready(self) -> SeriesEngine:
        if self._engine is None:
            raise locked()
        return self._engine

    async def open(self, keyring: Keyring) -> None:
        """At unlock. forze opens the file at the first call, and sets it aside
        there if it doesn't open, except one sealed under a key the directory
        doesn't name, which it refuses at every call. A passphrase change cut
        short leaves such a file, and its key is gone: set aside here."""
        rows = self.client.store(SPEC.name, SqliteSeriesFile, lambda path: SqliteSeriesFile(client=self.client, path=path))
        lockable = keyring.kms if isinstance(keyring.kms, LockableKeyManagementPort) else None
        self._engine = SeriesEngine(spec=SPEC, rows=rows, cipher=keyring, lockable=lockable)
        with suppress(CoreException):  # it comes back at the next call: nothing here blocks unlock
            try:
                await self.series(lambda key: None, 0, HOUR, HOUR)
            except CoreException as e:
                if e.code == "core.crypto.key_id_unauthorized":
                    log.warning("history: sealed under a key that is gone: set aside")
                    await rows.set_aside(e.code)

    async def append(self, at: int, points: dict[str, float]) -> None:
        """One round's points at at; forze then sums up the hours over and
        drops what is past its retention."""
        await self._ready().append(_at(at), points)

    async def series(self, name: Callable[[str], str | None], start: int, end: int,
                     step: int) -> dict[str, list[Bucket]]:
        """Each series' buckets of step seconds in [start, end), aligned to
        multiples of step (end up to one), by the name name gives each key;
        the keys it gives None are left out."""
        end = -(-end // step) * step
        got = await self._ready().range(name, _at(start - start % step), _at(end), timedelta(seconds=step))
        return {n: [Bucket(int(b.at.timestamp()), b.n, round(b.mean, 3), b.quantiles[0.5], b.quantiles[0.9], b.max)
                    for b in bs] for n, bs in got.items()}

    async def reencrypt(self) -> None:
        """Every row under the keyring's current key. Never raises: a row that
        doesn't open is set aside by forze, and a failure leaves the file to be
        set aside at the next unlock."""
        if self._engine is None:
            return
        try:
            report = await self._engine.reencrypt()
        except Exception:
            log.exception("history: not sealed again: the next unlock sets it aside")
            return
        if report.quarantined:
            log.warning("history: %d rows did not open and were set aside", report.quarantined)
