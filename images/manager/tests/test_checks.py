"""Checks: each rule's states from what the manager holds, its evidence, the
machines it names, and never a credential."""

import asyncio
import time

from dotdash_manager.adapters import sealed
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.adapters.sealed import FLOOR
from dotdash_manager.app.aggregate import Aggregate, Copy, Dismissal, Kept, Outcome, Published, Settings
from dotdash_manager.app.checks import WEEK, Check, checks, fingerprint, mark
from dotdash_manager.app.cleanip import IpCheck, Ips
from dotdash_manager.app.ipapi import IpapiCheck
from dotdash_manager.app.login import Factors
from dotdash_manager.app.observe import Observer
from dotdash_manager.core.roster import loads
from test_observe import ROSTER, facts, unlocked

NOW = 1_800_000_000
DAY = 86400
CRED = "access_key_id: AKIA-hidden\nsecret_access_key: hidden-secret\n"


def row(**kw) -> dict:
    """A machine's row as the adapter keeps it: fresh, backed up, current."""
    return {"age": "1m", "stale": False, "services": 3, "running": 3, "problem": "", "version": "0.25.0",
            "morzer": "0.21.0", "staged": None, "facts_problem": None, "published_at": None, "drift": 0,
            "operation": None, "backup": {"targets": 1, "last_at": "2027-01-15T07:00:00Z", "pushed_at": None,
                                          "problem": None},
            "sync": {"enabled": True, "applied": {"serial": 3}, "refused": None, "release": None}, **kw}


def healthy() -> Aggregate:
    roster = loads(ROSTER)
    names = [m.name for m in roster.machines]
    net = Aggregate(authority=Authority(target="s3://b/net", key="RWsecret", identity="AGE-SECRET-KEY-1X",
                                        credentials=CRED),
                    live=Copy(roster=roster), draft=Copy(roster=roster),
                    settings=Settings(recovery="age1" + "q" * 58, mirror="s3://m/net", telegram_token="1:" + "a" * 30,
                                      telegram_chat="-100"),
                    login=Factors(passkeys=[], recovery_codes=["x"] * 8),
                    verified={w: Outcome(at=NOW - DAY, ok=True, said=f"opens in {w}") for w in ("bucket", "mirror")})
    o = net.observed
    o.at = NOW
    o.rows = {n: row() for n in names}
    o.facts = {n: Kept(id="i", at=NOW, facts={**f, "cert_days": 60}) for n, f in facts(net).items()}
    o.published = {m.name: Published(id=m.id, serial=3, at=NOW, expires_at=NOW + 30 * DAY, digest="d", document={})
                   for m in roster.machines}
    return net


def run(net: Aggregate, origin: str | None = None, **kw) -> dict:
    snap = Outcome(at=NOW - 3600, ok=True, said="kept")
    args = {"local": snap, "bucket": snap, "mirror": snap, "newest": NOW - 3600, "unlisted": {}, **kw}
    return {c.key: c for c in checks(net, args["local"], args["bucket"], args["mirror"], args["newest"], origin,
                                     NOW + 3600, args["unlisted"])}


def test_a_healthy_fleet_passes_but_for_the_shared_credential_and_says_what_it_judged():
    got = run(healthy())
    states = {k: c.state for k, c in got.items()}
    assert states.pop("credentials") == "warning", "every machine uses the manager's credential"
    assert set(states.values()) == {"pass"}, states
    assert got["credentials"].machines == ["a1", "c1", "r1", "r2"]
    assert "hidden" not in repr(got), "never a credential"
    assert got["exposure"].said.startswith("Served on localhost alone")


def test_an_empty_manager_fails_where_it_must_and_judges_no_machine():
    got = run(Aggregate(), local=None, bucket=None, mirror=None, newest=None,
              unlisted={"bucket": "no bucket set up yet"})
    assert (got["authority"].state, got["recovery-kit"].state, got["snapshot"].state) == ("fail", "fail", "warning")
    assert got["bucket"].state == "unknown" and got["mirror"].state == "warning" and got["alerts"].state == "warning"
    assert not {"rows", "machine-backups", "credentials", "verified-bucket"} & set(got)


