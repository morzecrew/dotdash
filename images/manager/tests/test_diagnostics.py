"""Diagnostics: an allowlisted report, machines and groups by pseudonym, and
nothing that names or reaches the fleet."""

from dotdash_manager.app import deployments, diagnostics, views
from dotdash_manager.app.aggregate import Kept
from dotdash_manager.app.checks import checks
from dotdash_manager.app.cleanip import IpCheck
from test_checks import NOW, healthy, row, spread


def strings(value) -> list[str]:
    if isinstance(value, dict):
        return [*value.keys(), *(s for v in value.values() for s in strings(v))]
    if isinstance(value, list):
        return [s for v in value for s in strings(v)]
    return [value] if isinstance(value, str) else []


def test_the_report_names_no_machine_group_address_or_credential():
    net = healthy()
    o = net.observed
    o.facts["a1"] = Kept(id="inst_A1", at=NOW, facts={**o.facts["a1"].facts, "domain": "a1.secret-zone.example"})
    o.facts["r1"] = Kept(id="inst_R1", at=NOW, facts={**o.facts["r1"].facts, "entry_host": "198.51.100.77",
                                                      "site": "www.secret-site.example"})
    o.rows["r1"] = row(backup={"targets": 1, "last_at": "2027-01-15T07:00:00Z", "pushed_at": None,
                               "problem": "s3.bucket-host.example: 403"},
                       facts_problem="refused at r1.secret-zone.example")
    o.health = {"r1": {"paths": {"reality": 0, "cdn:edge.secret-cdn.example": 3}}}
    a1 = net.live.roster.find("a1")
    deployments.record(o, "publish", NOW - 60, [deployments.shipped(a1, 9, None, ["secrets relays r1: added"])], 4)
    machines = views.machines(net)
    found = checks(net, None, None, None, None, "https://mgr.secret-zone.example", NOW)
    rep = diagnostics.report(net, machines, found, "0.25.0", "https://mgr.secret-zone.example", NOW)
    text = diagnostics.markdown(rep)
    said = set(strings(rep))
    names = {"a1", "r1", "r2", "c1", "a", "phone"}
    assert not names & said, names & said
    secret = ["secret-zone", "secret-cdn", "secret-site", "bucket-host", "198.51.100", "203.0.113", "s3://", "inst_",
              "RW", "AGE-SECRET", "AKIA", "age1", "example"]
    assert not [s for s in secret if s in repr(rep) or s in text]
    by = {m["machine"]: m for m in rep["machines"]}
    assert set(by) == {"server-1", "relay-1", "relay-2", "canary-1"} and by["canary-1"]["watches"] == ["relay-1"]
    assert by["relay-1"]["backup"]["problem"] is True and by["relay-1"]["problems"] == 1, "said, never its text"
    assert by["relay-1"]["paths"] == {"reality": "ok"} and sum(by["relay-1"]["other_paths"].values()) == 1
    assert rep["manager_settings"]["served_at_a_name"] is True and rep["network"]["groups"] == 1
    assert {c["key"]: c["machines"] for c in rep["checks"]}["credentials"] == ["canary-1", "relay-1", "relay-2",
                                                                              "server-1"]
    assert text.startswith("# dotdash-manager diagnostics") and "### relay-1" in text
    assert rep["deployments"] == [{"age": 60, "cause": "publish", "revision": 4, "machines": {"sent": 1}}]


def test_the_shared_failure_checks_export_their_group_by_pseudonym_and_no_exit_or_provider():
    net = spread({"a1": "192.0.2.10", "a2": "192.0.2.10", "b1": "192.0.2.20"}, cleanip_key="cip_" + "c" * 16)
    word = {ip: IpCheck(ip=ip, at=NOW, asn=64500, as_name="Secret Net") for ip in ("192.0.2.10", "192.0.2.20")}
    found = checks(net, None, None, None, None, None, NOW, None, word)
    rep = diagnostics.report(net, views.machines(net), found, "0.25.0", None, NOW)
    got = {c["key"]: c for c in rep["checks"] if c["key"].startswith("one-")}
    assert set(got) == {"one-exit", "one-exit-network", "one-provider", "one-provider:group-1", "one-provider:group-2"}
    assert got["one-provider:group-1"] == {"key": "one-provider:group-1", "area": "machines", "state": "warning",
                                           "dismissed": False, "machines": ["relay-1", "relay-2", "relay-5"],
                                           "fix": "Put one of the group's relays at another provider, and set its "
                                                  "Provider in Edit"}
    text = repr(rep) + diagnostics.markdown(rep)
    assert not [s for s in ("192.0.2.", "Secret Net", "Example Host", "Other Host", "one-provider:a") if s in text]


def test_pseudonyms_are_stable_by_kind_then_name():
    net = healthy()
    first = diagnostics.pseudonyms(views.machines(net), ["a"])
    assert first == {"a1": "server-1", "r1": "relay-1", "r2": "relay-2", "c1": "canary-1", "a": "group-1"}
    assert diagnostics.pseudonyms(list(reversed(views.machines(net))), ["a"]) == first


def test_the_route_gives_the_pseudonyms_beside_the_report_never_in_it(tmp_path):
    from test_api import signed_up, started

    with started(tmp_path) as c:
        signed_up(c)
        c.app.state.vault.network = healthy()
        got = c.get("/api/diagnostics").json()
    assert got["aliases"] == {"a1": "server-1", "r1": "relay-1", "r2": "relay-2", "c1": "canary-1", "a": "group-1"}
    assert "aliases" not in got["report"] and not {"a1", "r1", "r2", "c1"} & set(strings(got["report"]))
