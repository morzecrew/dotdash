"""The scripts a ticket hands out, each run as root on its machine as
`curl … | ssh root@<host> sh | curl --data-binary @- …`:

- script: installs a new machine, or points one installed already at the
  manager, and joins it;
- takeover: reads what a machine set up by hand holds (core.takeover), then
  joins it as script does an installed one;
- release: stops a machine following the manager; it keeps what it applied;
- update: installs the release its channel staged, for one that doesn't
  install itself.

What goes back to the manager goes to stdout alone: the read section, and the
last line (MARKER) with the machine's installation id and signing key, or
RELEASED. Everything else goes to stderr, which ssh shows in the operator's
terminal, so the read's keys and ids never land there. Every morzer command
names its product, as a machine may run a cover app's installation beside it.
"""

import json
import shlex
from collections.abc import Sequence

from pydantic import TypeAdapter, ValidationError

from .. import Refused
from .roster import COVER_APPS, IMAGES, PRODUCTS, InstallationId, Machine, SigningKey
from .roster import line as bundle

MARKER = "dotdash-joined"
RELEASED = "dotdash-released"
UPDATED = "dotdash-updated"
# A cover app installed, once its host's site serves it (script's cover).
SERVES = "dotdash-serves"
UNINSTALLED = "dotdash-uninstalled"
# When each kind's update timer installs what its channel staged (morzer's
# update.schedule, an OnCalendar expression, each machine a fixed offset of up
# to 30 minutes past it): servers first, then the relays that reach them, then
# the canaries that check both, so a night's releases land in that order;
# the cover apps last, as in a rollout's last wave.
SCHEDULES = {"server": "*-*-* 02:00:00 UTC", "relay": "*-*-* 04:00:00 UTC", "utility": "*-*-* 05:00:00 UTC",
             "canary": "*-*-* 06:00:00 UTC", **{a: "*-*-* 06:30:00 UTC" for a in COVER_APPS}}
END = "DOTDASH_END"
BOOTSTRAP = "https://morzecrew.github.io/dotdash/bootstrap.sh"
# The public half of the ML-DSA-65 key dotdash's releases are signed with
# beside minisign's (mldsa65:…, the MLDSA_RELEASE_PUBKEY variable the release
# workflows pass bundle-ci): a machine of dotdash's own bundles trusts it,
# and then refuses a release whose ML-DSA signature doesn't verify. Empty
# until that key exists, and nothing is trusted.
RELEASE_MLDSA = ""
# stdout, to the manager, as fd 3; the rest to stderr, the operator's terminal.
HEAD = ["#!/bin/sh", "set -eu", "exec 3>&1 >&2"]
# What every machine needs, as bootstrap.sh installs it: morzer alone is not
# enough, since a missing sops fails morzer init half-way, at the recovery
# recipient, with a hint about the recipients.
TOOLS = ("for t in morzer sops age docker; do command -v \"$t\" >/dev/null || { echo \"join: no $t here: "
         f"bootstrap.sh installs what a machine needs\"; curl -fsSL {BOOTSTRAP} | bash; break; }}; done")


def _installed(mz: str) -> str:
    """Whether the product is installed, as morzer itself records it: a
    failed init leaves its directories, with no installation in them."""
    return f"{mz} installation describe >/dev/null 2>&1"


def home(target: str, name: str) -> str:
    """A machine's prefix on the target: its backup target and its
    sync.target. morzer prunes every backup one level under a target's root,
    so machines sharing the root pruned each other's; and it publishes a row
    and facts to the targets a machine backs up to, and reads a document's
    recipient from the row on the target the manager publishes to. So all of
    a machine's objects sit here, and its own credential reaches this alone."""
    return f"{target.rstrip('/')}/backups/{name}"


def _secret(mz: str, name: str, value: str) -> str:
    if END in value.splitlines():
        raise Refused(f"{name} holds a line {END}, which ends the script's copy of it")
    return f"{mz} secret set {name} <<'{END}'\n{value.rstrip(chr(10))}\n{END}"