def test_each_machine_rule_names_its_machines():
    net = healthy()
    o = net.observed
    del o.rows["c1"]
    o.rows["r1"] = row(stale=True, version="0.24.0", morzer="0.20.0", drift=2,
                       backup={"targets": 1, "last_at": "2027-01-10T07:00:00Z", "problem": None},
                       sync={"enabled": True, "applied": {"serial": 3}, "refused": {"serial": 4}, "release": None})
    o.rows["r2"] = row(backup=None, sync={"enabled": True, "applied": {"serial": 3}, "refused": None,
                                          "release": {"state": "refused", "why": "not-allowed"}})
    o.facts["a1"] = Kept(id="i", at=NOW, facts={**o.facts["a1"].facts, "cert_days": 5})
    o.problems = {"r2": "its facts are refused"}
    got = run(net)
    expect = {"rows": ("warning", ["c1"]), "stale": ("warning", ["r1"]), "refused": ("fail", ["r1"]),
              "drift": ("warning", ["r1"]), "releases": ("warning", ["r1", "r2"]), "morzer": ("warning", ["r1"]),
              "certificates": ("fail", ["a1"]), "facts": ("warning", ["r2"]),
              "release-control": ("warning", ["r2"]), "machine-backups": ("fail", ["r2", "r1"])}
    assert {k: (got[k].state, got[k].machines) for k in expect} == expect
    assert got["releases"].said == "relays run 0.24.0 (r1), 0.25.0 (r2)"
    assert got["machine-backups"].said.startswith("No backup target, or its last backup failed: r2; no backup in 2")


def test_a_canary_or_client_machine_is_not_asked_to_back_up():
    """Its ticket makes it again, and its ids live in the manager: only servers and relays count."""
    net = healthy()
    net.observed.rows["c1"] = row(backup=None)
    got = run(net)["machine-backups"]
    assert (got.state, got.machines, got.said) == ("pass", [], "All 3 machines backed up within 2 days")


def test_recovery_says_each_copy_and_each_verify_on_its_own():
    net = healthy()
    net.verified = {"bucket": Outcome(at=NOW - 30 * DAY, ok=True, said="old"),
                    "mirror": Outcome(at=NOW, ok=False, said="snapshot-x in the mirror does not open: CoreException")}
    got = run(net, bucket=Outcome(at=NOW, ok=False, said="skipped: PUT refused"), newest=NOW - 5 * DAY)
    assert (got["verified-bucket"].state, got["verified-mirror"].state) == ("warning", "fail")
    assert got["verified-mirror"].said.endswith("does not open: CoreException")
    assert (got["bucket"].state, got["bucket"].said, got["snapshot"].state) == ("fail", "skipped: PUT refused", "warning")
    net.verified = {}
    assert run(net)["verified-bucket"].said == "Never verified"


def test_the_manager_rules_hold_updates_documents_and_sign_in():
    net = healthy()
    net.live = net.live.model_copy(update={"roster": net.live.roster.model_copy(update={"hold_updates": True})})
    net.login = Factors(totp=None, recovery_codes=["x"])
    net.observed.published["a1"] = Published(id="inst_A1", serial=3, at=NOW, expires_at=NOW + 2 * DAY, digest="d",
                                             document={})
    got = run(net, origin="https://m.example.org")
    assert got["release-control"].state == "warning" and got["release-control"].said.startswith("Every machine's")
    assert got["exposure"].state == "unknown" and "https://m.example.org" in got["exposure"].said
    assert (got["expiry"].state, got["expiry"].machines) == ("warning", ["a1"])
    assert "sign-in" not in got, "no factor yet: nothing to come back to"


def test_the_checks_and_verify_routes(tmp_path):
    from test_api import signed_up, started

    with started(tmp_path) as c:
        signed_up(c)
        got = {k["key"]: k["state"] for k in c.get("/api/checks").json()}
        assert got["authority"] == "fail" and got["exposure"] == "pass"
        r = c.post("/api/backups/verify")
        assert r.status_code == 200 and r.json()["verified"] == {}, "no bucket, no mirror: nothing to read back"


