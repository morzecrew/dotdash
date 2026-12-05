"""The bucket, and the mirror where there is one, for the manager's own
snapshots: under backups/manager/ on each target, beside each machine's
backups/<name>/, the newest few kept.

morzer carries documents and facts, but has no command that puts a file of
the manager's on the target, so this reaches the target itself, with the
manager's credential document (morzer's: access_key_id, secret_access_key,
session_token, region, endpoint). A file:// target is a directory. An s3://
one is an object store, through its REST API signed with AWS Signature
Version 4, addressed as morzer's minio client addresses it: virtual-hosted on
AWS, by path on any other endpoint. An ssh:// one is not supported yet.

forze 0.27 takes S3 credentials at runtime, with a session token, and has a
directory backend (forze#1045), but fixes a client's endpoint, and a
storage's bucket or directory, when its deps are built: the operator names
the bucket and the mirror, each with an endpoint of its own, after the
service starts, and changes them. So this stays the manager's own.
"""

import hashlib
import hmac
import html
import re
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import quote, urlsplit

import yaml

from .sealed import write

PREFIX = "backups/manager/"
TIMEOUT = 60


class Failed(Exception):
    """The bucket didn't take it; the message says why, never a credential."""


def sign(method: str, host: str, path: str, query: dict[str, str], headers: dict[str, str], payload: str,
         key_id: str, secret: str, region: str, amz_date: str) -> str:
    """The Authorization header of an S3 request (AWS Signature Version 4):
    path as sent, query unencoded, headers with x-amz-date and
    x-amz-content-sha256 (payload, the body's SHA-256) among them."""
    canonical_query = "&".join(f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(query.items()))
    signed = {k.lower(): " ".join(v.split()) for k, v in {**headers, "host": host}.items()}
    names = ";".join(sorted(signed))
    request = "\n".join([method, quote(path, safe="/"), canonical_query, *(f"{k}:{signed[k]}" for k in sorted(signed)),
                         "", names, payload])
    scope = f"{amz_date[:8]}/{region}/s3/aws4_request"
    to_sign = f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{hashlib.sha256(request.encode()).hexdigest()}"
    key = f"AWS4{secret}".encode()
    for part in (amz_date[:8], region, "s3", "aws4_request"):
        key = hmac.digest(key, part.encode(), "sha256")
    signature = hmac.new(key, to_sign.encode(), "sha256").hexdigest()
    return f"AWS4-HMAC-SHA256 Credential={key_id}/{scope},SignedHeaders={names},Signature={signature}"


class S3:
    def __init__(self, bucket: str, prefix: str, creds: dict):
        if not (creds.get("access_key_id") and creds.get("secret_access_key")):
            raise Failed("the manager's credential names no access_key_id and secret_access_key")
        self.creds, self.region = creds, creds.get("region") or "us-east-1"
        endpoint, scheme = creds.get("endpoint") or "", "https"
        if "://" in endpoint:
            u = urlsplit(endpoint)
            scheme, endpoint = u.scheme, u.netloc
        if not endpoint:
            endpoint = "s3.amazonaws.com" if self.region == "us-east-1" else f"s3.{self.region}.amazonaws.com"
        # A dotted bucket's name would break the certificate's match.
        if endpoint.endswith("amazonaws.com") and not (scheme == "https" and "." in bucket):
            self.host, self.root = f"{bucket}.{endpoint}", ""
        else:
            self.host, self.root = endpoint, f"/{bucket}"
        self.scheme, self.prefix = scheme, "/".join(p for p in (prefix.strip("/"), PREFIX.strip("/")) if p) + "/"

    def request(self, method: str, key: str = "", query: dict[str, str] | None = None, body: bytes = b"") -> bytes:
        query, path = query or {}, f"{self.root}/{key}"
        now = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        payload = hashlib.sha256(body).hexdigest()
        headers = {"x-amz-date": now, "x-amz-content-sha256": payload}
        if token := self.creds.get("session_token"):
            headers["x-amz-security-token"] = token
        headers["Authorization"] = sign(method, self.host, path, query, headers, payload, self.creds["access_key_id"],
                                        self.creds["secret_access_key"], self.region, now)
        url = f"{self.scheme}://{self.host}{quote(path, safe='/')}"
        if query:
            url += "?" + "&".join(f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(query.items()))
        req = urllib.request.Request(url, data=body if method == "PUT" else None, method=method,
                                     headers={**headers, "Host": self.host})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            code = re.search(rb"<Code>([^<]{1,64})</Code>", e.read() or b"")
            raise Failed(f"{method} refused: {code.group(1).decode() if code else e.reason} (HTTP {e.code})") from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise Failed(f"{self.host} is not reachable: {getattr(e, 'reason', e)}") from None

    def put(self, name: str, data: bytes) -> None:
        self.request("PUT", self.prefix + name, body=data)

    def get(self, name: str) -> bytes:
        return self.request("GET", self.prefix + name)

    def list(self) -> list[str]:
        # ponytail: one page, 1000 keys; enough while retention holds a few.
        found = re.findall(r"<Key>([^<]+)</Key>", self.request("GET", query={"list-type": "2", "prefix": self.prefix})
                           .decode())
        return [k[len(self.prefix):] for k in map(html.unescape, found) if "/" not in k[len(self.prefix):]]

    def delete(self, name: str) -> None:
        self.request("DELETE", self.prefix + name)


