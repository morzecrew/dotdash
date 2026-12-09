"""Checks: each rule's states from what the manager holds, its evidence, the
machines it names, and never a credential."""

from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app.aggregate import Aggregate, Copy, Dismissal, Kept, Outcome, Published, Settings
from dotdash_manager.app.checks import WEEK, Check, checks, fingerprint, mark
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
