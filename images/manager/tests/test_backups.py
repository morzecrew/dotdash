import asyncio
import base64
import json
import os
import re
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from dotdash_manager.adapters import age, bucket, sealed
from dotdash_manager.adapters.age import RECIPIENT
from dotdash_manager.adapters.bucket import sign
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app import backups as backups_module
from dotdash_manager.app.aggregate import Aggregate, Copy
from dotdash_manager.app.backups import Backups, Snapshot
from dotdash_manager.app.vault import Vault, load
from dotdash_manager.core.roster import loads
from forze.base.exceptions import CoreException
from forze_kms.local import LockableKeyManagement
from test_observe import PASS, ROSTER, keyring

E = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
AGE = shutil.which("age") and shutil.which("age-keygen")
# CI installs age: a test that needs it must run there.
needs_age = pytest.mark.skipif(not AGE and not os.environ.get("CI"), reason="age is not installed here")


@pytest.fixture(autouse=True)
def floor_kdf(monkeypatch):
    monkeypatch.setattr(sealed, "KDF", sealed.FLOOR)


def test_requests_are_signed_as_aws_documents_signature_version_4():
    # docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html: GET Object, and ListObjects.
    k, s, d = "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "20130524T000000Z"
    got = sign("GET", "examplebucket.s3.amazonaws.com", "/test.txt", {},
               {"Range": "bytes=0-9", "x-amz-content-sha256": E, "x-amz-date": d}, E, k, s, "us-east-1", d)
    assert got == ("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,"
                   "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,"
                   "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41")
    got = sign("GET", "examplebucket.s3.amazonaws.com", "/", {"max-keys": "2", "prefix": "J"},
               {"x-amz-content-sha256": E, "x-amz-date": d}, E, k, s, "us-east-1", d)
    assert got.endswith("Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7")


def test_s3_is_addressed_as_morzers_client_addresses_it():
    creds = {"access_key_id": "a", "secret_access_key": "s"}
    aws = bucket.store("s3://b/net", "access_key_id: a\nsecret_access_key: s\n")
    assert (aws.scheme, aws.host, aws.root, aws.prefix) == ("https", "b.s3.amazonaws.com", "", "net/backups/manager/")
    assert bucket.S3("b", "", {**creds, "region": "eu-west-1"}).host == "b.s3.eu-west-1.amazonaws.com"
    other = bucket.S3("b", "/", {**creds, "endpoint": "http://minio.example:9000"})
    assert (other.scheme, other.host, other.root, other.prefix) == ("http", "minio.example:9000", "/b", "backups/manager/")
    for creds, why in (("", "no access_key_id"), ("[1]", "not a credential document"), (":", "not a credential")):
        with pytest.raises(bucket.Failed, match=why):
            bucket.store("s3://b", creds)
    with pytest.raises(bucket.Failed, match="ssh:// target takes no manager snapshots"):
        bucket.store("ssh://u@h/x", None)


class Store(BaseHTTPRequestHandler):
    """An object store at /bucket/..., which refuses PUT while refuse is set."""
    objects: dict[str, bytes] = {}
    refuse = ""

    def log_message(self, *a):
        pass

    def answer(self, status: int, body: bytes = b""):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_PUT(self):
        assert self.headers["Authorization"].startswith("AWS4-HMAC-SHA256 Credential=AK/")
        data = self.rfile.read(int(self.headers["Content-Length"]))
        if self.refuse:
            return self.answer(403, f"<Error><Code>{self.refuse}</Code></Error>".encode())
        self.objects[self.path] = data
        self.answer(200)

    def do_GET(self):
        prefix = "/bucket/" + re.search(r"prefix=([^&]+)", self.path).group(1).replace("%2F", "/")
        keys = "".join(f"<Key>{k[len('/bucket/'):]}</Key>" for k in self.objects if k.startswith(prefix))
        self.answer(200, f"<ListBucketResult>{keys}</ListBucketResult>".encode())

    def do_DELETE(self):
        self.objects.pop(self.path, None)
        self.answer(204)


