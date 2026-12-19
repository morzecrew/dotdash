"""Tickets: what the one-liner a takeover, an install or a release hands the
operator authenticates with, in place of a session:

    curl -fsS …/api/t/<ticket>/script | ssh root@<host> sh | curl -sS --fail-with-body --data-binary @- …/api/t/<ticket>

curl sends no cookie and no Origin, so these two routes alone are exempt from
the session every other /api route asks for and from the Origin check, and
refuse any Origin (api.app); the ticket is their credential. It is 128 random bits, made
by a signed-in session for one machine and one action. It lets the script be
fetched once, within TTL of being made, and the script's output be posted
once, within RUN of the fetch (an install pulls images); nothing else. Only a
digest of it is kept, compared in constant time. Tickets live in memory, so
they die with the process. A wrong, spent or expired ticket counts against its
source's limit, forze's as sign-in's (api.auth) but a budget of its own, LIMIT,
after which that source's ticket requests wait; nobody else's do.

The session that made a ticket follows it by its ref, the head of that digest,
which opens nothing: open, running (fetched, its output not in yet), done,
failed with what stopped it, expired, or cancelled, which spends it unused.
"""

import hashlib
import hmac
import re
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from ipaddress import IPv4Address, IPv6Address

from forze.application.execution import ExecutionContext
from forze.application.integrations.authn import ConfigurableSourceLimit, SourceLimitConfig
from forze.application.integrations.authn.source_limit import SOURCE_LIMITED_CODE
from forze.base.exceptions import CoreException, exc

from .. import Refused
from ..core import cover, join, takeover
from ..core.roster import PRODUCTS, App, line
from . import acme, apply, draft
from .aggregate import Aggregate, Reported

TTL = 600
RUN = 1800
# Wrong tickets one source may send in a window, which ends at a multiple of its length.
LIMIT = SourceLimitConfig(threshold=10, window=timedelta(minutes=1))
WRONG = "manager.ticket"
# What the routes' paths are: a ticket is 22 base64url characters.
PATH = re.compile(r"/api/t/[A-Za-z0-9_-]{22}(/script)?")


@dataclass
class Ticket:
    machine: str
    action: str
    kind: str
    # Made with the ticket, so what stops it shows then, and dropped once
    # fetched: it carries a credential for the target, and a canary's first
    # document. In memory alone.
    script: str | None
    # What its result needs: a server's group or a canary's watches
    # (takeover), and the machine's own credential, kept with it once joined.
    fields: dict
    made: float
    fetched: float | None = None
    # Its name for the session that made it (ref()).
    ref: str = ""


def _until(t: Ticket) -> float:
    """When an open ticket expires: its script not fetched, or its output not posted."""
    return t.fetched + RUN if t.fetched else t.made + TTL


