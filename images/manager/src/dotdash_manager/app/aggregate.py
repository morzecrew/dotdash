"""The network as one aggregate, held in memory and written whole to
network.sealed after every change.

It holds the authority, the operator's login factors, the settings, two
copies of the roster and what the observe loop reads and judges:

- the draft, which the operator's edits go to;
- live, what was last published, which the background loops render from
  alone, so an edit half made never leaks out with a renewal;
- observed: facts, fleet rows, serials, the last document published for
  each machine, what a machine taken over held, health, events, traffic and
  addresses. Never edited.

Every invariant is a validator: the roster's own (core.roster), and each
copy's keys and ids (Copy). The aggregate is small (tens of machines and
devices), and render needs all of it at once.
"""

import json
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator

from .. import Refused
from ..adapters.age import RECIPIENT
from ..adapters.morzer import Authority
from ..core import cdns, keys
from ..core.roster import Machine, Network, device, devices_by_name, qualify
from .login import Factors


class Model(BaseModel):
    # strict: "no" is not false; extra: a mistyped field is refused. Not
    # frozen: the observe loop changes observed in place, under the lock.
    model_config = ConfigDict(strict=True, extra="forbid")


class Copy(Model):
    """A roster with what the manager made for it: each group's keys, kept by
    its name after it leaves, to name it back; every device's and canary's
    id; every client machine's proxy password and acme-dns's register token.

    Validating one makes what it lacks and drops the ids and passwords of
    whoever left (keys.fill). So a device has its id, and a group its keys,
    from the moment they are in a copy, sealed with it before anything goes
    out; and one taken out and added back gets a new id, so new links. Two
    ids that are one to Xray are refused, as a server's image would.

    rotation is where a REALITY key rotation stands (core.rotate), which
    render reads: in the draft until Publish, as any edit."""
    roster: Network = Network()
    keys: dict[str, dict[str, str]] = {}
    ids: dict[str, str] = {}
    passwords: dict[str, str] = {}
    rotation: dict[str, Any] = {}

    @field_validator("ids", mode="before")
    @classmethod
    def _qualified(cls, ids: Any, info: ValidationInfo) -> Any:
        """A device's id kept by its bare name, as before 0.23, by
        <name>@<group> where one group alone holds the name: so it keeps its
        id, and its links. A canary's, canary-<name> as before 0.24, by
        canary-<name>@<group> of the group it was a device of, its first
        target's: so it keeps its id there, and gets new ones elsewhere."""
        if not isinstance(ids, dict) or "roster" not in info.data:
            return ids
        net = info.data["roster"]
        where = devices_by_name(net.group)
        canaries = {f"canary-{c.name}": device(f"canary-{c.name}", t[0][1]) for c in net.canary if (t := net.targets_of(c))}
        return {canaries.get(n) or qualify(where, n): i for n, i in ids.items()}

    @model_validator(mode="after")
    def _made(self) -> "Copy":
        st = keys.fill(self.roster, self.state())
        try:
            keys.check_ids(st["ids"])
        except Refused as e:
            raise ValueError(str(e)) from None
        self.keys, self.ids, self.passwords = st["keys"], st["ids"], st["passwords"]
        return self

    def state(self, split: list[str] = ()) -> dict:
        """The copy as render and the key helpers read it, with the servers
        last sent hello_split (observed)."""
        return {"keys": self.keys, "ids": self.ids, "passwords": self.passwords, "split": list(split),
                "rotation": self.rotation}


# A Telegram bot's token, as BotFather gives it, and a chat: its id, or @<name> of a public one.
TOKEN = r"^[0-9]{1,20}:[A-Za-z0-9_-]{20,128}$"
CHAT = r"^(-?[0-9]{1,20}|@[A-Za-z][A-Za-z0-9_]{3,31})$"
CLEANIP_KEY = r"^cip_[A-Za-z0-9_-]{8,200}$"
IPAPI_KEY = r"^[A-Za-z0-9_-]{8,200}$"
# A DNS over HTTPS resolver, as morzer's sync.hint_resolver takes one.
RESOLVER = r"^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$"


# A parent domain a wildcard certificate is over, such as s.example.net.
PARENT = r"^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"