def _follow(name: str, mz: str, target: str, authority: str, recipient: str, recovery: str,
            credentials: str | None, mirror: str | None = None, mirror_credentials: str | None = None,
            folder: str | None = None) -> list[str]:
    """Points the installation at the manager, under its own prefix (home),
    backs it up to the mirror too where there is one, and names the recovery
    recipient. authority, the keys sync.authority pins (Authority.pinned):
    where morzer refuses them (one before 0.25 refuses the ML-DSA-65 key), it
    pins the minisign key alone and says so."""
    cred, lines = "", []
    backups = home(target, folder or name)
    if credentials is not None:
        lines += [_secret(mz, "sync_target", credentials), f"{mz} config set sync.credentials=sync_target"]
        cred = " --credentials sync_target"
    pin = (f"{mz} config set sync.target={shlex.quote(backups)} sync.recipient={shlex.quote(recipient)} "
           "sync.enabled=true sync.authority=")
    old = ("join: morzer refused that, as it says above: it pins the authority's minisign key alone "
           "(0.25 and later pin its ML-DSA-65 key too)")
    lines += [
        f"{pin}{shlex.quote(authority)} || "
        f"{{ echo {shlex.quote(old)}; {pin}{shlex.quote(authority.split(',')[0])}; }}",
        # One joined before kept its backups at the root: that target goes,
        # and the backups already there stay.
        f"{mz} backup target list --json | grep -qF {shlex.quote(json.dumps(backups))} || "
        f"{mz} backup target add {shlex.quote(backups)}{cred}",
        f"! {mz} backup target list --json | grep -qF {shlex.quote(json.dumps(target))} || "
        f"{mz} backup target remove {shlex.quote(target)}",
    ]
    if mirror:
        # A second backup target under the same prefix, which morzer pushes
        # each backup to as well (its row and facts too; the manager reads
        # the first's). Its credential is a secret of its own, so the first's
        # stays. One that doesn't answer the add is said and skipped, so
        # another provider's outage doesn't stop a join.
        copy, cred = home(mirror, folder or name), ""
        if mirror_credentials is not None:
            lines.append(_secret(mz, "backup_mirror", mirror_credentials))
            cred = " --credentials backup_mirror"
        skipped = f"join: the mirror {copy} did not answer, so it is no backup target yet: take {name} over again later"
        lines.append(f"{mz} backup target list --json | grep -qF {shlex.quote(json.dumps(copy))} || "
                     f"{mz} backup target add {shlex.quote(copy)}{cred} || echo {shlex.quote(skipped)}")
    # One installed before on X25519 keys refuses a hybrid recovery key (and
    # a hybrid one an X25519 key): the join goes on, and says what that leaves.
    kept = (f"join: {name}'s secrets don't take this recovery key, as morzer says above: they keep any they had, "
            "and with none they die with it")
    if recovery.startswith("age1pq1"):
        kept += (f"; where its keys are X25519, {mz} secret recipients migrate --to hybrid "
                 f"--recovery {recovery} --dry-run plans their move to hybrid ones")
    return lines + [
        # init names it on a fresh machine; one installed before joining may
        # have none, and its backups would then die with it.
        (f"{mz} secret recipients list --json | grep -qF {shlex.quote(recovery)} || "
         f"{mz} secret recipients add {shlex.quote(recovery)} --kind recovery || echo {shlex.quote(kept)}"),
    ]


# How often each kind publishes its row and facts (fleet.interval) and
# fetches its document (sync.interval). Servers and relays report every 3
# minutes: their facts refresh at most every 5 (15 on a relay,
# published.refresh_every), so a row each minute added only its services'
# word, at a morzer run each minute, which a small machine feels. Canaries,
# which measure every 5 minutes, and acme-dns and cover apps, whose rows
# rarely change, report every 5. Servers and relays fetch what a block
# changes within two minutes, the others within five. An interval, not
# fleet.schedule: morzer applies fleet.heartbeat on an interval only.
CADENCE = {"server": ("3m", "2m"), "relay": ("3m", "2m"), "canary": ("5m", "5m"),
           "utility": ("5m", "5m"), **{a: ("5m", "5m") for a in COVER_APPS}}
# The longest a machine leaves a row that changed in nothing but its time
# (fleet.heartbeat, morzer 0.27): a row whose services, release or facts
# changed is still written at the next report.
HEARTBEAT = "15m"


def _cadence(kind: str, mz: str) -> list[str]:
    """The machine's report and fetch intervals (CADENCE) in one change, with
    any fleet.schedule unset, as morzer refuses both; then the heartbeat, on
    its own, as a morzer before 0.27 refuses it and keeps writing every row."""
    every, fetch = CADENCE[kind]
    change = f"settings:\\n  fleet.interval: {every}\\n  sync.interval: {fetch}\\nunset:\\n  settings: [fleet.schedule]\\n"
    off = "join: morzer kept its own intervals, as it said above: it reports hourly until it is updated"
    beat = "join: morzer before 0.27 has no fleet.heartbeat: it writes its row at every report until it is updated"
    return [f"printf {shlex.quote(change)} | {mz} config apply || echo {shlex.quote(off)}",
            f"{mz} config set fleet.heartbeat={HEARTBEAT} || echo {shlex.quote(beat)}"]


