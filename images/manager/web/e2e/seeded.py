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
to a1 is 22 (r1's own fetch through it 54).

With updating, a1 mid-update: its row written 3 minutes into it counts no
services, so r1's leg to a is down meanwhile; and r2's facts read last as a
row that doesn't verify, its facts kept standing in.

Usage: seeded.py <data> <port> <web> [cdns|latency|updating]
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))

import uvicorn  # noqa: E402
from dotdash_manager.adapters.morzer import Authority  # noqa: E402
from dotdash_manager.api.app import HOST, create_app  # noqa: E402
from dotdash_manager.app.aggregate import Aggregate, Copy, Settings  # noqa: E402
from dotdash_manager.app.releases import ReleaseInfo  # noqa: E402
from dotdash_manager.core.roster import loads  # noqa: E402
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
data.mkdir(mode=0o700, parents=True, exist_ok=True)
if cdns:
    roster = SUB.replace('watches = "r1"', 'watches = ["r1", "r2"]') + CDNS
    live = Copy(roster=loads(roster))
    seed = Aggregate(live=live, draft=Copy(roster=loads(roster), keys=live.keys, ids=live.ids),
                     settings=Settings(auto_apply=False, recovery=RECIPIENT))
else:
    seed = network()
seed.authority = Authority(target=(data / "bucket").as_uri(), key="k", identity="i")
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
if latency:
    read["a1"] |= {"upstreams": {"upstream-0": {"alive": True, "delay_ms": 96}}}
    read["r1"] |= {"groups": {"a": {"state": "live", "servers": {"a1.example.net": True},
                                    "ms": {"a1.example.net": 54}}}}
    read["c1"] |= {"checked_at": int(time.time()), "direct_ms": 41}
    read["c1"]["targets"]["r1@a"] |= {"paths": {"xhttp": True, "reality": False}, "latency_ms": {"xhttp": 168},
                                      "first_ms": {"xhttp": 412}, "hop_ms": 50}

if updating:
    read["r1"] |= {"groups": {"a": {"state": "down", "servers": {"a1.example.net": False}, "devices": 2}}}

app = create_app(data, port, web)
vault, setup = app.state.vault, app.state.vault.setup


async def seeded(code, passphrase, keyring, net=None):
    await setup(code, passphrase, keyring, net or seed)


vault.setup = seeded
app.state.observer.morzer = Fake(read)
if cdns:
    app.state.observer.morzer.rows_ = {"r2": {**row(), "version": "0.28.0"}}
if latency:
    app.state.observer.morzer.rows_ = {n: {**row(), "version": "0.29.0"} for n in read}
if updating:
    ago = lambda s: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - s))  # noqa: E731
    rows = {n: {**row(), "version": "0.29.0", "published_at": ago(60)} for n in read}
    rows["a1"] |= {"services": None, "running": None, "problem": "cannot count its services",
                   "operation": {"kind": "update", "outcome": "running", "at": ago(240)}}
    app.state.observer.morzer.rows_ = rows
    gather = app.state.observer.morzer.gather
    app.state.observer.morzer.gather = lambda kept, now: (gather(kept, now)[0], {"r2": (
        "its row does not verify against the roster's key: no key the roster names produced these bytes (a document "
        "is encrypted only to a machine whose row the roster's key signed); its facts of 0 h ago stand in, for 24 h "
        "at most")})
# Each channel's newest, as the registry would answer: nothing leaves for ghcr.io.
app.state.releases.read = lambda repo, seen: ReleaseInfo(version="0.27.0", released_at=1796292000, rollback_safe=True,
                                                         unattended=True)
print(f"Set up with this one-time code: {vault.code}", file=sys.stderr, flush=True)
uvicorn.run(app, host=HOST, port=port)