def test_a_dismissal_holds_until_the_check_says_anything_else_or_its_time_runs_out():
    warn = Check(key="alerts", area="manager", state="warning", title="Someone is told", said="No alerts")

    def kept(until: str, release: str = "0.26.0", c: Check = warn) -> dict:
        return {"alerts": Dismissal(until=until, at=NOW, fingerprint=fingerprint(c), release=release)}

    def aside(c: Check, dismissed: dict, release: str = "0.26.0", now: int = NOW + 60) -> bool:
        return mark([c], dismissed, release, now)[0].dismissed is not None

    assert aside(warn, kept("change")) and mark([warn], kept("change"), "0.26.0", NOW)[0].dismissed.until == "change"
    assert not aside(warn.model_copy(update={"said": "Alerts failed"}), kept("change")), "new words: back"
    assert not aside(warn.model_copy(update={"machines": ["a1"]}), kept("change")), "new machines: back"
    assert not aside(warn.model_copy(update={"state": "fail"}), kept("change")), "failing: back"
    unknown = warn.model_copy(update={"state": "unknown"})
    assert aside(unknown, kept("change", c=unknown)) and not aside(warn, kept("change", c=unknown)), "read again: back"
    assert aside(warn, kept("release")) and not aside(warn, kept("release"), release="0.27.0"), "next release: back"
    assert aside(warn, kept("change"), release="0.27.0"), "until it changes outlives a release"
    assert aside(warn, kept("week"), now=NOW + WEEK - 1) and not aside(warn, kept("week"), now=NOW + WEEK)
    failing = warn.model_copy(update={"state": "fail"})
    assert not aside(failing, kept("change", c=failing)), "a failing check is never set aside"
    assert not aside(warn, {}) and not aside(warn, {"other": kept("change")["alerts"]})


def test_dismissing_and_restoring_a_check(tmp_path):
    from test_api import signed_up, started

    with started(tmp_path) as c:
        signed_up(c)
        assert c.post("/api/checks/alerts/dismiss", json={"until": "week"}).status_code == 200
        got = {k["key"]: k for k in c.get("/api/checks").json()}
        assert got["alerts"]["dismissed"]["until"] == "week" and got["exposure"]["dismissed"] is None
        assert c.post("/api/checks/authority/dismiss", json={}).json()["code"] == "manager.not_dismissable", "failing"
        assert c.post("/api/checks/exposure/dismiss", json={}).status_code == 409, "passing: nothing to set aside"
        assert c.post("/api/checks/nope/dismiss", json={}).status_code == 404
        r = c.delete("/api/checks/alerts/dismiss")
        assert r.status_code == 200 and {k["key"]: k for k in r.json()}["alerts"]["dismissed"] is None
        assert c.delete("/api/checks/alerts/dismiss").status_code == 200, "restoring twice changes nothing"


def test_a_check_that_passes_drops_its_dismissal_so_it_shows_when_it_comes_back(tmp_path):
    from test_api import signed_up, started

    def alerts(c) -> dict:
        return {k["key"]: k for k in c.get("/api/checks").json()}["alerts"]

    with started(tmp_path) as c:
        signed_up(c)
        said = alerts(c)["said"]
        c.post("/api/checks/alerts/dismiss", json={"until": "change"})
        assert alerts(c)["dismissed"] is not None
        c.put("/api/alerts", json={"chat": "-100123", "token": "1:" + "a" * 30})
        assert alerts(c)["state"] == "pass" and "alerts" not in c.app.state.vault.network.dismissed, "passing: dropped"
        c.put("/api/alerts", json={"chat": None, "token": ""})
        back = alerts(c)
        assert (back["state"], back["said"], back["dismissed"]) == ("warning", said, None), "same words, shown again"