# How many attestations a machine keeps, here and on each backup target: each
# operation writes one, a facts refresh included, and unset keeps every one.
KEEP_ATTESTATIONS = 500


def _retention(mz: str) -> list[str]:
    """Attestations kept, each bound on its own: a morzer before 0.23 has
    neither, and one before 0.24 no remote bound, and refuses it."""
    return [f"{mz} config set retention.{key}={KEEP_ATTESTATIONS} || echo "
            + shlex.quote(f"join: morzer kept every attestation{where}: it bounds them once it is updated")
            for key, where in (("attestations", ""), ("attestations_remote", " on the backup targets"))]


# A relay's tunnel inbound on its own loopback (bundles/relay/compose).
TUNNEL = "http://127.0.0.1:10811"


def _tunnel(state: str | None, name: str, mz: str, target: str, credentials: str | None,
            mirror: str | None, mirror_credentials: str | None, resolver: str | None = None,
            folder: str | None = None) -> list[str]:
    """A relay's documents, row, facts and backups through its own tunnel
    (Relay.sync_tunnel), so the store sees its servers' exits: on, each
    backup target added again with the tunnel as its proxy (morzer changes a
    target by remove and add, which deletes nothing on it), then sync.proxy;
    a target the tunnel doesn't reach stays direct, and sync.proxy unset.
    With sync.proxy set, the sync hint is read through the tunnel too, from
    resolver over DNS over HTTPS (morzer's sync.hint_resolver, 0.21 and
    later), rather than the local resolver; without a resolver, through the
    local one again. off, or waits (on, with no live group to carry it): what
    an earlier script set is undone, so a relay whose servers are all gone
    fetches the document that names new ones directly. None, not a relay:
    nothing."""
    if state is None:
        return []
    q = shlex.quote
    # A morzer before 0.21 knows no sync.hint_resolver, so it is set and unset
    # on its own: a refusal there leaves sync.proxy as it is.
    forget = f"{mz} config unset sync.hint_resolver >/dev/null 2>&1 || true"
    if resolver:
        old = "join: this morzer reads the sync hint through the local resolver (0.21 and later read it through the tunnel)"
        hint = f"{mz} config set sync.hint_resolver={q(resolver)} || echo {q(old)}"
    else:
        hint = forget
    targets = [(home(target, folder or name), " --credentials sync_target" if credentials is not None else "")]
    if mirror:
        targets.append((home(mirror, folder or name), " --credentials backup_mirror" if mirror_credentials is not None else ""))
    if state == "on":
        return [
            f"echo {q(f'join: {name} fetches and reports through its own tunnel: the bucket sees its servers' + chr(39) + ' exits')}",
            "via() { # <target> [--credentials <secret>]: the backup target again, through the tunnel; direct where it doesn't reach",
            f"  {mz} backup target remove \"$1\" >/dev/null 2>&1 || true",
            f"  {mz} backup target add \"$@\" --proxy {TUNNEL} && return 0",
            f"  {mz} backup target add \"$@\" || true",
            "  echo \"join: through its tunnel, $1 did not answer: it stays direct\"; return 1",
            "}",
            f"if via {q(targets[0][0])}{targets[0][1]}; then {mz} config set sync.proxy={TUNNEL}; {hint}; fi",
            *(f"via {q(t)}{c} || true" for t, c in targets[1:]),
        ]
    said = (f"join: {name} syncs through its tunnel once it has a live group: take it over again then" if state == "waits"
            else f"join: {name} fetches and reports directly again")
    return [
        # Its own tunnel alone: a proxy set by hand is the operator's.
        f'if [ "$({mz} config get sync.proxy 2>/dev/null)" = {TUNNEL} ]; then',
        f"  echo {q(said)}",
        *(f"  {mz} backup target remove {q(t)} >/dev/null 2>&1 || true; {mz} backup target add {q(t)}{c} || true"
          for t, c in targets),
        f"  {mz} config unset sync.proxy",
        f"  {forget}",
        "fi",
    ]