class Registration(Model):
    """An acme-dns registration: the sync hint's (app.hint), as dotdash-utils'
    `register --hint` prints it, or a parent's, which every server and relay
    under it gets as acme_dns (app.acme). The name it answers at, and the
    credential that changes its TXT, which no read endpoint returns; for a
    parent's, when the manager first saw the parent's _acme-challenge CNAME
    point at it, from which its machines get it."""
    username: Annotated[str, Field(pattern=r"^[0-9a-f-]{36}$")]
    password: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{20,128}$")]
    subdomain: Annotated[str, Field(pattern=r"^[0-9a-f-]{36}$")]
    fulldomain: Annotated[str, Field(pattern=r"^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$", max_length=253)]
    # acme-dns's API: https, or http with its api_tls=none (on a rig).
    server_url: Annotated[str, Field(pattern=r"^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?/?$", max_length=300)]
    verified_at: int | None = None


# The sync hint's is one.
Hint = Registration


class Settings(Model):
    # How long a published document stays valid: long, as the manager runs on
    # a laptop that may be off for days. The observe loop renews an unchanged
    # one long before (app.observe, which says what a machine does past it).
    valid_days: int = Field(30, ge=1, le=365)
    # Whether what the canaries find (a relay burnt or back, a path off or
    # on, the hello split, a spare standing in) and the facts it follows
    # publish by themselves after each observe round, as a timer's sync did.
    # Off, documents change only by Publish, and the last ones published are
    # signed again before they expire.
    auto_apply: bool = True
    # How often the observe loop reads every machine's row and facts, in
    # seconds: servers and relays publish theirs every 3 minutes, the rest
    # every 5 (their tickets' fleet.schedule, join.CADENCE).
    observe_every: int = Field(60, ge=30, le=3600)
    # Minutes a machine's update, sync or restart (status.RECREATE) may run
    # with the rows it writes meanwhile reading updating, not down: past it,
    # its row says down. The manager's own, as observe_every.
    update_minutes: int = Field(30, ge=10, le=60)
    # The recovery kit's age recipient, whose identity the operator keeps
    # offline. Publish waits for one; every snapshot carries a kit made to it.
    recovery: Annotated[str, Field(pattern=RECIPIENT)] | None = None
    # A second target, at another provider or in another jurisdiction, that
    # every machine's backups (a second backup target, under the same
    # backups/<name>/) and the manager's snapshots also go to: one bucket
    # lost loses none of them. Documents stay on the first, where alone the
    # manager reads facts. Its credential document (morzer's) goes into every
    # machine's script, and no read endpoint returns it.
    mirror: Annotated[str, Field(pattern=r"^[a-z0-9]+://\S+$", max_length=1024)] | None = None
    mirror_credentials: str | None = None
    # Telegram alerts (app.observe, core.alerts): the bot's token, which no
    # read endpoint returns, and the chat they go to. Without both, nothing
    # is ever sent.
    telegram_token: Annotated[str, Field(pattern=TOKEN)] | None = None
    telegram_chat: Annotated[str, Field(pattern=CHAT)] | None = None
    # The CleanIP key the servers' exits are looked up with (app.cleanip),
    # which no read endpoint returns. Without it, nothing is asked.
    cleanip_key: Annotated[str, Field(pattern=CLEANIP_KEY)] | None = None
    # ipapi.is's key, for a second word on each exit (app.ipapi); never shown.
    ipapi_key: Annotated[str, Field(pattern=IPAPI_KEY)] | None = None
    # The sync hint's registration (app.hint): None, no hint, and machines
    # fetch on their own interval.
    hint: Hint | None = None
    # Each parent's acme-dns registration (app.acme), by the parent the
    # wildcard of the servers and relays under it covers: made through
    # acme-dns's token-gated /register, pasted, or read from a machine taken
    # over. The manager's own, as hint.
    registrations: dict[Annotated[str, Field(pattern=PARENT, max_length=253)], Registration] = {}
    # The DNS over HTTPS resolver a relay syncing through its tunnel reads
    # the hint from, through the tunnel (morzer's sync.hint_resolver): an
    # https URL with no login, query or fragment. None: the local resolver.
    hint_resolver: Annotated[str, Field(pattern=RESOLVER, max_length=300)] | None = None
    # The latency above which the UI calls a path slow, in milliseconds: read
    # by the UI alone, never published to a machine. The default for a
    # target without a line of its own in slow_lines.
    slow_ms: int = Field(300, ge=50, le=5000)
    # A canary's own slow line for a target it watches, by canary then
    # target: latency depends on where the two sit. The UI's alone, as slow_ms.
    slow_lines: dict[str, dict[str, Annotated[int, Field(ge=50, le=5000)]]] = {}
    # The share through, in percent, under which the UI calls a CDN failing:
    # some CDNs get through 80 to 90 % of the time, and that is normal. The
    # UI's alone, as slow_ms. The default for a CDN without a line of its own
    # in cdn_lines.
    cdn_through: int = Field(80, ge=1, le=100)
    # A CDN's own line, by its id (roster.Network.cdns), in place of
    # cdn_through: the UI's alone, as slow_lines.
    cdn_lines: dict[str, Annotated[int, Field(ge=1, le=100)]] = {}