def test_diagnostics_marks_a_dismissed_check(tmp_path):
    from test_api import signed_up, started

    with started(tmp_path) as c:
        signed_up(c)
        c.post("/api/checks/alerts/dismiss", json={})
        r = c.get("/api/diagnostics")
        assert r.status_code == 200
        got = {k["key"]: k for k in r.json()["report"]["checks"]}
        assert got["alerts"]["dismissed"] is True and got["authority"]["dismissed"] is False
        assert "(dismissed)" in r.json()["markdown"]


def test_a_machine_keeping_every_attestation_is_warned_where_its_row_says():
    net = healthy()
    assert "attestations" not in run(net), "no row says: no verdict"
    keeps = lambda n, remote=500: {**row()["backup"], "attestations_kept": n, "attestations_kept_remote": remote}
    net.observed.rows |= {"a1": row(backup=keeps(500)), "r1": row(backup=keeps(None)),
                          "r2": row(backup=keeps(500, None))}
    got = run(net)["attestations"]
    fix = "On each: `sudo morzer config set retention.attestations=500 retention.attestations_remote=500`"
    assert (got.state, got.machines, got.fix) == ("warning", ["r1", "r2"], fix)
    net.observed.rows |= {"r1": row(backup=keeps(300)), "r2": row(backup=keeps(300, 300))}
    assert (run(net)["attestations"].state, run(net)["attestations"].said) == (
        "pass", "All 3 machines that say keep a bounded number")


SPREAD = """
[[group]]
name = "a"
[[group]]
name = "b"
[[server]]
name = "a1"
group = "a"
provider = "Example Host"
[[server]]
name = "a2"
group = "a"
provider = " example HOST "
[[server]]
name = "b1"
group = "b"
[[relay]]
name = "r1"
groups = ["a"]
provider = "Example Host"
[[relay]]
name = "r2"
groups = ["a"]
provider = "EXAMPLE HOST"
[[relay]]
name = "r3"
groups = ["a"]
[[relay]]
name = "r4"
groups = ["b"]
provider = "Other Host"
[[relay]]
name = "r5"
provider = "Example Host"
"""


def spread(exits: dict[str, str], **settings) -> Aggregate:
    """SPREAD live, each named server's facts carrying its exit, a proxy's."""
    net = Aggregate(live=Copy(roster=loads(SPREAD)), settings=Settings(**settings))
    net.observed.at = NOW
    net.observed.facts = {n: Kept(id="i", at=NOW, facts={"domain": f"{n}.example.net", "https_port": 443,
                                                         "exit": {"ipv4": ip, "direct": False}})
                          for n, ip in exits.items()}
    return net


def found(net: Aggregate, cleanip: dict | None = None, ipapi: dict | None = None) -> dict[str, Check]:
    return {c.key: c for c in checks(net, None, None, None, None, None, NOW, None, cleanip, ipapi)}


def test_one_exit_warns_once_every_server_with_an_exit_leaves_through_it():
    assert "one-exit" not in found(spread({"a1": "192.0.2.10"})), "one server with an exit: nothing to compare"
    got = found(spread({"a1": "192.0.2.10", "a2": "192.0.2.10"}))["one-exit"]
    assert (got.state, got.machines, got.area, got.at) == ("warning", ["a1", "a2"], "machines", NOW)
    assert got.said == ("Every server leaves through one exit, 192.0.2.10: when it fails or is blocked, every link "
                        "fails with it") and got.fix == "Give at least one server another upstream"
    got = found(spread({"a1": "192.0.2.10", "a2": "192.0.2.10", "b1": "192.0.2.20"}))["one-exit"]
    assert (got.state, got.said, got.machines, got.fix) == ("pass", "3 servers leave through 2 exits", [], None)