def _hint(name: str | None, mz: str) -> list[str]:
    """With the manager's sync hint (app.hint): the machine reads its TXT
    each minute and fetches when it changes, with an hourly safety listing in
    place of its 2-minute one. A morzer before 0.21 has no sync.hint, refuses
    all three, and keeps fetching every few minutes."""
    if name is None:
        return []
    old = "join: this morzer reads no sync hint (0.21 and later do): it keeps fetching every few minutes"
    return [f"{mz} config set sync.hint={shlex.quote(name)} sync.hint_interval=60s sync.interval=1h "
            f"|| echo {shlex.quote(old)}"]


def _updates(kind: str, mz: str) -> list[str]:
    """Unattended updates: the machine follows its bundle's stable channel and
    installs, at its kind's hour, each release that declares it may
    (rollback_safe, no database to restore); one that doesn't stays staged for
    an update ticket. morzer refuses auto_apply without a signature required:
    the machine then goes on as before, staging alone, and says so. The
    manager's document may hold it, or name a release it installs past the
    same gate (sync.allow_release=gated, morzer 0.21 and later, which needs
    that signature too); a morzer that refuses leaves its timer deciding.
    A machine of dotdash's own bundles trusts its ML-DSA release key too
    (RELEASE_MLDSA), where morzer can (0.24 and later)."""
    off = "join: unattended updates stay off, as morzer said above; its channel's releases wait for an update ticket"
    hold = "join: the manager can't hold or name this machine's release, as morzer said above (0.21 and later can)"
    alone = "join: this morzer trusts dotdash's minisign release key alone, as it said above (0.24 and later trust its ML-DSA-65 key too)"
    trust = ([f"{mz} release trust add {shlex.quote(RELEASE_MLDSA)} || echo {shlex.quote(alone)}"]
             if RELEASE_MLDSA and IMAGES[kind].startswith("dotdash/") else [])
    return trust + [f"{mz} config set update.check=true update.channel=oci://ghcr.io/morzecrew/{IMAGES[kind]}:stable "
            f"update.schedule={shlex.quote(SCHEDULES[kind])}",
            f"{mz} config set update.auto_apply=true || echo {shlex.quote(off)}",
            f"{mz} config set sync.allow_release=gated || echo {shlex.quote(hold)}"]


def _tail(name: str, mz: str) -> list[str]:
    """Publishes its row and facts, and prints MARKER with its id and key."""
    return [
        f"{mz} fleet publish",
        f"row=$({mz} fleet publish --dry-run --json)",
        "field() { printf '%s\\n' \"$row\" | grep -o \"\\\"$1\\\": *\\\"[^\\\"]*\\\"\" | cut -d'\"' -f4; }",
        f"printf '{MARKER} %s %s %s\\n' {shlex.quote(name)} \"$(field installation_id)\" \"$(field signing_key)\" >&3",
    ]


def _profiles(upstreams: str) -> list[str]:
    """The profiles a server's upstreams lines lead nowhere without: warm for
    a line tagged warm=<n>, openvpn for an openvpn:// one. Read as the xray
    image reads a line, tags before a "|" and the URL or after the URL; the
    image refuses what doesn't read."""
    warm = openvpn = False
    for text in upstreams.splitlines():
        if not (words := text.split()) or words[0].startswith("#"):
            continue
        k, eq, _ = words[0].partition("=")
        if words[0].startswith("|") or eq and k in ("name", "group", "warm"):
            before, _, after = text.partition("|")
            words = [after.strip(), *before.split()]
        warm |= any(w.startswith("warm=") for w in words[1:])
        openvpn |= words[0].startswith("openvpn://")
    return [p for p, on in (("warm", warm), ("openvpn", openvpn)) if on]