class Dismissal(Model):
    """A check the operator set aside (app.checks): for how long, when, what
    it said then (its fingerprint) and the manager's release then."""
    until: Literal["change", "release", "week"]
    at: int
    fingerprint: str
    release: str


class Outcome(Model):
    """How something the manager did went: when, whether it did, and what to say."""
    at: int
    ok: bool
    said: str


class Shipped(Model):
    """One machine's part of a deployment (app.deployments): the serial its
    document went out as, or why it didn't (failed); then, by its row,
    whether it applied it, refused it (why: the step and class), or applied a
    later one first (superseded), and when; Apply's change lines."""
    name: str
    kind: str
    serial: int | None = None
    state: Literal["sent", "failed", "applied", "refused", "superseded"]
    at: int | None = None
    why: str | None = None
    changes: list[str] = []


class Deployment(Model):
    """Documents that went out together: when, why (the operator's Publish of
    a revision, auto-apply, a rollout's next wave, or renewal of the last ones
    as they were), and each machine's part."""
    at: int
    cause: Literal["publish", "auto-apply", "rollout", "renewal"]
    revision: int | None = None
    machines: list[Shipped]
    # An auto-apply's: what set it off, as its round tells (deployments.reason);
    # a rollout's, its wave, and a Publish's that starts one, its first. None
    # for the others, and for one before 0.27 (a Publish's, before 0.32).
    reason: str | None = None


class Activity(Model):
    """One line of the activity log (app.activity): when, what happened, the
    word for which (a deployment's cause, a snapshot's reason, a check's key,
    a renamed machine's old name, a rollout's turn), how it went, a short text
    and the machines it names."""
    at: int
    kind: Literal["deployment", "snapshot", "verify", "rename", "check", "rollout"]
    what: str | None = None
    outcome: Literal["ok", "warning", "failed", "pending"]
    said: str
    machines: list[str] = []


class Rollout(Model):
    """A release going out in waves (app.rollout), as the Publish of revision
    planned it at at: each wave's machines, the one sent last (wave) and when
    (since); each machine's release before, as its document said it (hold, a
    version, or None, its update timer), and the version it goes to; whether
    the wave read done at the round before (settled); and why it paused."""
    at: int
    revision: int
    waves: list[list[str]]
    wave: int
    since: int
    was: dict[str, str | None]
    to: dict[str, str]
    settled: bool = False
    paused: str | None = None


class Kept(Model):
    """A machine's last good facts, the installation that sent them and when
    they were read."""
    id: str
    at: int
    facts: dict


class Published(Model):
    """The last document published for a machine: to which installation, its
    serial, when, until when, and the document, so what changes shows against
    what the machine got."""
    id: str
    serial: int
    at: int
    expires_at: int
    digest: str
    document: dict


class Reported(Model):
    """What a machine taken over held of the names its document manages,
    written as render writes them (core.takeover.reported): its installation,
    when it was read, and the values, which Apply shows its first document
    against, so a takeover that changes nothing shows nothing."""
    id: str
    at: int
    document: dict


class Probe(Model):
    """The manager's own look at acme-dns at at (app.acme): its API's
    /health, its zone's SOA at its address, each "ok", "skipped" or why not,
    and the days its API's certificate has left, where it said."""
    at: int
    api: str
    dns: str
    cert_days: int | None = None


