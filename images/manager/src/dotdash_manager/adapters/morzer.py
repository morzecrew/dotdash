"""morzer, which carries documents to the machines and their facts back: its
roster of who joined, and `state facts` and `state publish` against the target.

Each machine's documents, row, facts and backups live under a prefix of its
own on the target (core.join.home), its backup target and sync.target both:
morzer publishes a row and facts to the targets a machine backs up to, and
finds a document's recipient and the facts by the row on the target it is
given. So every call about a machine names that prefix, with a roster of it
alone, and its own credential needs to reach nothing else."""

import ctypes
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Annotated, Any, Literal

from forze.base.exceptions import exc
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .. import Refused
from ..core import keys
from ..core.join import home
from ..core.roster import PRODUCTS, Machine, Strict, _say, line
from ..core.status import OLDER

# morzer state facts runs at most this many at once: each waits on the target
# (a bucket, a host over SSH), not on this machine.
READERS = 8
# How long a machine's last good facts stand in for a read that fails: a day
# of a target's outage, a timer's worth of retries, before its relays go.
KEEP = 24 * 3600
# How long one morzer call may take. Each waits on the target, a bucket or a
# host over SSH, and takes seconds; one hung there would hold the network's
# lock, and every change behind it, for good.
TIMEOUT = 120
# How morzer refuses a fleet row a newer morzer wrote, whole (its
# FleetRow.Validate): fleet ls's problem with it, and state facts' and state
# publish's refusal of that machine.
NEWER = "written by a newer manager"

# What a machine reports goes into every device's links and config, and onto
# the operator's terminal, so a machine that is not what it should be must
# reach neither. Every value a facts task prints is a name, a number or
# base64: a key or string holding whitespace (which would start another field
# or line of the servers' relays), a quote, a backslash or a brace (a device's
# JSON) or a control character (the terminal) is refused.
UNSAFE = re.compile(r'[\s"\\{}]')
Word = Annotated[str, Field(min_length=1)]
Port = Annotated[int, Field(ge=1, le=65535)]
# A canary's path names, which go in a relay's relay_flags as off= and into verdicts.
PathName = Annotated[str, Field(pattern=r"^[a-z0-9-]{1,32}$")]
# 64 lowercase hex characters: a certificate's SHA-256, as a Hysteria2 link
# pins it (hysteria2_cert=own), or the key a relay's Hysteria2 passwords
# derive under.
Hex64 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class Facts(BaseModel):
    """The keys render, health, traffic and addresses read, each of the type
    they read it as. strict: "443" is no port; extra: a later release's keys
    pass."""
    model_config = ConfigDict(strict=True, extra="allow")


class Kcp(Facts):
    port: Port
    header: Word
    open: Word | None = None


class RelayKcp(Kcp):
    seed: Word


class Hysteria2(Facts):
    port: Port
    key: Hex64 | None = None
    pin: Hex64 | None = None


class OwnSite(Facts):
    xhttp_path: Word


class Door(Facts):
    """A relay's http-origin door (0.28 and later, while the profile is on):
    its port, and the addresses it lets in (http_origin_from), or any."""
    port: Port
    from_: Annotated[list[Word] | Literal["any"] | None, Field(alias="from")] = None


class GroupState(Facts):
    """A server group as a relay's gateway last found it: its state, whether
    each of its servers served the relay its device list, how many devices
    that lets in, the list's digest and its age in seconds."""
    # starting, live, down or refused; a later release's word passes.
    state: Word
    servers: dict[Word, bool] | None = None
    devices: Annotated[int, Field(ge=0)] | None = None
    digest: Annotated[str, Field(pattern=r"^[0-9a-f]{8}$")] | None = None
    list_age: int | None = None


class Traffic(Facts):
    started: int
    devices: dict[str, int]


class Addresses(Facts):
    """A relay's reading, at at, of how many addresses each device is
    connected from (the device-addresses profile)."""
    at: int
    devices: dict[str, Annotated[int, Field(ge=0)]]