def script(m: Machine, target: str, authority: str, recipient: str, recovery: str, doc: dict | None,
           domain: str | None = None, upstreams: str | None = None, credentials: str | None = None,
           mirror: str | None = None, mirror_credentials: str | None = None, hint: str | None = None,
           tunnel: str | None = None, resolver: str | None = None, address: str | None = None,
           nameserver: str | None = None, cover: tuple[str, str] | None = None) -> str:
    """The install script. A fresh machine is installed: a server needs its
    domain and upstreams, a relay its domain, and comes up idle under its
    roster name, until its facts give the servers its relay/1 line; an
    acme-dns its zone (domain), address and nameserver; a cover app what
    doc holds (core.cover). A server's init turns on the profiles its
    upstreams need (_profiles), and a server's or relay's doc may hold
    cert_issuer=acme-dns with its acme_dns (app.tickets). One installed
    already only starts following the manager, whose document brings the
    rest.

    cover, a cover app's host's product and the app's address: once the app
    runs (its apply waits for its health), the host's site serves it. Set
    there by hand, as no document names it (the bundles don't manage it),
    and undone by dotdash if the app doesn't answer."""
    product = PRODUCTS[bundle(m)]
    mz = f"morzer --product {product}"
    init = ["morzer init", f"--release oci://ghcr.io/morzecrew/{IMAGES[bundle(m)]}:stable",
            f"--recovery-recipient {shlex.quote(recovery)}"]
    if recovery.startswith("age1pq1"):
        # A hybrid recovery key: its secrets on hybrid keys too (morzer 0.24).
        init.append("--suite hybrid")
    lacking = None
    if m.kind == "server":
        if domain and upstreams is not None:
            init.append(f"--domain {shlex.quote(domain)}")
            if profiles := _profiles(upstreams):
                init.append(f"--profile {','.join(profiles)}")
        else:
            lacking = "a domain and upstreams"
    elif m.kind == "relay":
        # Its name and the nonce it makes at init are its relay/1 line's head,
        # which the servers derive its id from: its facts carry both.
        init.append(f"--set name={shlex.quote(m.link_name or m.name)}")
        if domain:
            init.append(f"--domain {shlex.quote(domain)}")
        else:
            lacking = "a domain"
    elif m.kind == "utility":
        if domain and address and nameserver:
            init += [f"--domain {shlex.quote(domain)}", f"--set {shlex.quote(f'address={address}')}",
                     f"--set {shlex.quote(f'nameserver={nameserver}')}"]
        else:
            lacking = "its zone, address and nameserver"
    init += [f"--set {shlex.quote(f'{k}={v}')}" for k, v in (doc or {}).get("parameters", {}).items()]
    if lacking:
        fresh = [f"echo {shlex.quote(f'join: {m.name} is not installed yet, and installing it needs {lacking}')}", "exit 1"]
    else:
        fresh = [" \\\n  ".join(init)]
        if upstreams is not None:
            fresh.append(_secret(mz, "upstreams", upstreams))
        fresh += [_secret(mz, k, v) for k, v in (doc or {}).get("secrets", {}).items()]
    lines = [
        HEAD[0],
        f"# dotdash-manager join {m.name}: this {m.kind}, following the manager. As root.",
        *HEAD[1:],
        TOOLS,
        f"fresh=1; ! {_installed(mz)} || fresh=0",
        'if [ "$fresh" = 1 ]; then',
        *fresh,
        "else",
        f"echo {shlex.quote(f'join: {product} is installed here already: its init and secrets are left as they are, and the manager' + chr(39) + 's document brings the rest')}",
        "fi",
        *_follow(m.name, mz, target, authority, recipient, recovery, credentials, mirror, mirror_credentials, m.folder),
        *_updates(bundle(m), mz),
        *_cadence(bundle(m), mz),
        *_retention(mz),
        *_hint(hint, mz),
        *_tunnel(tunnel, m.name, mz, target, credentials, mirror, mirror_credentials, resolver, m.folder),
        # Sync on before the first apply, so its facts go out with the first row.
        f'[ "$fresh" = 0 ] || {mz} apply',
        *_tail(m.name, mz),
        *([f"morzer --product {cover[0]} config set {shlex.quote(f'cover={cover[1]}')}",
           f"printf '{SERVES} %s\\n' {shlex.quote(m.name)} >&3"] if cover else []),
    ]
    return "\n".join(lines) + "\n"


def takeover(name: str, kind: str, read: str, target: str, authority: str, recipient: str, recovery: str,
             credentials: str | None = None, mirror: str | None = None, mirror_credentials: str | None = None,
             hint: str | None = None, tunnel: str | None = None, resolver: str | None = None,
             folder: str | None = None) -> str:
    """The takeover script: read prints what the machine holds (to stdout,
    core.takeover.command), then it joins as an installed machine does. No
    document exists for it yet, so nothing changes on it."""
    product = PRODUCTS[kind]
    mz = f"morzer --product {product}"
    lines = [
        HEAD[0],
        f"# dotdash-manager takeover {name}: this {kind}, set up by hand, keeps what it holds and follows the "
        "manager. As root.",
        *HEAD[1:],
        f"command -v morzer >/dev/null && {_installed(mz)} || "
        f"{{ echo {shlex.quote(f'takeover: {product} is not installed here: is this {name}, a {kind}?')}; exit 1; }}",
        f"echo {shlex.quote(f'takeover: reading what {name} holds, for the manager alone')}",
        f"{{\n{read}\n}} >&3",
        *_follow(name, mz, target, authority, recipient, recovery, credentials, mirror, mirror_credentials, folder),
        *_updates(kind, mz),
        *_cadence(kind, mz),
        *_retention(mz),
        *_hint(hint, mz),
        *_tunnel(tunnel, name, mz, target, credentials, mirror, mirror_credentials, resolver, folder),
        *_tail(name, mz),
    ]
    return "\n".join(lines) + "\n"


