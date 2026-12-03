"""Checks: each rule's states from what the manager holds, its evidence, the
machines it names, and never a credential."""

from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Outcome, Published, Settings
from dotdash_manager.app.checks import checks
from dotdash_manager.app.login import Factors
from dotdash_manager.core.roster import loads
from test_observe import ROSTER, facts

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
    args = {"local": snap, "bucket": snap, "mirror": snap, "newest": NOW - 3600, **kw}
    return {c.key: c for c in checks(net, args["local"], args["bucket"], args["mirror"], args["newest"], origin,
                                     NOW + 3600)}


def test_a_healthy_fleet_passes_but_for_the_shared_credential_and_says_what_it_judged():
    got = run(healthy())
    states = {k: c.state for k, c in got.items()}
    assert states.pop("credentials") == "warning", "every machine uses the manager's credential"
    assert set(states.values()) == {"pass"}, states
    assert got["credentials"].machines == ["a1", "c1", "r1", "r2"]
    assert "hidden" not in repr(got), "never a credential"
    assert got["exposure"].said.startswith("Served on localhost alone")


def test_an_empty_manager_fails_where_it_must_and_judges_no_machine():
    got = run(Aggregate(), local=None, bucket=None, mirror=None, newest=None)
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
              "release-control": ("warning", ["r2"]), "machine-backups": ("fail", ["r2", "r1", "c1"])}
    assert {k: (got[k].state, got[k].machines) for k in expect} == expect
    assert got["releases"].said == "relays run 0.24.0 (r1), 0.25.0 (r2)"
    assert got["machine-backups"].said.startswith("No backup target, or its last backup failed: r2; no backup in 2")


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