class TargetFacts(Facts):
    cert_days: int | None = None
    traffic: Traffic | None = None


class ExitScore(BaseModel):
    """What the server's exit_score_url, proxycheck.io's v3 API, said of its
    exit, asked through its upstream, in proxycheck's own names: each field
    as it was known."""
    model_config = ConfigDict(strict=True)
    risk: Annotated[int, Field(ge=0, le=100)] | None = None
    # Residential, Business, Wireless, Hosting; a later word passes.
    type: Annotated[str, Field(pattern=r"^[A-Za-z]{1,32}$")] | None = None
    proxy: bool | None = None
    vpn: bool | None = None
    hosting: bool | None = None


class Exit(BaseModel):
    """A server's upstream's exit, as its subscriptions' title shows it."""
    model_config = ConfigDict(strict=True)
    ipv4: Annotated[str, Field(pattern=r"^[0-9]{1,3}(\.[0-9]{1,3}){3}$")]
    # The country's flag: two regional indicator letters.
    flag: Annotated[str, Field(pattern="^[\U0001F1E6-\U0001F1FF]{2}$")] | None = None
    score: ExitScore | None = None
    # Whether a direct line is in the group carrying IPv4, or was maybe when
    # the exit was found (before the lines last changed), so the exit may be
    # the server's own address: never looked up (app.views.kept_exits).
    # Absent from a release before it.
    direct: bool | None = None


class Upstream(BaseModel):
    """An upstreams line as the server's gate last probed it: whether it
    answered, and in how many milliseconds while it does."""
    model_config = ConfigDict(strict=True)
    alive: bool
    delay_ms: Annotated[int, Field(ge=0)] | None = None


class ServerFacts(TargetFacts):
    domain: Word
    https_port: Port
    public_key: Word
    encryption: Word
    xhttp_reality_port: Port | None = None
    kcp: Kcp | None = None
    hysteria2_port: Port | None = None
    hysteria2_pin: Hex64 | None = None
    # Its CDNs' XHTTP path (0.28 and later), which canaries check them on.
    cdn_path: Word | None = None
    exit: Exit | None = None
    # Each upstreams line by the tag the gate gives it, its group's name and
    # its place (upstream-0, upstream-b1): never its address.
    upstreams: dict[Annotated[str, Field(pattern=r"^[a-z][a-z0-9]{0,15}-(0|b[0-9]{1,3})$")], Upstream] | None = None


class RelayFacts(TargetFacts):
    # Its entry_host parameter, or else its domain.
    entry_host: Word
    # Its own domain, which REALITY's target and Caddy's certificate take.
    # A relay before 0.29 on a borrowed site gives a neighbour's instead, and
    # carries no own_site, cdn_path or cert_days.
    site: Word
    public_key: Word
    short_id: Word
    encryption: Word
    # Always there from 0.29, under the name the own-site profile gave it.
    own_site: OwnSite | None = None
    kcp: RelayKcp | None = None
    hysteria2: Hysteria2 | None = None
    cdn_hosts: list[Word] | None = None
    # Always there from 0.29, as own_site is.
    cdn_path: Word | None = None
    origin_host: Word | None = None
    cdn_only: bool | None = None
    door: Door | None = None
    # A relay of the release with server groups carries both: its relay/1
    # line's head, which each server derives its id from. One before it, neither.
    name: Annotated[str, Field(pattern=r"^[A-Za-z0-9._-]{1,24}$")] | None = None
    nonce: Annotated[str, Field(pattern=r"^[0-9a-f]{16}$")] | None = None
    # Its relay/1 line as relay-entry prints it, word by word (a word holding
    # whitespace is refused, as any string): render joins the words, so a
    # field this manager doesn't know reaches the servers too. One before it,
    # none: render builds the line from the fields above.
    line: list[Word] | None = None
    groups: dict[Annotated[str, Field(pattern=r"^[a-z][a-z0-9]{0,15}$")], GroupState] | None = None
    addresses: Addresses | None = None


