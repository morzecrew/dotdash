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
import binascii
import functools
import json
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from forze.base.exceptions import CoreException, exc
from pydantic import BaseModel, ValidationError

from ..adapters import age, bucket
from ..adapters.sealed import unseal, write
from . import activity
from .aggregate import Aggregate, Outcome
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


def taken(name: str) -> int | None:
    """When a snapshot was taken, by its name; None, a name not a snapshot's."""
    try:
        return int(datetime.strptime(name, NAME).replace(tzinfo=UTC).timestamp())
    except ValueError:
        return None


@functools.lru_cache(maxsize=2 * KEEP)
def _reason(path: str, modified: int) -> str | None:
    try:
        return Snapshot.model_validate_json(Path(path).read_bytes()).reason
    except (OSError, ValidationError):
        return None


def reason(p: Path) -> str | None:
    """Why the snapshot kept at p was taken, as it says (Snapshot.reason);
    None, a file that isn't one this release reads. Each file read once."""
    try:
        return _reason(str(p), p.stat().st_mtime_ns)
    except OSError:
        return None


class Backups:
    def __init__(self, vault: Vault, data: Path, keep: Callable[..., str] = bucket.keep,
                 clock: Callable[[], float] = time.time):
        self.vault, self.dir, self.keep, self.clock = vault, data / "backups", keep, clock
        # How the last snapshot went, here, in the bucket and in the mirror.
        self.local: Outcome | None = None
        self.bucket: Outcome | None = None
        self.mirror: Outcome | None = None
        # Why the bucket's or the mirror's snapshots couldn't be listed (recall).
        self.unlisted: dict[str, str] = {}

    def files(self) -> list[Path]:
        """The snapshots kept here, newest first."""
        return sorted(self.dir.glob("snapshot-*.json"), reverse=True) if self.dir.is_dir() else []

    def newest(self) -> int | None:
        """When the newest snapshot kept here was taken, by its name; None, none is."""
        newest = self.files()[:1]
        return taken(newest[0].name) if newest else None

    def recall(self) -> None:
        """How the last snapshot went, where this run took none yet, from what
        is there, as a restart forgets it: the newest snapshot here, and the
        newest the bucket and the mirror list, at the time its name says. One
        found is kept as the last; one not listed says why (unlisted), and is
        listed again at the next call. Blocks while it lists."""
        if self.local is None and (files := self.files()):
            self.local = Outcome(at=taken(files[0].name) or 0, ok=True, said=f"kept {files[0].name}")
        net = self.vault.network
        a, s = net.authority, net.settings
        copies = {"bucket": (a and a.target, a and a.credentials), "mirror": (s.mirror, s.mirror_credentials)}
        for where, (target, credentials) in copies.items():
            self.unlisted.pop(where, None)
            if getattr(self, where) is not None or (where == "mirror" and not target):
                continue
            if not target:
                self.unlisted[where] = "no bucket set up yet"
                continue
            try:
                names = sorted((n for n in bucket.store(target, credentials).list() if taken(n)), reverse=True)
            except bucket.Failed as e:
                self.unlisted[where] = str(e)
                continue
            if names and getattr(self, where) is None:
                setattr(self, where, Outcome(at=taken(names[0]), ok=True, said=f"{names[0]} is the newest there"))

    def due(self, now: int) -> bool:
        """Whether the newest snapshot is a day old, or there is none."""
        newest = self.newest()
        return newest is None or now - newest >= DAY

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
        async with self.vault.changes:
            activity.add(self.vault.network.observed,
                         activity.snapshot(now, reason, self.local, self.bucket, self.mirror))
            await self.vault.save()

    async def verify(self) -> dict[str, Outcome]:
        """The newest snapshot in the bucket, and in the mirror where there is
        one, read back and opened as Restore would open it, and kept as
        Aggregate.verified: a copy that went up is known to restore. Opened
        with the master key in memory, never the recovery identity, which
        stays offline: a kit is only known to be there."""
        now, net = int(self.clock()), self.vault.network
        key = base64.b64encode(self.vault.key.read_bytes()).decode()
        targets = {"bucket": (net.authority.target, net.authority.credentials, "the bucket")} \
            if net.authority and net.authority.target else {}
        if net.settings.mirror:
            targets["mirror"] = (net.settings.mirror, net.settings.mirror_credentials, "the mirror")
        got = {where: await self.opens(now, key, *target) for where, target in targets.items()}
        async with self.vault.changes:
            net.verified = got
            if got:
                activity.add(net.observed, activity.verified(now, got))
            await self.vault.save()
        return got

    async def opens(self, now: int, key: str, target: str, credentials: str | None, where: str) -> Outcome:
        try:
            name, data = await asyncio.to_thread(bucket.newest, target, credentials, where)
        except bucket.Failed as e:
            return Outcome(at=now, ok=False, said=str(e))
        try:
            snap = Snapshot.model_validate_json(data)
        except ValidationError:
            return Outcome(at=now, ok=False, said=f"{name} in {where} is not a snapshot this release reads")
        if snap.key != key:
            return Outcome(at=now, ok=False, said=f"{name} in {where} was taken under an earlier master key, before a "
                                                  "passphrase change or the move to 0.25's key file, which opens it "
                                                  "alone: Take a snapshot, then Verify")
        try:
            restored = Aggregate.load(await unseal(self.vault.keyring, base64.b64decode(snap.network, validate=True)))
        except (CoreException, ValidationError, binascii.Error, ValueError) as e:
            return Outcome(at=now, ok=False, said=f"{name} in {where} does not open: {type(e).__name__}")
        live = ("its live network is the one publishing now" if restored.live == self.vault.network.live
                else "its live network is from before the last publish, which the next snapshot holds")
        kit = "with a recovery kit" if snap.kit else "with no recovery kit: none was set up when it was taken"
        return Outcome(at=now, ok=True, said=f"{name} in {where} opens with your passphrase; {live}; {kit}")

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
