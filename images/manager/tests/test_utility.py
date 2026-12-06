"""acme-dns as a machine the manager follows: the roster's utility, its
token, its document and install, and the manager's own look at it."""

import pytest

from dotdash_manager import Refused
from dotdash_manager.app import acme, apply, checks, draft
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Observed, Probe
from dotdash_manager.app.views import machines
from dotdash_manager.core import alerts, join, takeover
from dotdash_manager.core import keys as state
from dotdash_manager.core.render import render
from dotdash_manager.core.roster import loads

ROSTER = """
[[group]]
name = "a"
devices = ["phone"]

[[server]]
name = "a1"

[[utility]]
name = "ns"
id = "inst_NS"
key = "RWn"
"""
FACTS = {"zone": "auth.example.org", "nameserver": "ns.example.org", "address": "192.0.2.53",
         "api_tls": "letsencrypt", "token": False}


def test_the_network_has_one_acme_dns():
    with pytest.raises(Refused, match="second acme-dns"):
        loads(ROSTER + '\n[[utility]]\nname = "ns2"\n')


def test_its_document_brings_its_token_once_its_facts_say_it_takes_one():
    net = loads(ROSTER)
    st = state.fill(net)
    token = st["passwords"]["ns"]
    assert len(token) == 43 and state.fill(net, st)["passwords"]["ns"] == token
    docs, waiting = render(net, st, {"ns": FACTS})
    assert docs["ns"] == {"secrets": {"register_token": token}}
    # One released before 0.4.0 publishes no facts, and doesn't manage register_token.
    docs, waiting = render(net, st, {})
    assert "ns" not in docs and "ns: waits for its facts, which acme-dns publishes from dotdash-utils 0.4.0 on" in waiting


def test_its_release_goes_in_its_document_as_any_machines():
    c = Copy(roster=loads(ROSTER.replace('key = "RWn"', 'key = "RWn"\nrelease = "hold"')))
    o = Observed(rows={"ns": {"morzer": "0.21.0"}})
    assert apply.documents(c, {"ns": FACTS}, o)[0]["ns"]["release"] == {"hold": True}


def test_an_acme_dns_taken_over_joins_and_gets_a_token_of_the_managers():
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(ROSTER.split("[[utility]]")[0]))
    script = takeover.command("utility")
    assert "/run/dotdash-acme-dns/secrets/$n" in script and "register_token" in script
    got = takeover.read("dotdash-read utility\ndotdash-read-end\n", "utility")
    assert draft.take_over(net, "ns", "utility", got, ("inst_NS", "RWn"), None, None, None) == []
    assert net.draft.roster.find("ns").joined and len(net.draft.passwords["ns"]) == 43


def test_a_fresh_acme_dns_is_installed_with_its_zone_address_and_nameserver():
    m = loads(ROSTER).find("ns")
    script = join.script(m, "s3://b", "RWauth", "age1r", "age1k", None, "auth.example.org",
                         address="192.0.2.53", nameserver="ns.example.org")
    assert "oci://ghcr.io/morzecrew/dotdash-utils/acme-dns:stable" in script
    assert "--domain auth.example.org \\\n  --set address=192.0.2.53 \\\n  --set nameserver=ns.example.org" in script
    assert "morzer --product dotdash-acme-dns" in script and "05:00:00 UTC" in script
    lacking = join.script(m, "s3://b", "RWauth", "age1r", "age1k", None, "auth.example.org")
    assert "installing it needs its zone, address and nameserver" in lacking


def test_the_zone_is_skipped_behind_the_managers_proxy(monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    assert acme._zone(FACTS) == "skipped"
    assert acme.api_url(FACTS) == "https://auth.example.org"
    assert acme.api_url({**FACTS, "api_tls": "none"}) == "http://auth.example.org:443"


def test_an_acme_dns_that_stops_answering_alerts_fails_its_check_and_shows_why():
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(ROSTER))
    o = net.observed = Observed(at=100, facts={"ns": Kept(id="inst_NS", at=100, facts=FACTS)},
                                probes={"ns": Probe(at=100, api="no answer: ConnectTimeout", dns="ok")})
    roster = net.live.roster
    assert alerts.states(roster, o, {"ns": FACTS}, {})["ns acme-dns"] == "api"
    assert alerts.lines(roster, [("ns acme-dns", None, "api")]) == [
        "utility ns: its API doesn't answer: certificates under acme-dns don't renew"]
    check = next(c for c in checks.machines(net) if c.key == "acme-dns")
    assert (check.state, check.said, check.machines) == ("fail", "ns: its API no answer: ConnectTimeout", ["ns"])
    view = next(m for m in machines(net) if m.name == "ns")
    assert view.groups == [] and view.product == "acme-dns" and view.acme_dns.api == "https://auth.example.org"
    assert (view.acme_dns.api_state, view.acme_dns.zone_state) == ("no answer: ConnectTimeout", "ok")

    # Back, its certificate near its end: the API's alert is fine again, the certificate's warns.
    o.probes = {"ns": Probe(at=160, api="ok", dns="ok", cert_days=3)}
    now = alerts.states(roster, o, {"ns": FACTS}, {"ns acme-dns": ["api", 100]})
    assert "ns acme-dns" not in now and now["ns cert"] == "expiring"
    assert next(c for c in checks.machines(net) if c.key == "certificates").machines == ["ns"]
    # A round that didn't probe it keeps what was alerted.
    o.probes = {}
    assert alerts.states(roster, o, {}, {"ns acme-dns": ["api", 100]})["ns acme-dns"] == "api"