class Reading(Facts):
    """A canary's reading of one target: the name and address it was given,
    each path through or not."""
    server: Word
    address: Word
    paths: dict[PathName, bool]
    # Each CDN in front of a relay, by its name, which _clean checks as a host.
    cdn: dict[Word, bool] | None = None


class CanaryFacts(Facts):
    checked_at: int
    internet: bool | None = None
    # Each target's reading, by its key, <machine>@<group>.
    targets: dict[Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9-]{0,31}@[a-z][a-z0-9]{0,15}$")], Reading] | None = None
    # A canary before 0.24 read one target, Reading's fields at the top.
    server: Word | None = None
    address: Word | None = None
    paths: dict[PathName, bool] | None = None
    cdn: dict[Word, bool] | None = None


class UtilityFacts(Facts):
    """acme-dns's: its zone (the installation's domain), the nameserver its
    NS record names, the address it answers on, how its API takes TLS, and
    whether it holds the token the manager registers with."""
    zone: Word
    nameserver: Word
    address: Word
    api_tls: Literal["letsencrypt", "none"]
    token: bool


SHAPES: dict[str, type[Facts]] = {"server": ServerFacts, "relay": RelayFacts, "canary": CanaryFacts,
                                  "utility": UtilityFacts}


def _safe(s: str, where: str) -> str:
    if UNSAFE.search(s) or not s.isprintable():
        raise ValueError(f"{where} holds whitespace, a quote, a backslash, a brace or a control character")
    return s


def _clean(value: Any, where: str) -> Any:
    """value with every null left out, as if absent: no reader tells the two
    apart, and one looking for an object would crash on a null."""
    if isinstance(value, dict):
        # The key is checked before it names where its value is.
        return {_safe(k, where): _clean(v, f"{where}.{k}") for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_clean(v, where) for v in value if v is not None]
    return _safe(value, where) if isinstance(value, str) else value


def check(kind: str, doc) -> tuple[dict | None, str]:
    """A server's, relay's, canary's or utility's facts, cleaned, or None
    and why they are refused. The reason names keys alone, never a value."""
    if not isinstance(doc, dict):
        return None, "not a JSON object"
    try:
        doc = _clean(doc, "facts")
        SHAPES[kind].model_validate(doc)
    except ValidationError as e:
        return None, "; ".join(_say(err) for err in e.errors())
    except ValueError as e:
        return None, str(e)
    return doc, ""


def word(value) -> str | None:
    """A string a machine wrote in its own row, kept only when it is a few
    plain words (a release, an age, a class, a name, a time): anything else
    would reach the operator's terminal."""
    return value if isinstance(value, str) and re.fullmatch(r"[\w.:+ -]{1,64}", value) else None


def said(r: subprocess.CompletedProcess) -> str:
    """Why a morzer call failed, as it says: a --json answer's error message
    and hint, not the JSON; the manager's own words where it refused a
    machine whose row a newer morzer wrote."""
    out = (r.stderr or r.stdout).strip()
    if NEWER in out:
        return OLDER
    try:
        error = json.loads(out)["error"]
        message, hint = str(error["message"]), error.get("hint")
    except (ValueError, KeyError, TypeError):
        return out
    return f"{message} ({hint})" if isinstance(hint, str) and hint else message


# A machine writes its facts as two objects, the ciphertext and then its
# signature, and state facts reads them in two requests: a pair written
# between them reads as one signed by no key, or as facts its row doesn't
# name. Its row too (fleet publish puts the row, then its signature): one
# read between them is bytes no key produced, where a real change of key
# reads "signed by a key the roster does not name" and stays said. Read
# again, once, a moment later, before saying so.
# ponytail: one retry; gone once morzer reads the pair as one (its issue on this race).
TORN = ("are not signed by the key the roster lists", "are not the ones its row names",
        "no key the roster names produced these bytes")
TORN_WAIT = 2.0