def test_one_exit_network_reads_cleanip_then_ipapi_and_is_absent_without_their_word():
    exits = {"a1": "192.0.2.10", "a2": "192.0.2.20", "b1": "198.51.100.30"}
    word = {ip: IpCheck(ip=ip, at=NOW, asn=64500, as_name="Example Net") for ip in exits.values()}
    assert "one-exit-network" not in found(spread(exits), word), "no CleanIP key: what it said earlier is not used"
    net = spread(exits, cleanip_key="cip_" + "c" * 16)
    assert "one-exit-network" not in found(net), "nothing read yet: absent, not ok"
    got = found(net, word)["one-exit-network"]
    assert (got.state, got.machines) == ("warning", ["a1", "a2", "b1"])
    assert got.said == "Every exit is in one network, AS64500 Example Net: when it fails or is blocked, every link " \
                       "fails with it"
    other = {"198.51.100.30": IpapiCheck(ip="198.51.100.30", at=NOW, asn=64501, as_name="Other Net")}
    del word["198.51.100.30"]
    got = found(net, word, other)["one-exit-network"]
    assert (got.state, got.machines) == ("warning", ["a1", "a2"]), "no ipapi.is key: its word is not used"
    assert got.said.endswith("every link fails with it; not looked up: 1 of 3 exits")
    net.settings = net.settings.model_copy(update={"ipapi_key": "i" * 32})
    got = found(net, word, other)["one-exit-network"]
    assert (got.state, got.said, got.machines) == ("pass", "3 exits are in 2 networks", []), "ipapi.is fills a gap"
    disagree = {"192.0.2.10": other["198.51.100.30"].model_copy(update={"ip": "192.0.2.10"})}
    assert found(net, word, disagree)["one-exit-network"].state == "warning", "CleanIP's word before ipapi.is's"
    assert "one-exit-network" not in found(net, {"192.0.2.10": word["192.0.2.10"]}), "one exit's network: nothing to compare"


def test_one_provider_compares_labels_case_folded_for_servers_and_each_relay_group():
    got = found(spread({}))
    servers, a, b = got["one-provider"], got["one-provider:a"], got["one-provider:b"]
    assert (servers.state, servers.machines, servers.title) == ("warning", ["a1", "a2"],
                                                                "Servers are at more than one provider")
    assert servers.said == "All 2 labelled servers are at Example Host: when it fails, they fail together; not " \
                           "compared, with no provider: b1"
    assert (a.state, a.machines, a.title) == ("warning", ["r1", "r2", "r5"], "Relays of a are at more than one provider")
    assert a.said.endswith("; not compared, with no provider: r3"), "r5 serves every group, so a's too"
    assert (b.state, b.said, b.machines, b.fix) == ("pass", "2 labelled relays of b are at 2 providers", [], None)
    assert a.fix == "Put one of the group's relays at another provider, and set its Provider in Edit", "no name"
    net = spread({})
    net.live = Copy(roster=loads(SPREAD.replace('provider = "Other Host"', "").replace('provider = " example HOST "', "")))
    assert not {"one-provider", "one-provider:b"} & set(found(net)), "fewer than two labelled: nothing to compare"


def test_both_callers_pass_what_cleanip_and_ipapi_said(tmp_path, monkeypatch):
    """GET /checks and the observe loop's watch, each with the lookups in memory."""
    from test_api import signed_up, started

    exits = {"a1": "192.0.2.10", "a2": "192.0.2.20"}
    keys = {"cleanip_key": "cip_" + "c" * 16, "ipapi_key": "i" * 32}
    cleanip, ipapi = Ips(), Ips()
    cleanip.checks = {"192.0.2.10": IpCheck(ip="192.0.2.10", at=NOW, asn=64500, as_name="Example Net")}
    ipapi.checks = {"192.0.2.20": IpapiCheck(ip="192.0.2.20", at=NOW, asn=64500)}
    with started(tmp_path / "api") as c:
        signed_up(c)
        net = c.app.state.vault.network
        net.live, net.observed.facts = spread(exits).live, spread(exits).observed.facts
        net.settings = net.settings.model_copy(update=keys)
        c.app.state.ips, c.app.state.ipapi = cleanip, ipapi
        got = {k["key"]: k for k in c.get("/api/checks").json()}["one-exit-network"]
        assert (got["state"], got["machines"]) == ("warning", ["a1", "a2"])

    monkeypatch.setattr(sealed, "KDF", FLOOR)

    async def main() -> dict:
        v = await unlocked(tmp_path, spread(exits, **keys))
        await Observer(v, clock=lambda: NOW, ips=cleanip, ipapi=ipapi).watch()
        return v.network.observed.checks

    assert asyncio.run(main())["one-exit-network"] == "warning"