def test_snapshots_go_to_an_object_store_the_newest_kept_or_say_why_not(monkeypatch):
    monkeypatch.setenv("no_proxy", "*")
    server = ThreadingHTTPServer(("127.0.0.1", 0), Store)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    creds = f"access_key_id: AK\nsecret_access_key: SK\nendpoint: http://127.0.0.1:{server.server_port}\n"
    try:
        Store.objects = {"/bucket/net/backups/manager/notes.txt": b"x"}
        for i in range(4):
            said = bucket.keep("s3://bucket/net", creds, f"snapshot-2026113{i}T000000Z.json", b"%d" % i, 2)
        assert said == "kept snapshot-20261133T000000Z.json in the bucket"
        assert sorted(Store.objects) == ["/bucket/net/backups/manager/notes.txt",
                                         "/bucket/net/backups/manager/snapshot-20261132T000000Z.json",
                                         "/bucket/net/backups/manager/snapshot-20261133T000000Z.json"]
        Store.refuse = "AccessDenied"
        with pytest.raises(bucket.Failed, match=r"under backups/manager/: PUT refused: AccessDenied \(HTTP 403\)"):
            bucket.keep("s3://bucket/net", creds, "snapshot-x.json", b"x", 2)
    finally:
        Store.refuse = ""
        server.shutdown()


def setup_vault(path, net: Aggregate) -> Vault:
    async def main():
        kms = LockableKeyManagement()
        v = Vault(path, kms)
        await v.setup(v.code, PASS, keyring(kms), net)
        return v
    return asyncio.run(main())


def network(target: str) -> Aggregate:
    return Aggregate(authority=Authority(target=target, key="RWsecret", identity="AGE-SECRET-KEY-1X"),
                     live=Copy(roster=loads(ROSTER)), revision=7)


def test_a_snapshot_is_kept_here_and_in_the_bucket_the_newest_of_each(tmp_path, monkeypatch):
    monkeypatch.setattr(backups_module, "KEEP", 2)
    (tmp_path / "data").mkdir()
    v = setup_vault(tmp_path / "data", network(f"file://{tmp_path}/bucket"))
    now = [1_800_000_000]
    b = Backups(v, tmp_path / "data", clock=lambda: now[0])
    assert b.due(now[0])
    for _ in range(3):
        now[0] += 60
        sealed = v.sealed.read_bytes()
        asyncio.run(b.snapshot("asked"))
    names = [f.name for f in b.files()]
    assert names == ["snapshot-20270115T080300Z.json", "snapshot-20270115T080200Z.json"]
    assert sorted(p.name for p in (tmp_path / "bucket/backups/manager").iterdir()) == sorted(names)
    assert b.local.said == f"kept {names[0]}; no recovery kit in it: none is set up"
    assert b.bucket.said == f"kept {names[0]} in the bucket" and not b.due(now[0])
    snap = Snapshot.model_validate_json(b.files()[0].read_text())
    # As they were on disk, before its line in the activity log was kept.
    assert base64.b64decode(snap.key) == v.key.read_bytes() and base64.b64decode(snap.network) == sealed
    assert [(a.kind, a.what, a.outcome) for a in v.network.observed.activity] == [("snapshot", "asked", "ok")] * 3
    text = b.files()[0].read_text()
    assert "RWsecret" not in text and "file://" not in text, "nothing readable without the passphrase"


def test_after_a_restart_here_and_the_bucket_say_their_newest_snapshot_or_why_not(tmp_path):
    """A restart forgets how the last snapshot went: what is there stands in,
    and the checks say unknown only for a copy that can't be listed."""
    from dotdash_manager.app.checks import checks

    (tmp_path / "data").mkdir()
    v = setup_vault(tmp_path / "data", network(f"file://{tmp_path}/bucket"))
    asyncio.run(Backups(v, tmp_path / "data", clock=lambda: 1_800_000_000).snapshot("asked"))
    name = "snapshot-20270115T080000Z.json"
    v.network.settings = v.network.settings.model_copy(update={"mirror": "s3://mirror"})
    b = Backups(v, tmp_path / "data", clock=lambda: 1_800_000_000)
    assert (b.local, b.bucket, b.mirror) == (None, None, None)
    b.recall()
    assert (b.local.at, b.local.ok, b.local.said) == (1_800_000_000, True, f"kept {name}")
    assert (b.bucket.at, b.bucket.ok, b.bucket.said) == (1_800_000_000, True, f"{name} is the newest there")
    assert b.mirror is None and "access_key_id" in b.unlisted["mirror"], "the mirror has no credential"
    got = {c.key: c for c in checks(v.network, b.local, b.bucket, b.mirror, b.newest(), None, 1_800_003_600,
                                    b.unlisted)}
    assert (got["bucket"].state, got["bucket"].at) == ("pass", 1_800_000_000)
    assert got["mirror"].state == "unknown" and got["mirror"].said.startswith("The mirror can't be listed: ")
    # An empty bucket is listed: no snapshot there, a warning.
    for f in (tmp_path / "bucket/backups/manager").iterdir():
        f.unlink()
    b.bucket = None
    b.recall()
    assert b.bucket is None and "bucket" not in b.unlisted
    got = {c.key: c for c in checks(v.network, b.local, b.bucket, b.mirror, b.newest(), None, 1_800_003_600,
                                    b.unlisted)}
    assert (got["bucket"].state, got["bucket"].said) == ("warning", "No snapshot in the bucket")