def _sync(block) -> dict | None:
    """A row's sync block (morzer's FleetSync), each field as status reads it:
    the serials applied and refused, the refusal's step, class and names, the
    last fetch's result and time, the names waiting for the staged release, and
    how often it fetches (a Go duration, from a morzer that says: morzer#470),
    and what became of the release the applied document named or held (from
    morzer 0.21: its state, class or cause, and when)."""
    if not isinstance(block, dict):
        return None
    words = lambda v: [w for w in map(word, v) if w][:32] if isinstance(v, list) else []

    def doc(d) -> dict | None:
        if not isinstance(d, dict) or type(d.get("serial")) is not int:
            return None
        return {"serial": d["serial"], "at": word(d.get("at")), "step": word(d.get("step")),
                "class": word(d.get("class")), "names": words(d.get("names"))}

    fetch = block.get("last_fetch")
    fetch = fetch if isinstance(fetch, dict) else {}
    r = block.get("release")
    release = {"version": word(r.get("version")), "hold": r.get("hold") is True, "state": word(r.get("state")),
               "why": word(r.get("class")) or word(r.get("cause")), "at": word(r.get("at"))} if isinstance(r, dict) else None
    return {"enabled": block.get("enabled") is True, "applied": doc(block.get("applied")),
            "refused": doc(block.get("refused")), "fetch": word(fetch.get("result")), "fetch_at": word(fetch.get("at")),
            "pending": words(block.get("pending")), "interval": word(block.get("interval")), "release": release}


def roster(machines: list[Machine]) -> str:
    """morzer's roster (--expect): the machines that joined, with their keys."""
    lines = ["schema: 1", "installations:"]
    lines += [x for m in machines if m.id
              for x in (f"  - product: {PRODUCTS[line(m)]}", f"    id: {m.id}", *([f"    key: {m.key}"] if m.key else []))]
    return "\n".join(lines) + ("\n" if len(lines) > 2 else " []\n")


def to_yaml(doc: dict) -> str:
    """A change document as block YAML, which morzer reads: every value a JSON
    string or list, both valid YAML in flow style."""
    lines = []
    for section, values in doc.items():
        lines.append(f"{section}:")
        lines += [f"  {name}: {json.dumps(value)}" for name, value in values.items()]
    return "\n".join(lines) + "\n"


class Secret(str):
    """A value morzer reads from a file. run hands it over as an in-memory file
    (memfd_create) at /dev/fd/<n>, so it never touches a filesystem, and closes
    it after the call. morzer reads --key, --identity, --credentials-file and
    --expect by path, with os.ReadFile or os.Open and no check of the file's
    kind or mode (minisign.go loadKey, agecrypt.go Decrypt, backup_target.go
    readCredentialsFile, fleet.go readRosterFile), and reads --key twice in a
    publish: each open of /dev/fd/<n> is the memfd again, from its start."""

    def __repr__(self) -> str:
        return "Secret(...)"


class Key(Secret):
    """The authority's minisign key, which state publish reads with its
    ML-DSA-65 key beside it, at <key>.mldsa65 (morzer 0.25). run passes it as
    <a private temporary directory>/key, with key.mldsa65 beside it, each a
    symlink to its in-memory file: the directory holds no key, and goes after
    the call."""


def memfd() -> int:
    """An anonymous file in memory, closed at exec unless passed (pass_fds)."""
    if hasattr(os, "memfd_create"):
        return os.memfd_create("morzer", os.MFD_CLOEXEC)
    # uv's Python (python-build-standalone) is built without it: libc's own.
    if (fd := ctypes.CDLL(None, use_errno=True).memfd_create(b"morzer", 1)) < 0:  # MFD_CLOEXEC
        raise OSError(ctypes.get_errno(), "memfd_create failed")
    return fd