def test_only_servers_exits_are_ever_looked_up():
    """What app.cleanip and app.ipapi are given, and the exit checks read: servers' exits alone, no relay's."""
    from dotdash_manager.app.views import exits

    net = spread({"a1": "192.0.2.10", "b1": "192.0.2.20"})
    net.observed.facts["r1"] = Kept(id="i", at=NOW, facts={"entry_host": "203.0.113.1", "exit": {"ipv4": "203.0.113.9"}})
    assert exits(net) == ["192.0.2.10", "192.0.2.20"]


def test_a_direct_or_unsaid_exit_never_reaches_a_lookup(tmp_path, monkeypatch):
    """Row 1 of spec 0005: an exit a server marks direct, maybe its own
    address, or reports unmarked (a release before the mark), is never read
    by CleanIP or ipapi.is, whatever another server says of it: not by the
    observe loop's round, nor by a key set. A proxy's exit still is."""
    from test_api import signed_up, started

    from dotdash_manager.app.views import exits, kept_exits, topology

    def marked(**settings) -> Aggregate:
        net = spread({"a1": "192.0.2.10", "a2": "192.0.2.20", "b1": "198.51.100.30"}, **settings)
        net.observed.facts["a2"].facts["exit"]["direct"] = True
        del net.observed.facts["b1"].facts["exit"]["direct"]
        # c1, in no roster yet, leaves through a proxy at a2's own address: kept all the same.
        net.observed.facts["c1"] = Kept(id="i", at=NOW, facts={"exit": {"ipv4": "192.0.2.20", "direct": False}})
        return net

    proxy = "192.0.2.10"
    assert exits(marked()) == [proxy]
    assert kept_exits({n: k.facts for n, k in marked().observed.facts.items()}) == {
        "192.0.2.20": "direct", "198.51.100.30": "unsaid"}
    nodes = {n.name: n for n in topology(marked()).servers}
    assert (nodes["a1"].exit_kept, nodes["a2"].exit_kept, nodes["b1"].exit_kept) == (None, "direct", "unsaid")

    asked: list[str] = []

    def read(ip: str, key: str, at: int):
        asked.append(ip)
        return IpCheck(ip=ip, at=at), None

    keys = {"cleanip_key": "cip_" + "c" * 16, "ipapi_key": "i" * 32}
    monkeypatch.setattr(sealed, "KDF", FLOOR)

    async def round_() -> None:
        sources = Ips(read=read), Ips(read=read, name="ipapi")
        observer = Observer(await unlocked(tmp_path, marked(**keys)), clock=lambda: NOW, ips=sources[0],
                            ipapi=sources[1])

        async def quiet() -> bool:
            return False

        observer._observe = quiet
        await observer.observe()
        await asyncio.gather(*(s.task for s in sources))

    asyncio.run(round_())
    assert asked == [proxy, proxy], "the observe loop's round: CleanIP and ipapi.is, the proxy's exit alone"

    asked.clear()
    with started(tmp_path / "api") as c:
        signed_up(c)
        net = c.app.state.vault.network
        net.live, net.observed.facts = marked().live, marked().observed.facts
        c.app.state.ips, c.app.state.ipapi = Ips(read=read), Ips(read=read, name="ipapi")
        assert c.put("/api/cleanip", json={"key": keys["cleanip_key"]}).status_code == 200
        assert c.put("/api/ipapi", json={"key": keys["ipapi_key"]}).status_code == 200
        for s in (c.app.state.ips, c.app.state.ipapi):
            while not s.task.done():
                time.sleep(0.01)
    assert asked == [proxy, proxy], "a key set: the proxy's exit alone"