def test_a_bucket_that_refuses_skips_and_says_so_while_here_keeps_it(tmp_path):
    v = setup_vault(tmp_path, network("s3://bucket"))

    def refuse(*a):
        raise bucket.Failed("not kept in the bucket under backups/manager/: PUT refused: AccessDenied (HTTP 403)")
    b = Backups(v, tmp_path, keep=refuse)
    asyncio.run(b.snapshot("asked"))
    assert b.local.ok and not b.bucket.ok and b.bucket.said.startswith("skipped: not kept in the bucket")
    v.network.authority = None
    asyncio.run(b.snapshot("asked"))
    assert b.bucket.said == "skipped: no bucket set up yet"


def test_a_snapshot_goes_to_the_mirror_too_whose_refusal_is_said_alone(tmp_path):
    v = setup_vault(tmp_path, network(f"file://{tmp_path}/bucket"))
    net = v.network
    net.settings = net.settings.model_copy(update={"mirror": f"file://{tmp_path}/mirror"})
    b = Backups(v, tmp_path)
    asyncio.run(b.snapshot("asked"))
    name = b.files()[0].name
    assert (tmp_path / "mirror/backups/manager" / name).is_file() and (tmp_path / "bucket/backups/manager" / name).is_file()
    assert (b.bucket.said, b.mirror.said) == (f"kept {name} in the bucket", f"kept {name} in the mirror")

    def keep(target, credentials, name, data, count, where):
        if where == "the mirror":
            raise bucket.Failed("not kept in the mirror under backups/manager/: PUT refused: AccessDenied (HTTP 403)")
        return "kept"
    b.keep = keep
    asyncio.run(b.snapshot("asked"))
    assert b.local.ok and b.bucket.ok and not b.mirror.ok and b.mirror.said.startswith("skipped: not kept in the mirror")
    net.settings = net.settings.model_copy(update={"mirror": None})
    asyncio.run(b.snapshot("asked"))
    assert b.mirror is None


def test_verify_reads_back_each_copys_newest_snapshot_and_opens_it(tmp_path):
    """The bucket's and the mirror's newest, opened as Restore opens one and
    kept: one that went up is known to restore; a corrupt or missing one, or
    one under an earlier passphrase, says so, each copy on its own."""
    (tmp_path / "data").mkdir()
    v = setup_vault(tmp_path / "data", network(f"file://{tmp_path}/bucket"))
    net = v.network
    net.settings = net.settings.model_copy(update={"mirror": f"file://{tmp_path}/mirror"})
    now = [1_800_000_000]
    b = Backups(v, tmp_path / "data", clock=lambda: now[0])
    got = asyncio.run(b.verify())
    assert not got["bucket"].ok and got["bucket"].said == "not read from the bucket: no snapshot under backups/manager/"
    asyncio.run(b.snapshot("asked"))
    name = b.files()[0].name
    got = asyncio.run(b.verify())
    assert got["bucket"].ok and got["mirror"].ok and v.network.verified == got
    assert got["bucket"].said == f"{name} in the bucket opens with your passphrase; it has no recovery kit"
    net.live = net.live.model_copy(update={"roster": loads(ROSTER + '[[relay]]\nname = "r9"\n')})
    assert "from before the last publish" in asyncio.run(b.verify())["bucket"].said
    # A corrupt copy in the mirror, an earlier passphrase's in the bucket.
    (tmp_path / "mirror/backups/manager" / name).write_text("{}")
    snap = Snapshot.model_validate_json(b.files()[0].read_text())
    now[0] += 60
    other = snap.model_copy(update={"key": base64.b64encode(b"another manager.key").decode()})
    (tmp_path / "bucket/backups/manager/snapshot-20990101T000000Z.json").write_text(other.model_dump_json())
    got = asyncio.run(b.verify())
    assert got["mirror"].said == f"{name} in the mirror is not a snapshot this release reads"
    assert "taken under an earlier master key" in got["bucket"].said and not got["bucket"].ok
    broken = snap.model_copy(update={"network": base64.b64encode(b"x" * 64).decode()})
    (tmp_path / "bucket/backups/manager/snapshot-20990101T000000Z.json").write_text(broken.model_dump_json())
    assert asyncio.run(b.verify())["bucket"].said.endswith("does not open: CoreException")
    net.settings = net.settings.model_copy(update={"mirror": None})
    assert set(asyncio.run(b.verify())) == {"bucket"}, "a mirror gone drops its outcome"


