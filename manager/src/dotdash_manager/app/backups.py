"""Snapshots of the store and the recovery kit.

A snapshot is manager.key and network.sealed as they are on disk, so it opens
with the passphrase as it was then, and with a recovery kit made to the
recovery recipient beside them: the network's JSON, age-encrypted to an
identity the operator keeps offline, which restores with no passphrase at
all. Nothing in a snapshot is readable without one or the other. One is taken
after each publish (the operator's or auto-apply's) and daily, and kept:

- locally, in backups/ in the data directory, the newest KEEP;
- in the bucket, under backups/manager/ on the target, the newest KEEP, when
  the manager's credential can write there; when it can't, the snapshot is
  kept locally all the same, and the status says why the bucket's isn't;
- in the mirror, where there is one, likewise and on its own: one that
  refuses is said, and changes nothing of the others.

Restore (the setup screen's) takes a snapshot and its passphrase, or a kit
decrypted offline (`age -d -i <identity>`, or `jq -r .kit <snapshot> | age -d
-i <identity>` for one inside a snapshot) and a new passphrase.
"""

import asyncio
import base64
import json
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from forze.base.exceptions import exc
from pydantic import BaseModel

from ..adapters import age, bucket
from ..adapters.sealed import write
from .vault import Vault

FORMAT = "dotdash-manager/snapshot/1"
# A snapshot's file name: its time, so names sort by it.
NAME = "snapshot-%Y%m%dT%H%M%SZ.json"
KEEP = 30
DAY = 86400


class Snapshot(BaseModel):
    format: Literal["dotdash-manager/snapshot/1"]
    at: int
    # publish, auto-apply, daily or asked
    reason: str
    # manager.key and network.sealed, base64.
    key: str
    network: str
    # The network's JSON, age-encrypted (armoured) to the recovery recipient.
    kit: str | None = None


class Outcome(BaseModel):
    at: int
    ok: bool
    said: str


class Backups:
    def __init__(self, vault: Vault, data: Path, keep: Callable[..., str] = bucket.keep,
                 clock: Callable[[], float] = time.time):
        self.vault, self.dir, self.keep, self.clock = vault, data / "backups", keep, clock
        # How the last snapshot went, here, in the bucket and in the mirror.
        self.local: Outcome | None = None
        self.bucket: Outcome | None = None
        self.mirror: Outcome | None = None

    def files(self) -> list[Path]:
        """The snapshots kept here, newest first."""
        return sorted(self.dir.glob("snapshot-*.json"), reverse=True) if self.dir.is_dir() else []

    def due(self, now: int) -> bool:
        """Whether the newest snapshot is a day old, or there is none."""
        newest = self.files()[:1]
        return not newest or now - datetime.strptime(newest[0].name, NAME).replace(tzinfo=UTC).timestamp() >= DAY

    async def snapshot(self, reason: str) -> None:
        """Takes one. Never raises for where it is kept: each outcome is said."""
        now = int(self.clock())
        async with self.vault.changes:
            net = self.vault.network
            key, sealed = self.vault.key.read_bytes(), self.vault.sealed.read_bytes()
            recipient, authority = net.settings.recovery, net.authority
            mirror = net.settings.mirror, net.settings.mirror_credentials
            plain = json.dumps(net.dump()).encode() if recipient else None
        kit, more = None, "" if recipient else "; no recovery kit in it: none is set up"
        if plain:
            try:
                kit = await asyncio.to_thread(age.encrypt, recipient, plain)
            except age.Failed as e:
                more = f"; no recovery kit in it: {e}"
        name = datetime.fromtimestamp(now, UTC).strftime(NAME)
        data = Snapshot(format=FORMAT, at=now, reason=reason, key=base64.b64encode(key).decode(),
                        network=base64.b64encode(sealed).decode(), kit=kit).model_dump_json().encode()
        try:
            self.dir.mkdir(mode=0o700, exist_ok=True)
            write(self.dir / name, data)
            for old in self.files()[KEEP:]:
                old.unlink()
            self.local = Outcome(at=now, ok=True, said=f"kept {name}{more}")
        except OSError as e:
            self.local = Outcome(at=now, ok=False, said=f"not kept in {self.dir}: {e.strerror}")
        if authority is None or authority.target is None:
            self.bucket = Outcome(at=now, ok=False, said="skipped: no bucket set up yet")
        else:
            self.bucket = await self.put(now, name, data, authority.target, authority.credentials, "the bucket")
        self.mirror = await self.put(now, name, data, *mirror, "the mirror") if mirror[0] else None

    async def put(self, now: int, name: str, data: bytes, target: str, credentials: str | None, where: str) -> Outcome:
        try:
            said = await asyncio.to_thread(self.keep, target, credentials, name, data, KEEP, where)
            return Outcome(at=now, ok=True, said=said)
        except bucket.Failed as e:
            return Outcome(at=now, ok=False, said=f"skipped: {e}")

    async def recovery_kit(self, recipient: str | None, generate: bool) -> tuple[str, str | None, str]:
        """A recovery kit of the network as it is now, made to recipient, or
        to a new identity's (generate), or to the one set up before; the
        recipient is kept for the next. Returns the recipient, the new
        identity (to show once and keep nowhere here) and the kit."""
        try:
            identity, recipient = await asyncio.to_thread(age.keygen) if generate else (None, recipient)
            async with self.vault.changes:
                net = self.vault.network
                recipient = recipient or net.settings.recovery
                if recipient is None:
                    raise exc.conflict("No recovery recipient yet: paste one, or have one made",
                                       code="manager.recovery_kit")
                settings = net.settings.model_copy(update={"recovery": recipient})
                made = await asyncio.to_thread(age.encrypt, recipient,
                                               json.dumps(net.model_copy(update={"settings": settings}).dump()).encode())
                if settings != net.settings:
                    net.settings = settings
                    await self.vault.save()
        except age.Failed as e:
            raise exc.validation(f"No recovery kit made: {e}", code="manager.recovery_kit") from None
        return recipient, identity, made