class Authority(Strict):
    """What morzer needs of the authority, each as its file holds it: the
    target it publishes to, the manager's credential document for it, the
    minisign secret key that signs documents, with the ML-DSA-65 key derived
    from it (keys.authority_pq), and the age identity facts are encrypted to;
    and the key's and identity's public halves, which every machine pins
    (sync.authority) and encrypts its facts to (sync.recipient).
    Set at first run, the bucket and the keys each on its own. Sealed with the
    rest, and no read endpoint returns the target's credential, the key or
    the identity."""
    target: Annotated[str, Field(min_length=1)] | None = None
    credentials: str | None = None
    key: Annotated[str, Field(min_length=1)] | None = None
    identity: Annotated[str, Field(min_length=1)] | None = None
    public: str | None = None
    recipient: str | None = None

    @property
    def complete(self) -> bool:
        """Whether it reads facts and publishes: a target, a key and an identity."""
        return bool(self.target and self.key and self.identity)

    @property
    def pinned(self) -> str:
        """What a machine on morzer 0.25 or later pins as sync.authority: the
        minisign key's public half and the ML-DSA-65 key's, comma-separated."""
        return f"{self.public},{keys.authority_pq(self.key)[1]}"


# A fleet row's read that got no answer (rows, unread), told from one that
# answered without the machine's row (None).
UNREAD = object()