def uninstall(name: str, product: str, host: str, url: str, installation: str) -> str:
    """The uninstall script: a cover app off its host with all it holds there
    (--purge: its volumes, keys and local backups, all its own; those on the
    bucket stay). Where its host's site serves it, the site goes back to the
    bundled page first, as dotdash would refuse nothing less once the app is
    gone. host, the host's product."""
    mz, site = f"morzer --product {product}", f"morzer --product {host}"
    return "\n".join([
        HEAD[0],
        f"# dotdash-manager uninstall {name}: {product}, off this machine with what it holds here. As root.",
        *HEAD[1:],
        f'if [ "$({site} config get cover 2>/dev/null || true)" = {shlex.quote(url)} ]; then',
        f"  {site} config set cover=pages",
        "fi",
        f"{mz} installation remove --force --confirm {shlex.quote(installation)} --purge",
        f"printf '{UNINSTALLED} %s\\n' {shlex.quote(name)} >&3",
    ]) + "\n"


def update(name: str, kind: str, version: str) -> str:
    """The update script: the release its channel staged, installed as
    `morzer update` does (a backup first, rolled back on failure), then its row
    published, so the manager reads the new release at its next round."""
    mz = f"morzer --product {PRODUCTS[kind]}"
    return "\n".join([
        HEAD[0],
        f"# dotdash-manager update {name}: this {kind} to {version}, as its channel staged it. As root.",
        *HEAD[1:],
        f"{mz} update --stage",
        f"{mz} update --to {shlex.quote(version)}",
        f"{mz} fleet publish",
        f"printf '{UPDATED} %s %s\\n' {shlex.quote(name)} {shlex.quote(version)} >&3",
    ]) + "\n"


def release(name: str, kind: str, apps: Sequence[tuple[str, str]] = ()) -> str:
    """The release script: sync off, so the machine keeps what it applied and
    is run by hand again; and so do the cover apps on it (apps: each one's
    name and product), which go with it."""
    lines = [HEAD[0],
             (f"# dotdash-manager release {name}: this {kind} stops following the manager and keeps what it applied. "
              "As root."),
             *HEAD[1:]]
    for n, product in [(name, PRODUCTS[kind]), *apps]:
        lines += [f"morzer --product {product} config set sync.enabled=false",
                  f"echo {shlex.quote(f'release: {n} keeps what it applied; morzer config set works on it again')}",
                  f"printf '{RELEASED} %s\\n' {shlex.quote(n)} >&3"]
    return "\n".join(lines) + "\n"


def unmirror(name: str, kind: str, mirror: str) -> str:
    """What takes a mirror the manager no longer has off a machine, run on it:
    scripts add the mirror, and never remove one. The backups there stay."""
    return f"sudo morzer --product {PRODUCTS[kind]} backup target remove {shlex.quote(home(mirror, name))}"


def marker(line: str, name: str) -> tuple[str, str] | None:
    """The id and key a MARKER line for name carries; None for any other line."""
    fields = line.split()
    if len(fields) < 1 or fields[0] != MARKER:
        return None
    if len(fields) != 4 or fields[1] != name:
        raise Refused(f"the script's last line is for another machine, or incomplete: {line.strip()!r}")
    _, _, mid, key = fields
    try:
        return TypeAdapter(InstallationId).validate_python(mid), TypeAdapter(SigningKey).validate_python(key)
    except ValidationError:
        raise Refused(f"{name} printed no installation id and signing key: {line.strip()!r}") from None


def joined(output: str, name: str) -> tuple[str, str]:
    """The id and key the MARKER line of a script's output carries, or Refused."""
    for line in output.splitlines():
        if (got := marker(line, name)) is not None:
            return got
    raise Refused(f"{name}'s script stopped before its last line: nothing kept. Fix what it said, and run it "
                  "again with a new ticket")