def _digest(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def ref(token: str) -> str:
    """A ticket's name for its dialog: the head of its digest, no credential."""
    return _digest(token).hex()[:16]


class Tickets:
    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self.clock = clock
        self.open: dict[bytes, Ticket] = {}
        # Sources kept in this process, as sign-in's: no counter route.
        self.limit = ConfigurableSourceLimit(config=LIMIT)
        # How each spent ticket ended, by ref, kept RUN seconds for its dialog:
        # (done, failed or cancelled, what its result said, when, the ticket).
        self.ended: dict[str, tuple[str, str | None, float, Ticket]] = {}

    def issue(self, machine: str, action: str, kind: str, script: str, fields: dict) -> tuple[str, float]:
        """A new ticket, and how many seconds it has to be fetched in."""
        now = self.clock()
        self.open = {d: t for d, t in self.open.items() if now <= _until(t)}
        self.ended = {r: e for r, e in self.ended.items() if now <= e[2] + RUN}
        token = secrets.token_urlsafe(16)
        self.open[_digest(token)] = Ticket(machine, action, kind, script, fields, now, ref=ref(token))
        return token, TTL

    def status(self, r: str) -> tuple[str, str | None]:
        """Where the ticket named r is, and what its result said."""
        if r in self.ended:
            return self.ended[r][:2]
        now = self.clock()
        for t in self.open.values():
            if t.ref == r:
                if t.fetched is None:
                    return ("open" if now <= t.made + TTL else "expired"), None
                return ("running" if now <= t.fetched + RUN else "expired"), None
        raise exc.not_found("No such ticket, or it ended a while ago", code=WRONG)

    def cancel(self, r: str) -> None:
        """The ticket named r spent unused, whether or not its script was fetched."""
        state, _ = self.status(r)
        if state in ("open", "running"):
            t = next(t for t in self.open.values() if t.ref == r)
            self.open = {d: t for d, t in self.open.items() if t.ref != r}
            self.ended[r] = ("cancelled", None, self.clock(), t)

    def end(self, t: Ticket, ok: bool, said: str) -> None:
        """How a spent ticket's result went, for its dialog."""
        self.ended[t.ref] = ("done" if ok else "failed", said, self.clock(), t)

    def updates(self) -> dict[str, tuple[str, str, str]]:
        """Each machine's newest update ticket of the last RUN seconds, unless
        it was cancelled: its state (pending: its script not fetched yet,
        running, done, failed or expired), the release it installs and its
        ref, for its tile and its row once the dialog that made it is closed.
        One that expired shows for RUN seconds, unless a new ticket meanwhile
        forgot it."""
        now = self.clock()
        kept = [*(t for t in self.open.values() if now <= _until(t) + RUN),
                *(e[3] for e in self.ended.values() if now <= e[2] + RUN)]
        out: dict[str, tuple[str, str, str]] = {}
        for t in sorted(kept, key=lambda t: t.made):
            if t.action == "update":
                state = self.status(t.ref)[0]
                out[t.machine] = ("pending" if state == "open" else state, t.fields["version"], t.ref)
        return {m: u for m, u in out.items() if u[0] != "cancelled"}

    async def counted[T](self, ctx: ExecutionContext, address: IPv4Address | IPv6Address,
                         take: Callable[[], T]) -> T:
        """take, a ticket's script or result, within the source's limit, which
        a wrong ticket counts against."""
        try:
            async with self.limit(ctx).attempt(address) as attempt:
                try:
                    return take()
                except CoreException as e:
                    if e.code == WRONG:
                        attempt.fail()
                    raise
        except CoreException as e:
            if e.code != SOURCE_LIMITED_CODE:
                raise
            raise exc.throttled("Too many wrong tickets: wait a minute", code="manager.backoff",
                                details=e.details) from None

    def _find(self, token: str) -> tuple[bytes, Ticket]:
        digest, found = _digest(token), None
        for d, t in self.open.items():
            if hmac.compare_digest(d, digest):
                found = d, t
        if found is None:
            raise _wrong()
        return found

    def script(self, token: str) -> str:
        """The ticket's script, fetched once."""
        _, t = self._find(token)
        if t.fetched is not None or self.clock() > t.made + TTL:
            raise _wrong()
        script, t.script, t.fetched = t.script, None, self.clock()
        return script

    def result(self, token: str) -> Ticket:
        """The ticket, spent, for its one result post."""
        d, t = self._find(token)
        del self.open[d]
        if t.fetched is None or self.clock() > t.fetched + RUN:
            raise _wrong()
        return t


def _wrong() -> CoreException:
    return exc.not_found("No such ticket, or it is spent or expired: make a new one", code=WRONG)


def script(net: Aggregate, name: str, kind: str, action: str, fields: dict) -> str:
    """The script a ticket hands out, for the authority set up; Refused when
    the machine can't come up yet."""
    a = net.signer
    # The machine's own credential, or else the manager's, as the ticket warns:
    # without one, morzer reaches the bucket anonymously and is refused.
    recovery, creds = net.settings.recovery or a.recipient, fields.get("credentials") or a.credentials
    # The mirror, one credential for every machine: their backups go there, documents never.
    mirror = net.settings.mirror, net.settings.mirror_credentials
    # The name machines read for the sync hint, where the manager keeps one.
    hint = net.settings.hint and net.settings.hint.fulldomain
    # The resolver a relay syncing through its tunnel reads the hint from, through it.
    resolver = hint and net.settings.hint_resolver
    m = net.draft.roster.find(name)
    # A cover app goes as its host does, under its host's folder and with its
    # host's credential (fields, api.machines), by its product's bundle.
    host = net.draft.roster.find(fields.get("host") or (m.host if isinstance(m, App) else ""))
    bundle = fields.get("product") or (line(m) if m else kind)
    tunnel = tunnel_state(net, host.name if host else name) if (host.kind if host else kind) == "relay" else None
    if action == "takeover":
        # Taken over again, it stays in the folder it joined under (roster.Machine.folder).
        folder = (host.folder or host.name) if host else m and m.folder
        return join.takeover(name, bundle, takeover.command(bundle), a.target, a.pinned, a.recipient, recovery, creds,
                             *mirror, hint=hint, tunnel=tunnel, resolver=resolver, folder=folder)
    if action == "release":
        apps = [(x.name, x.product) for x in net.draft.roster.app if x.host == name and x.joined]
        return join.release(name, bundle, apps)
    if action == "update":
        return join.update(name, bundle, fields["version"])
    if action == "uninstall":
        return join.uninstall(name, bundle, PRODUCTS[host.kind], cover.URLS[bundle], m.id)
    doc = _over_dns(net, name, kind, fields.get("domain")) if fields.get("cert_issuer") == "acme-dns" else None
    if kind == "app":
        return _app_install(net, name, host, bundle, a, recovery, creds, mirror, hint, tunnel, resolver)
    # A canary or client comes up with its first document: it has no settings
    # without one. A server's and a relay's come once their facts are in.
    if kind in ("canary", "client"):
        docs, waiting, _ = apply.documents(net.draft, apply.facts(net), net.observed,
                                              net.settings.update_minutes * 60, net.settings.registrations)
        if (doc := docs.get(name)) is None:
            raise Refused(f"{name} can't come up yet: " + "; ".join(w for w in waiting if w.startswith(f"{name}:")))
        if said := unready(net.observed, net.draft.roster, docs, doc):
            raise Refused(f"{name} can't come up yet: {said}")
    return join.script(net.draft.roster.find(name), a.target, a.pinned, a.recipient, recovery, doc,
                       fields.get("domain"), fields.get("upstreams"), creds,
                       *mirror, hint=hint, tunnel=tunnel, resolver=resolver, address=fields.get("address"),
                       nameserver=fields.get("nameserver"))


def _over_dns(net: Aggregate, name: str, kind: str, domain: str | None) -> dict:
    """A server's or relay's install under cert_issuer=acme-dns, as a first
    document's parameter and secret: its parent's registration goes in its
    script, as Caddy's acme-dns issuer fails on an empty acme_dns at the
    first apply. Refused where it can't hold."""
    if kind not in ("server", "relay"):
        raise Refused(f"{name} is a {kind}: only a server's or a relay's certificate comes over acme-dns")
    if not (net.live.roster.utility or net.draft.roster.utility):
        raise Refused("The manager follows no acme-dns: take one over or install one first, or choose Let's Encrypt")
    if not (parent := acme.parent(domain or "")):
        raise Refused(f"{name}'s certificate comes over acme-dns only for a domain of three labels or more: its "
                      "wildcard is over the domain's parent")
    if not ((r := net.settings.registrations.get(parent)) and r.verified_at):
        raise Refused(f"{parent} has no acme-dns registration whose CNAME points at it yet: register it on "
                      "acme-dns's page and add its CNAME first")
    return {"parameters": {"cert_issuer": "acme-dns"}, "secrets": {"acme_dns": acme.secret(r)}}


def _app_install(net: Aggregate, name: str, host, product: str, a, recovery: str, creds, mirror, hint, tunnel,
                 resolver) -> str:
    """A cover app's install on its host (core.cover), with the domain its
    host's facts say its site serves: a server's domain, a relay's site."""
    kept = net.observed.facts.get(host.name)
    domain = (kept.facts if kept else {}).get("domain" if host.kind == "server" else "site")
    if product in cover.DOMAIN and not domain:
        raise Refused(f"{product} names the domain {host.name}'s site serves, which its facts don't say yet: wait for "
                      "them, at the manager's next round once it publishes")
    app = App(name=name, product=product, host=host.name, folder=host.folder or host.name)
    return join.script(app, a.target, a.pinned, a.recipient, recovery, cover.install(product, host.kind, domain),
                       credentials=creds, mirror=mirror[0], mirror_credentials=mirror[1], hint=hint, tunnel=tunnel,
                       resolver=resolver, cover=(PRODUCTS[host.kind], cover.URLS[product]))


def tunnel_state(net: Aggregate, name: str) -> str:
    """on, a relay set to sync through its tunnel whose facts have a live
    group to carry it; waits, set but with none; off, not set (join._tunnel)."""
    r = net.draft.roster.find(name)
    if not getattr(r, "sync_tunnel", False):
        return "off"
    kept = net.observed.facts.get(name)
    groups = (kept.facts.get("groups") if kept else None) or {}
    return "on" if any(isinstance(g, dict) and g.get("state") == "live" for g in groups.values()) else "waits"


def unready(o, roster, docs: dict, doc: dict) -> str | None:
    """Why a canary's targets would refuse it now, or None. Each knows the
    canary's id only from a document of its own that names it: one still to
    publish, or published and not applied yet, refuses it, and the canary's
    install waits on its health check, which no target passes, until it
    gives up."""
    lines = (doc.get("secrets") or {}).get("targets") or ""
    names = sorted({w[1].split("@")[0] for line in lines.splitlines() if len(w := line.split()) > 1 and w[0] == "canary/1"})
    pending = set(apply.changed(o, roster, docs))
    unpublished = [n for n in names if n in pending]
    unapplied = [n for n in names if n not in pending and
                 (((o.rows.get(n) or {}).get("sync") or {}).get("applied") or {}).get("serial", 0) < o.serials.get(n, 0)]
    said = ([f"{', '.join(unpublished)} must know it first: publish"] if unpublished else []) + \
           ([f"{', '.join(unapplied)} have not applied the document that names it yet: wait for their sync, or run "
             "`sudo morzer sync now` there; the manager sees it at its next round"] if unapplied else [])
    return "; ".join(said) or None


def settle(net: Aggregate, t: Ticket, output: str, now: int) -> list[str]:
    """A script's output into the draft: the machine taken over, joined or
    released. Under the network's lock. Returns what to say, for the terminal."""
    name = t.machine
    if t.action == "update":
        version = t.fields["version"]
        if f"{join.UPDATED} {name} {version}" not in output.splitlines():
            raise Refused(f"{name}'s update stopped before its last line: morzer said why above, and rolled back what it "
                          "had begun. Fix that, and run it again with a new ticket")
        return [f"{name}: updated to {version}. Its row says so at the manager's next round"]
    if t.action == "release":
        lines = output.splitlines()
        if f"{join.RELEASED} {name}" not in lines:
            raise Refused(f"{name}'s script stopped before its last line: it may still follow the manager. Fix what "
                          "it said, and run it again with a new ticket")
        draft.release(net, name)
        # Its cover apps, released with it (join.release).
        apps = [a for a in net.draft.roster.app if a.host == name and f"{join.RELEASED} {a.name}" in lines]
        for a in apps:
            draft.release(net, a.name)
        return [f"{name}: released. It keeps what it applied, and from the next Publish on the manager reads and "
                "publishes nothing for it", *(f"- {a.product} on it too" for a in apps)]
    if t.action == "uninstall":
        if f"{join.UNINSTALLED} {name}" not in output.splitlines():
            raise Refused(f"{name}'s uninstall stopped before its last line: morzer said why above. Fix that, and run "
                          "it again with a new ticket")
        draft.remove_machine(net, name)
        return [(f"{t.fields['product']} on {t.fields['host']}: uninstalled. From the next Publish on the manager "
                 "reads and publishes nothing for it")]
    joined = join.joined(output, name)
    if t.action == "install" and t.kind == "app":
        host, product = t.fields["host"], t.fields["product"]
        draft.take_over(net, name, "app", {}, joined, None, None, None, (host, product))
        serves = f"{join.SERVES} {name}" in output.splitlines()
        return [f"{product} on {host}: installed as {joined[0]}",
                f"{host}'s site serves it" if serves else
                f"{host}'s site serves what it did: dotdash refused it, and said why above",
                "Its first document names its release alone: Publish sends it"]
    if t.action == "install":
        draft.join(net, name, t.kind, joined, t.fields.get("credentials"))
        return [f"{name}: joined as {joined[0]}. Apply shows its first document once its facts are in"]
    app = (t.fields["host"], t.fields["product"]) if t.kind == "app" else None
    bundle = app[1] if app else t.kind
    got = takeover.read(output, bundle)
    # A cover app's credential is its host's, never kept with it.
    said = draft.take_over(net, name, t.kind, got, joined, t.fields.get("group"), t.fields.get("watches"),
                           None if app else t.fields.get("credentials"), app)
    net.observed.reported[name] = Reported(id=joined[0], at=now, document=takeover.reported(bundle, got))
    if app:
        return [f"{app[1]} on {app[0]}: taken over as {joined[0]}, kept as it is",
                "Its first document names its release alone: Publish sends it"]
    said += adopt(net, name, t.kind, got["secrets"].get("acme_dns", "")) if t.kind != "utility" else gather(net)
    return [f"{name}: taken over as {joined[0]}, a {t.kind} kept as it is", *(f"- {s}" for s in said),
            "Apply shows its first document against what it holds once its facts are in: ideally it changes nothing"]


def adopt(net: Aggregate, name: str, kind: str, text: str) -> list[str]:
    """The acme_dns a server or relay taken over holds, as its
    parent's registration where the manager follows acme-dns and has none:
    the one its CNAME points at, if it renews. Its parent from the domain
    in the facts it last sent: holding acme_dns says it is under acme-dns,
    before a release that names its cert_issuer there (0.31)."""
    if not text.strip() or not (net.live.roster.utility or net.draft.roster.utility):
        return []
    if (kept := net.observed.facts.get(name)) is None:
        return ["its acme_dns comes in as its parent's registration once its facts, which name its parent, are in"]
    if not (parent := acme.parent(str(kept.facts.get("domain" if kind == "server" else "site") or ""))):
        return []
    if parent in net.settings.registrations:
        return []
    try:
        r = acme.parse(text)
    except Refused:
        return [f"its acme_dns is no registration the manager reads: {parent} has none yet"]
    net.settings = net.settings.model_copy(update={"registrations": {**net.settings.registrations, parent: r}})
    return [(f"its acme_dns is {parent}'s registration from now on: its machines get it once the manager sees "
             f"_acme-challenge.{parent} point at {r.fulldomain}")]


def gather(net: Aggregate) -> list[str]:
    """adopt for each server and relay sent no document since it was taken
    over (apply.held), from the acme_dns it held then: so it comes in once
    its facts and acme-dns are both in, whichever was taken over first. At
    each observe round, and acme-dns's takeover. Returns what to say."""
    said = []
    for m in [*net.draft.roster.server, *net.draft.roster.relay]:
        if text := ((apply.held(net.observed, m) or {}).get("secrets") or {}).get("acme_dns"):
            said += [f"{m.name}: {s}" for s in adopt(net, m.name, m.kind, text)]
    return said