def restore(path, passphrase: str, snap: Snapshot) -> Vault:
    async def main():
        kms = LockableKeyManagement()
        v = Vault(path, kms)
        await v.restore(v.code, passphrase, keyring(kms), snap.key, snap.network)
        return v
    return asyncio.run(main())


def before_its_line(net: Aggregate) -> Aggregate:
    """The network a snapshot holds: as it was before the snapshot's line in the activity log."""
    out = net.model_copy(deep=True)
    out.observed.activity = out.observed.activity[:-1]
    return out


def test_a_snapshot_restores_with_its_passphrase_and_nothing_else(tmp_path):
    (tmp_path / "a").mkdir()
    v = setup_vault(tmp_path / "a", network("file:///t"))
    b = Backups(v, tmp_path / "a", keep=lambda *a: "kept")
    asyncio.run(b.snapshot("publish"))
    snap = Snapshot.model_validate_json(b.files()[0].read_text())

    (tmp_path / "b").mkdir()
    with pytest.raises(CoreException) as e:
        restore(tmp_path / "b", PASS + "!", snap)
    assert e.value.code == "manager.passphrase" and not list((tmp_path / "b").iterdir()), "nothing kept"
    with pytest.raises(CoreException) as e:
        restore(tmp_path / "b", PASS, snap.model_copy(update={"key": "not base64!"}))
    assert e.value.code == "manager.snapshot"
    back = restore(tmp_path / "b", PASS, snap)
    assert back.state == "unlocked" and back.network == before_its_line(v.network)
    with pytest.raises(CoreException) as e:
        restore(tmp_path / "b", PASS, snap)
    assert e.value.code == "manager.set_up", "a set-up manager restores nothing over itself"


@needs_age
def test_a_recovery_kit_opens_with_its_identity_alone_and_restores(tmp_path):
    (tmp_path / "a").mkdir()
    v = setup_vault(tmp_path / "a", network("file:///t"))
    b = Backups(v, tmp_path / "a", keep=lambda *a: "kept")
    with pytest.raises(CoreException) as e:
        asyncio.run(b.recovery_kit(None, False))
    assert e.value.code == "manager.recovery_kit", "none to reuse yet"
    with pytest.raises(CoreException) as e:
        asyncio.run(b.recovery_kit("age1" + "q" * 58, False))
    assert e.value.code == "manager.recovery_kit" and v.network.settings.recovery is None, "age refuses it: not kept"

    recipient, identity, kit = asyncio.run(b.recovery_kit(None, True))
    assert identity.startswith("AGE-SECRET-KEY-PQ-1") and kit.startswith("-----BEGIN AGE ENCRYPTED FILE-----")
    assert re.fullmatch(RECIPIENT, recipient) and recipient.startswith("age1pq1"), "a hybrid one, ML-KEM-768 and X25519"
    assert age.recipient(identity) == recipient
    assert v.network.settings.recovery == recipient and identity not in v.sealed.read_bytes().decode(errors="replace")
    key = tmp_path / "identity.txt"
    key.write_text(identity + "\n")

    def opened(armoured: str) -> dict:
        return json.loads(subprocess.run(["age", "-d", "-i", key], input=armoured.encode(), capture_output=True,
                                         check=True).stdout)

    assert opened(kit) == v.network.dump()
    again = asyncio.run(b.recovery_kit(None, False))
    assert again[:2] == (recipient, None), "the same recipient again, no identity shown"
    # Every snapshot carries one, of the network as it was then.
    asyncio.run(b.snapshot("daily"))
    inside = Snapshot.model_validate_json(b.files()[0].read_text()).kit
    assert opened(inside) == before_its_line(v.network).dump()

    async def from_kit():
        kms = LockableKeyManagement()
        w = Vault(tmp_path / "b", kms)
        await w.setup(w.code, "a brand new passphrase", keyring(kms), load(opened(kit)))
        return w
    (tmp_path / "b").mkdir()
    assert asyncio.run(from_kit()).network == before_its_line(v.network)
    with pytest.raises(CoreException) as e:
        load({"draft": {"roster": {"group": [{"name": "Not A Name"}]}}})
    assert e.value.code == "manager.snapshot"