class Directory:
    def __init__(self, root: Path):
        self.root = root

    def put(self, name: str, data: bytes) -> None:
        try:
            self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
            write(self.root / name, data)
        except OSError as e:
            raise Failed(f"{self.root}: {e.strerror}") from None

    def get(self, name: str) -> bytes:
        try:
            return (self.root / name).read_bytes()
        except OSError as e:
            raise Failed(f"{self.root}: {e.strerror}") from None

    def list(self) -> list[str]:
        return [p.name for p in self.root.iterdir() if p.is_file()] if self.root.is_dir() else []

    def delete(self, name: str) -> None:
        (self.root / name).unlink(missing_ok=True)


def store(target: str, credentials: str | None) -> S3 | Directory:
    u = urlsplit(target)
    if u.scheme == "file":
        return Directory(Path(u.path) / PREFIX)
    if u.scheme == "s3":
        try:
            creds = yaml.safe_load(credentials or "") or {}
        except yaml.YAMLError:
            creds = None
        if not isinstance(creds, dict):
            raise Failed("the manager's credential is not a credential document")
        return S3(u.netloc, u.path, {k: str(v) for k, v in creds.items()})
    raise Failed(f"a {u.scheme}:// target takes no manager snapshots yet: only s3:// and file:// do")


def keep(target: str, credentials: str | None, name: str, data: bytes, count: int, where: str = "the bucket") -> str:
    """Puts data as name under backups/manager/ on the target (where: the
    bucket or the mirror), then deletes all but the newest count of the
    snapshots there (their names sort by time). Returns what to say; Failed
    when data didn't go."""
    s = store(target, credentials)
    try:
        s.put(name, data)
    except Failed as e:
        raise Failed(f"not kept in {where} under {PREFIX}: {e}; the manager's credential needs to write there") from None
    try:
        for old in sorted((n for n in s.list() if n.startswith("snapshot-")), reverse=True)[count:]:
            s.delete(old)
    except Failed as e:
        return f"kept {name} in {where}, but the older ones were not pruned: {e}"
    return f"kept {name} in {where}"


def newest(target: str, credentials: str | None, where: str = "the bucket") -> tuple[str, bytes]:
    """The newest snapshot under backups/manager/ on the target, by name
    (they sort by time), and its bytes; Failed saying why there is none."""
    s = store(target, credentials)
    try:
        names = sorted((n for n in s.list() if n.startswith("snapshot-")), reverse=True)
        if not names:
            raise Failed(f"no snapshot under {PREFIX}")
        return names[0], s.get(names[0])
    except Failed as e:
        raise Failed(f"not read from {where}: {e}") from None