class Observed(Model):
    """What the observe loop read at its last round (at) and what it judged,
    as core.health, traffic and addresses keep it."""
    at: int = 0
    facts: dict[str, Kept] = {}
    # acme-dns as the manager itself found it, by its name.
    probes: dict[str, Probe] = {}
    # Each parent's _acme-challenge, as the last round resolved it: "ok",
    # a CNAME to its registration, or what it found (app.acme.challenge).
    cnames: dict[str, str] = {}
    # Why a machine's facts were not read at the last round, by its name.
    problems: dict[str, str] = {}
    rows: dict[str, dict] = {}
    # The machines whose row a newer morzer wrote, which the manager's
    # refuses whole, by name: the release of the manager's (Morzer.newer).
    newer: dict[str, str] = {}
    serials: dict[str, int] = {}
    published: dict[str, Published] = {}
    # Until its first document is published.
    reported: dict[str, Reported] = {}
    health: dict[str, dict] = {}
    stands: dict[str, str] = {}
    out: list[str] = []
    # The relays some pools' devices don't get, each with those pools (health.pooled).
    hidden: dict[str, list[str]] = {}
    # The servers whose last document published names hello_split (true or
    # false), which render keeps naming it: a server released before it
    # refuses it, so only one that took it once gets it again.
    split: list[str] = []
    events: list[list] = []
    # What was last alerted of each item, with alerts on (core.alerts):
    # [word, when], word null once it was alerted fine again.
    alerts: dict[str, list] = {}
    traffic: dict = {}
    addresses: dict = {}
    # The last round's warnings and what its render waits for.
    verdicts: list[str] = []
    waiting: list[str] = []
    # The newest documents that went out, and what became of them (app.deployments).
    deployments: list[Deployment] = []
    # The names machines had before a rename, each with the one it has now
    # (app.draft.rename): the history keeps their points under the old one.
    former: dict[str, str] = {}
    # When each of those names was left, by it; none for a rename before 0.27.
    former_at: dict[str, int] = {}
    # The activity log's own lines, newest last: snapshots, verifies, renames
    # and check transitions (app.activity); deployments are read from above.
    activity: list[Activity] = []
    # Each check's last state of pass, warning and fail, which a transition is
    # told against.
    checks: dict[str, Literal["pass", "warning", "fail"]] = {}
    # The release going out in waves, which every document rendered holds
    # back from the machines of the waves still to come; None, none.
    rollout: Rollout | None = None


class Aggregate(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    # Set at first run; until then nothing is read or published.
    authority: Authority | None = None
    # The operator's login factors (app.login), which Login alone changes.
    login: Factors = Field(default_factory=Factors)
    settings: Settings = Settings()
    # Bumped by every change to the draft: Publish names the one it previewed.
    revision: int = 0
    draft: Copy = Copy()
    live: Copy = Copy()
    observed: Observed = Observed()
    # The last Verify of each off-machine copy's newest snapshot (bucket,
    # mirror): read back and opened, so a backup is known to restore, not
    # only to have gone up (app.backups).
    verified: dict[str, Outcome] = {}
    # The checks set aside, by key (app.checks.holds): for every operator.
    dismissed: dict[str, Dismissal] = {}

    @classmethod
    def load(cls, data: dict) -> "Aggregate":
        """The aggregate network.sealed held. Through JSON, where strict
        validation takes a date as its ISO string. Each device's traffic of
        the days before 0.23, kept by its bare name, by <name>@<group> (Copy
        does its id likewise), so the days after it are judged against them.
        Each copy's roster from before 0.28 with CDNs (cdns.upgrade), its
        relays' kinds as the facts kept for them say: here, where the facts
        are, and on the dict, as a model's before validator would read the
        rest as Python, where strict takes no date as its ISO string."""
        facts = {n: k.get("facts") or {} for n, k in data.get("observed", {}).get("facts", {}).items()}
        for side in ("draft", "live"):
            if isinstance(roster := data.get(side, {}).get("roster"), dict):
                cdns.upgrade(roster, facts)
        where = devices_by_name(data.get("live", {}).get("roster", {}).get("group", []))
        days = data.get("observed", {}).get("traffic", {}).get("days", {})
        for d, by in days.items():
            days[d] = {qualify(where, n): b for n, b in by.items()}
        return cls.model_validate_json(json.dumps(data))

    def dump(self) -> dict:
        return self.model_dump(mode="json")

    @property
    def signer(self) -> Authority | None:
        """The authority once it can read facts and publish: a target, a key and an identity."""
        return self.authority if self.authority and self.authority.complete else None

    def machines(self) -> list[Machine]:
        """Every machine in either copy, the draft's where both have it: what
        the observe loop reads facts of, and the machines read model lists."""
        return list({m.name: m for m in [*self.live.roster.machines, *self.draft.roster.machines]}.values())
