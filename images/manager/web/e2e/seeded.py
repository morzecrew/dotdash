"""dotdash-manager serve for the browser smoke's Publish: setup seals the
network the API tests publish (tests/test_apply.py: a server, two relays and
a canary, an authority, a recovery recipient) in place of an empty one, and a
fake morzer reads their facts and takes what Publish sends. Before phase 4
nothing in the API sets up an authority or machines, so the real service has
nothing to publish. A test's launcher: never the service.

With cdns, CDNs too, published: edge-a in front of r1, two hosts c1 reads
through; gw at r2's door, which c1 finds stalled; and an unnamed one in front
of a1, which no canary watches. r1 reports a host no CDN holds. r2 runs
0.28, whose SNI names and door's edge addresses the manager sets.

With latency, every machine on 0.29: c1 reads xhttp through r1 in 168 ms, 412
on a new connection, 50 to r1, reality blocked; a1's line is 96, so r1's leg
to a1 is 22 (r1's own fetch through it 54). a1 exits at 203.0.113.7, which
CleanIP, with the seed's key, scores 71, B, a broadcast datacenter address.

With updating, a1 mid-update: its row written 3 minutes into it counts no
services, so r1's leg to a is down meanwhile; r2's facts read last as a
row that doesn't verify, its facts kept standing in; and c1 sent a document
naming 0.30.0 a minute ago, which it hasn't fetched yet.

With rollout, every machine published once and on 0.28.0 under morzer 0.29,
and the draft moving every kind to 0.29.0, which Publish sends in four waves:
a machine sent it runs it at its next row, but r1, whose update fails.

With utility, acme-dns too, ns, joined: its facts say its zone and that it
holds the manager's token, and the manager finds its API and zone answering,
its certificate 61 days from its end, without asking anything. a1 and r1 take
their certificates from it: a1's parent, example.net, has its registration,
whose CNAME points at it; r1's, edge.example.org, none yet, which Register
makes without asking acme-dns. r3, a relay not installed yet, whose install
looks its domain up: a name under example.net resolves, any other doesn't.
Tickets can be made: ns taken over again, r3 taken over or installed.

With cover, what each site serves: a1 uptime-kuma (by hand), r1 vaultwarden (followed, on 0.4.0 under
morzer 0.29, which takes a release from its document), r2 the bundled page; dotdash-utils' channels offer
0.5.0, which vaultwarden installs unattended.

Usage: seeded.py <data> <port> <web> [cdns|latency|updating|rollout|utility|cover]
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))

import uvicorn  # noqa: E402
from dotdash_manager.adapters.morzer import Authority  # noqa: E402
from dotdash_manager.api.app import HOST, create_app  # noqa: E402
from dotdash_manager.app import acme, apply, draft  # noqa: E402
from dotdash_manager.app.aggregate import Aggregate, Copy, Probe, Published, Registration, Settings  # noqa: E402
from dotdash_manager.app.cleanip import IpCheck  # noqa: E402
from dotdash_manager.app.ipapi import IpapiCheck  # noqa: E402
from dotdash_manager.app.releases import ReleaseInfo  # noqa: E402
from dotdash_manager.core import keys
from dotdash_manager.core.roster import App, loads  # noqa: E402
from test_alerts import row  # noqa: E402
from test_apply import RECIPIENT, SUB, network  # noqa: E402
from test_observe import Fake, facts  # noqa: E402

CDNS = """
[cdns.cdn_0000e00a]
name = "edge-a"
kind = "site"
of = "r1"
hosts = [{host = "q0.edge.example.net"}, {host = "q1.edge.example.net"}]
[cdns.cdn_0000e00c]
name = "gw"
kind = "door"
of = "r2"
hosts = [{host = "gw7.gateway.example.org"}]
[cdns.cdn_0000e00b]
kind = "site"
of = "a1"
hosts = [{host = "s.edge.example.net"}]
"""

data, port, web = Path(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
cdns = sys.argv[4:] == ["cdns"]
latency = sys.argv[4:] == ["latency"]
updating = sys.argv[4:] == ["updating"]
rollout = sys.argv[4:] == ["rollout"]
utility = sys.argv[4:] == ["utility"]
cover = sys.argv[4:] == ["cover"]
ago = lambda s: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - s))  # noqa: E731
data.mkdir(mode=0o700, parents=True, exist_ok=True)
if cdns or utility:
    roster = (SUB.replace('watches = "r1"', 'watches = ["r1", "r2"]') + CDNS if cdns else
              SUB + '\n[[utility]]\nname = "ns"\nid = "inst_NS"\nkey = "RWn"\n\n[[relay]]\nname = "r3"\n')
    live = Copy(roster=loads(roster))
    seed = Aggregate(live=live, draft=Copy(roster=loads(roster), keys=live.keys, ids=live.ids),
                     settings=Settings(auto_apply=False, recovery=RECIPIENT))
else:
    seed = network()
# A real key: Publish and the tickets derive its ML-DSA key from it.
key, public = keys.signing_key()
seed.authority = Authority(target=(data / "bucket").as_uri(), key=key, public=public, identity="i")
read = facts(seed)
if cdns:
    read["r1"] |= {"own_site": {"xhttp_path": "x1"}, "cdn_path": "c1",
                   "cdn_hosts": ["q0.edge.example.net", "q1.edge.example.net", "q9.cdn.example.net"]}
    read["r2"] |= {"own_site": {"xhttp_path": "x2"}, "origin_host": "gw7.gateway.example.org",
                   "door": {"port": 8880, "from": "any"}, "cdn_path": "c2"}
    read["a1"] |= {"cdn_path": "s1"}
    read["c1"]["targets"]["r1@a"]["cdn"] = {"q0.edge.example.net": True, "q1.edge.example.net": True}
    read["c1"]["targets"]["r2@a"] = {"server": "www.example.net", "address": "203.0.113.2", "paths": {"reality": True},
                                       "cdn": {"gw7.gateway.example.org": False},
                                       "cdn_why": {"gw7.gateway.example.org": "stalled"}}
if utility:
    read["ns"] = {"zone": "auth.example.org", "nameserver": "ns.example.org", "address": "192.0.2.53",
                  "api_tls": "letsencrypt", "token": True}
    read["a1"] |= {"cert_issuer": "acme-dns"}
    read["r1"] |= {"site": "r1.edge.example.org", "cert_issuer": "acme-dns"}
    acme.probe = lambda f, now=None: Probe(at=int(time.time()), api="ok", dns="ok", cert_days=61)
    acme.challenge = lambda parent, full: "ok" if parent == "example.net" else "missing"
    acme.addresses = lambda name: (["192.0.2.10"], None) if name.endswith(".example.net") else ([], "no such name")
    acme.register = lambda f, token: Registration(
        username="7f0c2a91-5b3e-4d8a-9c61-2e4f8b0d1a37", password="e2e" * 14, subdomain="d41c9e07-2b5a-4f3e-8c17-6a9b0e2d5f84",
        fulldomain="d41c9e07-2b5a-4f3e-8c17-6a9b0e2d5f84.auth.example.org", server_url="https://auth.example.org")
    seed.settings = seed.settings.model_copy(update={"registrations": {"example.net": Registration(
        username="2c8e4b17-9a3d-4f60-b5e2-7d1a0c9f3e48", password="e2e" * 14, subdomain="9b3f1d62-0e4c-4a7b-8d25-c6e0f1a2b394",
        fulldomain="9b3f1d62-0e4c-4a7b-8d25-c6e0f1a2b394.auth.example.org", server_url="https://auth.example.org",
        verified_at=int(time.time()) - 86400)}})
if cover:
    # r1's vaultwarden, followed: in r1's folder, in both copies.
    vw = App(name="r1-vaultwarden", product="vaultwarden", host="r1", folder="r1", id="inst_VW", key="RWvw")
    seed.live, seed.draft = (Copy(roster=c.roster.model_copy(update={"app": [vw]}), keys=c.keys, ids=c.ids,
                                  passwords=c.passwords, rotation=c.rotation) for c in (seed.live, seed.draft))
    read["a1"] |= {"cover": "http://uptime-kuma:3001"}
    read["r1"] |= {"cover": "http://vaultwarden:8080"}
    read["r2"] |= {"cover": "pages", "site": "r2.example.org"}
if cover or utility:
    # The halves a ticket's script carries: a ticket for one.
    seed.authority = seed.authority.model_copy(update={"public": "RWpub", "recipient": "age1pub"})
if latency:
    seed.settings = seed.settings.model_copy(update={"cleanip_key": "cip_" + "e2e" * 8, "ipapi_key": "e2e" * 8})
    read["a1"] |= {"upstreams": {"upstream-0": {"alive": True, "delay_ms": 96},
                                 "upstream-b1": {"alive": True, "delay_ms": 140}},
                   "exit": {"ipv4": "203.0.113.7", "direct": False,
                            "score": {"risk": 0, "type": "Business", "proxy": False, "vpn": False,
                                      "hosting": False}}}
    read["r1"] |= {"groups": {"a": {"state": "live", "servers": {"a1.example.net": True},
                                    "ms": {"a1.example.net": 54}}}}
    read["c1"] |= {"checked_at": int(time.time()), "direct_ms": 41}
    read["c1"]["targets"]["r1@a"] |= {"paths": {"xhttp": True, "reality": False}, "latency_ms": {"xhttp": 168},
                                      "first_ms": {"xhttp": 412}, "hop_ms": 50}

if updating:
    read["r1"] |= {"groups": {"a": {"state": "down", "servers": {"a1.example.net": False}, "devices": 2}}}
    seed.observed.published["c1"] = Published(id=seed.live.roster.find("c1").id, serial=7, at=int(time.time()) - 60,
                                              expires_at=int(time.time()) + 29 * 86400, digest="e2e",
                                              document={"release": {"version": "0.30.0"}})
    seed.observed.serials["c1"] = 7
if rollout:
    def on(version: str, serial: int) -> dict:
        """A row on version, morzer 0.29, that applied serial and backed up an hour ago."""
        r = row()
        return {**r, "version": version, "morzer": "0.29.0", "published_at": ago(60),
                "sync": {**r["sync"], "applied": {"serial": serial, "at": ago(60)}},
                "backup": {"targets": 1, "last_at": ago(3600), "pushed_at": ago(3600), "problem": None}}

    now = int(time.time())
    seed.observed.rows = {n: on("0.28.0", 0) for n in read}
    seed.observed.published = {n: Published(id=seed.live.roster.find(n).id, serial=i + 1, at=now - 3600,
                                            expires_at=now + 29 * 86400, digest=apply.digest(d), document=d)
                               for i, (n, d) in enumerate(apply.documents(seed.live, read, seed.observed)[0].items())}
    seed.observed.serials = serials = {n: p.serial for n, p in seed.observed.published.items()}
    draft.set_shared(seed, {"server_release": "0.29.0", "relay_release": "0.29.0", "canary_release": "0.29.0"})

app = create_app(data, port, web)
vault, setup = app.state.vault, app.state.vault.setup


async def seeded(code, passphrase, keyring, net=None):
    await setup(code, passphrase, keyring, net or seed)


vault.setup = seeded
app.state.observer.morzer = Fake(read)
if cdns:
    app.state.observer.morzer.rows_ = {"r2": {**row(), "version": "0.28.0"}}
if latency or cover:
    app.state.observer.morzer.rows_ = {n: {**row(), "version": "0.29.0"} for n in read}
    app.state.ips.read = lambda ip, key, at: (IpCheck(ip=ip, at=at, score=71, grade="B", usage="datacenter",
                                                      usage_label="Datacenter IP", origin="broadcast",
                                                      origin_label="Broadcast IP", asn=64511,
                                                      as_name="Example Hosting", as_type_label="Hosting",
                                                      proxy=False, vpn=False), 17)
    app.state.ipapi.read = lambda ip, key, at: (IpapiCheck(ip=ip, at=at, hostname="vps7.example.com", datacenter=True,
                                                           vpn=True, vpn_service="Example VPN", proxy=False,
                                                           tor=False, abuser=False, company="Example Hosting",
                                                           company_type="hosting", abuser_score=0.0117,
                                                           abuser_level="Elevated"), None)
if cover:
    app.state.observer.morzer.rows_["r1-vaultwarden"] = {**row(), "version": "0.4.0", "morzer": "0.29.0"}
if utility:
    # acme-dns on dotdash-utils' release, the rest on dotdash's.
    app.state.observer.morzer.rows_ = {n: {**row(), "version": "0.4.0" if n == "ns" else "0.30.0"} for n in read}
if updating:
    rows = {n: {**row(), "version": "0.29.0", "published_at": ago(60)} for n in read}
    rows["a1"] |= {"services": None, "running": None, "problem": "cannot count its services",
                   "operation": {"kind": "update", "outcome": "running", "at": ago(240)}}
    app.state.observer.morzer.rows_ = rows
    gather = app.state.observer.morzer.gather
    app.state.observer.morzer.gather = lambda kept, now: (gather(kept, now)[0], {"r2": (
        "its row does not verify against the roster's key: no key the roster names produced these bytes (a document "
        "is encrypted only to a machine whose row the roster's key signed); its facts of 0 h ago stand in, for 24 h "
        "at most")})
if rollout:
    fake = app.state.observer.morzer

    def rollout_rows() -> dict:
        """Each machine's row: its newest document applied, and on 0.29.0 once one named it; but r1's update
        fails, and it keeps the document before."""
        applied, got = dict(serials), set()
        for i, (n, d, _) in enumerate(fake.sent):
            got |= {n} if d.get("release") == {"version": "0.29.0"} else set()
            applied[n] = applied[n] if n == "r1" and n in got else 101 + i
        rows = {n: on("0.29.0" if n in got and n != "r1" else "0.28.0", applied[n]) for n in read}
        if "r1" in got:
            rows["r1"]["operation"] = {"kind": "update", "outcome": "failed", "at": ago(0)}
        return rows

    fake.rows = rollout_rows
# Each channel's newest and tags, as the registry would answer: nothing leaves for ghcr.io. acme-dns's and the
# cover apps' are dotdash-utils'.
utils = "0.5.0" if cover else "0.4.0"
app.state.releases.tags = lambda repo: (["0.4.0", utils] if "dotdash-utils" in repo else
                                        ["0.26.0", "0.26.1", "0.29.0" if rollout else "0.27.0"])
app.state.releases.read = lambda repo, seen: ReleaseInfo(version=utils if "dotdash-utils" in repo else
                                                         "0.29.0" if rollout else "0.27.0",
                                                         released_at=1796292000, rollback_safe=True, unattended=True)
print(f"Set up with this one-time code: {vault.code}", file=sys.stderr, flush=True)
uvicorn.run(app, host=HOST, port=port)