class Morzer:
    def __init__(self, authority: Authority, machines: list[Machine], binary: str = "morzer"):
        self.machines, self.binary = machines, binary
        self.target = authority.target
        # None until the authority is made: the bucket's test reads with neither.
        self.key, self.identity = (authority.key and Key(authority.key)), (authority.identity and Secret(authority.identity))
        self.creds = ["--credentials-file", Secret(authority.credentials)] if authority.credentials else []
        # rows' machines whose row a newer morzer wrote, by name: the release of ours.
        self.newer: dict[str, str] = {}
        # The machines whose fleet row the last rows() could not read: no
        # answer, or not JSON. Not one with no row: that read did answer.
        self.unread: set[str] = set()

    def common(self, m: Machine) -> list[str]:
        """A machine's prefix on the target, and the roster of it alone."""
        return ["--target", home(self.target, m.folder or m.name), "--expect", Secret(roster([m])), *self.creds]

    def each(self, read: Callable[[Machine], Any]) -> list[tuple[Machine, Any]]:
        """read of every machine that joined, READERS at a time."""
        joined = [m for m in self.machines if m.id]
        with ThreadPoolExecutor(READERS) as pool:
            return list(zip(joined, pool.map(read, joined), strict=True))

    def run(self, *args: str, stdin: str | None = None) -> subprocess.CompletedProcess:
        """morzer's answer, each Secret among args passed as an in-memory file;
        one that never comes is a failure after TIMEOUT, which every caller
        already handles as such. No morzer at all is no answer to handle: 503
        manager.morzer_missing, for the route that asked, or the observe loop's
        log."""
        fds: list[int] = []
        links = None

        def put(value: str) -> str:
            fds.append(fd := memfd())
            with open(fd, "wb", closefd=False) as f:
                f.write(value.encode())
            return f"/dev/fd/{fd}"
        try:
            argv = [self.binary]
            for a in args:
                if isinstance(a, Key):
                    links = tempfile.mkdtemp(prefix="morzer-")
                    os.symlink(put(a), path := os.path.join(links, "key"))
                    os.symlink(put(keys.authority_pq(a)[0]), path + ".mldsa65")
                    a = path
                elif isinstance(a, Secret):
                    a = put(a)
                argv.append(a)
            try:
                return subprocess.run(argv, input=stdin, capture_output=True, text=True, check=False,
                                      timeout=TIMEOUT, pass_fds=fds)
            except subprocess.TimeoutExpired:
                return subprocess.CompletedProcess(argv, 124, "",
                                                   f"morzer {' '.join(args[:2])} gave no answer in {TIMEOUT} s: "
                                                   "is the target reachable?")
            except FileNotFoundError:
                raise exc.unavailable(f"morzer isn't installed: put it on PATH beside the manager ({self.binary} was "
                                      "not found), or run the manager's image, which carries it",
                                      code="manager.morzer_missing") from None
        finally:
            for fd in fds:
                os.close(fd)
            if links:
                shutil.rmtree(links)

    def facts(self, m: Machine) -> tuple[dict | None, str]:
        """A machine's facts (check), or None and why there are none."""
        argv = ("state", "facts", *self.common(m), "--product", PRODUCTS[line(m)], "--installation", m.id,
                "--identity", self.identity, "--json")
        r = self.run(*argv)
        if r.returncode != 0 and any(t in (r.stderr or r.stdout) for t in TORN):
            time.sleep(TORN_WAIT)
            r = self.run(*argv)
        if r.returncode != 0:
            # morzer names it by its product and installation id: "its row", as the manager names it.
            own = f"{PRODUCTS[line(m)]} {m.id}"
            return None, said(r).replace(f"the row of {own}", "its row").replace(own, "it")
        try:
            doc = json.loads(json.loads(r.stdout)["data"]["facts"])
        except (ValueError, KeyError, TypeError):
            return None, "its facts are not the JSON its facts task prints"
        f, why = check(m.kind, doc)
        return f, why and f"its facts are refused: {why}"

    def gather(self, kept: dict | None = None, now: int | None = None) -> tuple[dict, dict[str, str]]:
        """The facts of every server, relay, canary and utility that joined, by name,
        read READERS at a time, and why each left out or stood in for is.
        Where none come, the machine's last good facts stand in for up to
        KEEP: kept (the observed facts), each as {id, at, facts}, which this
        keeps current. A passing error, or a wrong identity, would otherwise
        take a server or relay out of every document."""
        kept = {} if kept is None else kept
        now = int(time.time()) if now is None else now
        # A client and a cover app publish none.
        joined = [m for m in self.machines if m.kind not in ("client", "app") and m.joined]
        with ThreadPoolExecutor(READERS) as pool:
            read = list(pool.map(self.facts, joined))
        for name in set(kept) - {m.name for m in joined}:
            del kept[name]
        out, said = {}, {}
        for m, (f, why) in zip(joined, read, strict=True):
            last = kept.get(m.name)
            if last and last["id"] != m.id:
                last = None  # another installation's
            if f is not None:
                out[m.name] = f
                kept[m.name] = {"id": m.id, "at": now, "facts": f}
            elif last and now - last["at"] <= KEEP:
                out[m.name] = last["facts"]
                said[m.name] = (f"{why}; its facts of {(now - last['at']) // 3600} h ago stand in, "
                                f"for {KEEP // 3600} h at most")
            elif last:
                said[m.name] = (f"{why}; its last facts are {(now - last['at']) // 3600} h old, past {KEEP // 3600} h: "
                                "LEFT OUT of every document until a read succeeds")
            else:
                said[m.name] = f"{why}; left out"
        return out, said

    def rows(self) -> dict:
        """Each joined machine's own fleet row, by name, where its signature
        verifies: its age, whether it missed three hourly publishes (stale), and
        how many of its services run. What a burnt verdict needs to tell a
        machine blocked on the way from one that is down. For the machines
        read model, also when it was written, its release, the one staged, its
        morzer's release, why
        its facts didn't refresh, what it did with the authority's documents
        (sync), how many of its files drifted, its last operation and its
        backups: counts, words and times alone. One whose row a newer morzer
        wrote, which ours refuses whole, goes in newer instead."""
        got = self.each(self.row)
        self.newer = {m.name: row for m, row in got if isinstance(row, str)}
        self.unread = {m.name for m, row in got if row is UNREAD}
        return {m.name: row for m, row in got if isinstance(row, dict)}

    def row(self, m: Machine) -> dict | str | object | None:
        c = self.common(m)
        for again in (False, True):
            r = self.run("fleet", "ls", c[1], *c[2:], "--stale-after", "3h", "--json")
            try:
                out = json.loads(r.stdout)
                rows = out["data"]["rows"]
            except (ValueError, KeyError, TypeError):
                return UNREAD
            # Its row read between the row's write and its signature's (TORN): once more.
            if again or not any(x.get("installation_id") == m.id and TORN[-1] in str(x.get("problem")) for x in rows):
                break
            time.sleep(TORN_WAIT)
        for row in rows:
            if row.get("installation_id") != m.id or row.get("signature") != "verified":
                continue
            # Refused whole, so no row: the release of the manager's morzer, which every --json answer names.
            if NEWER in str(row.get("problem")):
                return word(out.get("manager_version")) or "?"
            if isinstance(row.get("row"), dict):
                own = row["row"]
                h = own.get("health")
                h = h if isinstance(h, dict) else {}
                # The machine writes its own row: only numbers reach a verdict.
                count = lambda v: v if type(v) is int else None
                op, backup, drift = (own[k] if isinstance(own.get(k), dict) else {}
                                     for k in ("last_operation", "backup", "drift"))
                return {"age": word(row.get("age")) or "?", "stale": bool(row.get("stale")),
                        "services": count(h.get("services")), "running": count(h.get("running")),
                        "problem": h.get("problem", ""), "version": word(own.get("version")),
                        "morzer": word(own.get("manager_version")),
                        "staged": word(own.get("staged")), "facts_problem": word(own.get("facts_problem")),
                        "sync": _sync(own.get("sync")), "published_at": word(own.get("published_at")),
                        "drift": count(drift.get("targets")),
                        "operation": {k: word(op.get(k)) for k in ("kind", "outcome", "at")} if op else None,
                        "backup": {"targets": count(backup.get("targets")), "last_at": word(backup.get("last_at")),
                                   "pushed_at": word(backup.get("pushed_at")),
                                   "problem": word(backup.get("problem")),
                                   # How many attestations it keeps here and on each target, None for
                                   # every one; absent from a morzer before 0.24, whose row doesn't say.
                                   **({"attestations_kept": count(kept.get("kept")),
                                       "attestations_kept_remote": count(kept.get("kept_remote"))}
                                      if isinstance(kept := backup.get("attestations"), dict) else {})}
                        if backup else None}
        return None

    def reach(self) -> tuple[bool, str]:
        """Whether the target answers with the manager's credential: fleet ls,
        which needs no roster, so it works before any machine joins; or why
        it didn't answer."""
        r = self.run("fleet", "ls", self.target, *self.creds, "--json")
        try:
            json.loads(r.stdout)["data"]["rows"]
            return True, f"{self.target} answers to the manager's credential"
        except (ValueError, KeyError, TypeError):
            try:
                return False, str(json.loads(r.stdout)["error"]["message"])
            except (ValueError, KeyError, TypeError):
                return False, (r.stderr or r.stdout).strip() or "morzer fleet ls gave no answer"

    def published(self) -> dict[str, int]:
        """The serial of the newest document on the target for each joined
        machine, by name (state ls), which its row's sync says it applied or
        refused, or neither yet. One whose read failed is left out; Refused
        when every read failed."""
        got = self.each(self.serial)
        out = {m.name: serial for m, (serial, _) in got if serial is not None}
        if got and not out:
            raise Refused(f"morzer state ls gave no rows: {got[0][1][1]}")
        return out

    def serial(self, m: Machine) -> tuple[int | None, str]:
        r = self.run("state", "ls", *self.common(m), "--json")
        try:
            rows = json.loads(r.stdout)["data"]["rows"]
        except (ValueError, KeyError, TypeError):
            return None, (r.stderr or r.stdout).strip()
        return next((row.get("published", 0) for row in rows if row.get("installation_id") == m.id
                     and type(row.get("published", 0)) is int), 0), ""

    def publish(self, m: Machine, doc: dict, valid_for: int) -> tuple[int, str]:
        """Signs and publishes a document valid for valid_for seconds, and
        returns its serial, or 0 and why it didn't go out."""
        r = self.run("state", "publish", *self.common(m), "--product", PRODUCTS[line(m)], "--installation", m.id,
                     "--file", "-", "--key", self.key, "--valid-for", f"{valid_for}s", "--json",
                     stdin=to_yaml(doc))
        try:
            serial = json.loads(r.stdout)["data"]["serial"] if r.returncode == 0 else 0
        except (ValueError, KeyError, TypeError):
            serial = 0
        if type(serial) is not int or serial <= 0:
            return 0, said(r) or "morzer state publish gave no serial"
        return serial, ""
