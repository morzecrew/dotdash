"""acme-dns as a machine the manager follows: the roster's utility, its
token, its document and install, the manager's own look at it, and the
parents' registrations."""

import base64
import json
from types import SimpleNamespace

import dns.resolver
import httpx
import pytest

from dotdash_manager import Refused
from dotdash_manager.app import acme, apply, checks, tickets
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


HELD = "h" * 40


def taken(net: Aggregate, token: str | None) -> list[str]:
    """acme-dns ns taken over by its ticket, holding token (None: a release
    before 0.4.0, which renders none): what its result says."""
    line = "" if token is None else f"secret register_token {base64.b64encode(token.encode()).decode()}\n"
    out = f"dotdash-read utility\n{line}dotdash-read-end\ndotdash-joined ns inst_NS RWn\n"
    return tickets.settle(net, tickets.Ticket("ns", "takeover", "utility", None, {}, 0), out, 100)


def test_an_acme_dns_taken_over_keeps_its_register_token_so_its_first_document_changes_nothing():
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(ROSTER.split("[[utility]]")[0]))
    script = takeover.command("utility")
    assert "/run/dotdash-acme-dns/secrets/$n" in script and "register_token" in script
    said = taken(net, HELD + "\n")
    assert said[0] == "ns: taken over as inst_NS, a utility kept as it is" and len(said) == 2
    assert net.draft.roster.find("ns").joined and net.draft.passwords["ns"] == HELD
    net.observed.facts = {"ns": Kept(id="inst_NS", at=100, facts=FACTS)}
    ns = next(m for m in apply.preview(net)[0].machines if m.name == "ns")
    assert (ns.state, ns.against, ns.changes) == ("first", "reported", [])
    # Taken over again, it is read again, and keeps its place.
    assert taken(net, HELD) == said and net.draft.passwords["ns"] == HELD

    # Unset, the manager's own goes in its first document; one too short too, said.
    short = "- its register_token is shorter than 32 characters or more than one word: its first document brings the "
    for token, more in ("", []), ("short", [short + "manager's own"]):
        net.live = net.draft = Copy(roster=loads(ROSTER.split("[[utility]]")[0]))
        assert taken(net, token)[1:-1] == more and len(net.draft.passwords["ns"]) == 43
    # A release before 0.4.0 joins, and is told to update.
    net.live = net.draft = Copy(roster=loads(ROSTER.split("[[utility]]")[0]))
    assert "before 0.4.0, which publishes no facts" in taken(net, None)[1]


def test_acme_dns_taken_over_brings_in_what_its_servers_held_as_acme_dns_whichever_came_first():
    from dotdash_manager.app.aggregate import Published, Reported

    a1 = ROSTER.split("[[utility]]")[0].replace('name = "a1"', 'name = "a1"\nid = "inst_A1"\nkey = "RWa"')
    held = Reported(id="inst_A1", at=1, document={"secrets": {"acme_dns": json.dumps(REG)}})
    # The servers first, their facts in: acme-dns's takeover brings their acme_dns in.
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(a1))
    net.observed = Observed(facts={"a1": Kept(id="inst_A1", at=1, facts={"domain": "x7.s.example.net"})},
                            reported={"a1": held})
    assert "- a1: its acme_dns is s.example.net's registration from now on" in taken(net, HELD)[1]
    assert net.settings.registrations["s.example.net"].fulldomain == FULL
    assert tickets.gather(net) == [], "one held stays"

    # acme-dns first: a server taken over before its facts are in brings it once they are, at a round.
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(a1 + '\n[[utility]]\nname = "ns"\nid = "inst_NS"\nkey = "RWn"\n'))
    net.observed = Observed(reported={"a1": held})
    waits = "a1: its acme_dns comes in as its parent's registration once its facts, which name its parent, are in"
    assert tickets.gather(net) == [waits] and not net.settings.registrations
    net.observed.facts = {"a1": Kept(id="inst_A1", at=1, facts={"domain": "x7.s.example.net"})}
    tickets.gather(net)
    assert net.settings.registrations["s.example.net"].fulldomain == FULL
    # Once a document went to it, what it held then is no longer what it holds: nothing more from it.
    net.settings = net.settings.model_copy(update={"registrations": {}})
    net.observed.published = {"a1": Published(id="inst_A1", serial=1, at=2, expires_at=3, digest="d", document={})}
    assert tickets.gather(net) == [] and not net.settings.registrations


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


# --- Parents: their registrations, CNAMEs and the machines under them ------------------------------------------------

REG = {"username": "0b9e0c4e-8f43-4a0e-9a4f-3c1c2f4e9b10", "password": "p" * 40,
       "subdomain": "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "server_url": "https://auth.example.org"}
FULL = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d.auth.example.org"


def test_a_machines_parent_is_its_domain_but_its_first_label_under_acme_dns():
    assert acme.parent_of({"domain": "x7.s.example.net", "cert_issuer": "acme-dns"}, "server") == "s.example.net"
    assert acme.parent_of({"site": "r1.s.example.net", "cert_issuer": "acme-dns"}, "relay") == "s.example.net"
    # A two-label one takes its own name's certificate; acme, or a release before cert_issuer in its facts, none.
    assert acme.parent_of({"domain": "example.net", "cert_issuer": "acme-dns"}, "server") is None
    assert acme.parent_of({"domain": "x7.s.example.net", "cert_issuer": "acme"}, "server") is None
    assert acme.parent_of({"domain": "x7.s.example.net"}, "server") is None


def test_a_registration_pasted_is_registers_line_or_a_machines_acme_dns():
    printed = f"On each server…:\n\n{json.dumps(REG)}\n\nWith every parent registered, close registration again"
    assert acme.parse(printed).fulldomain == FULL
    assert acme.parse(json.dumps({**REG, "fulldomain": "other.auth.example.org"})).fulldomain == "other.auth.example.org"
    assert json.loads(acme.secret(acme.parse(json.dumps(REG)))) == REG
    with pytest.raises(Refused, match="password is missing or malformed"):
        acme.parse(json.dumps({**REG, "password": "short"}))
    with pytest.raises(Refused, match="paste the JSON line"):
        acme.parse("_acme-challenge.s.example.net. CNAME x.auth.example.org.")


def test_the_manager_registers_with_its_token_and_says_why_not(monkeypatch):
    asked = []

    def post(url, headers, timeout):
        asked.append((url, headers))
        if headers["Authorization"] != "Bearer tok":
            return httpx.Response(403, request=httpx.Request("POST", url))
        return httpx.Response(201, json={**REG, "fulldomain": FULL, "allowfrom": []}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
    r = acme.register(FACTS, "tok")
    assert (r.fulldomain, r.server_url, asked[0][0]) == (FULL, "https://auth.example.org", "https://auth.example.org/register")
    with pytest.raises(Refused, match="refused the manager's token"):
        acme.register(FACTS, "wrong")


def test_a_cname_is_ok_only_pointing_at_its_registration(monkeypatch):
    def resolve(name, kind, lifetime):
        assert (name, kind) == ("_acme-challenge.s.example.net", "CNAME")
        return [SimpleNamespace(target=f"{FULL.upper()}.")]

    monkeypatch.setattr(dns.resolver, "resolve", resolve)
    assert acme.challenge("s.example.net", FULL) == "ok"
    assert acme.challenge("s.example.net", "other.auth.example.org") == f"points at {FULL}"
    monkeypatch.setattr(dns.resolver, "resolve", lambda *a, **k: (_ for _ in ()).throw(dns.resolver.NXDOMAIN()))
    assert acme.challenge("s.example.net", FULL) == "missing"


def test_machines_under_a_parent_get_its_registration_once_its_cname_pointed_at_it():
    from test_apply import SUB
    from test_observe import facts as facts_of

    c = Copy(roster=loads(SUB + '\n[[utility]]\nname = "ns"\n'))
    net = Aggregate(live=c, draft=c)
    f = {**facts_of(net), "ns": FACTS}
    f["a1"] = {**f["a1"], "domain": "x7.s.example.net", "cert_issuer": "acme-dns"}
    docs, waiting, _ = apply.documents(c, f, Observed())
    assert "acme_dns" not in docs["a1"]["secrets"]
    assert "a1: gets acme_dns once the manager holds a registration for s.example.net: acme-dns's page" in waiting
    r = acme.parse(json.dumps(REG))
    docs, waiting, _ = apply.documents(c, f, Observed(), registrations={"s.example.net": r})
    assert f"a1: gets acme_dns once _acme-challenge.s.example.net points at {FULL}" in waiting
    docs, waiting, _ = apply.documents(c, f, Observed(), registrations={
        "s.example.net": r.model_copy(update={"verified_at": 100})})
    assert json.loads(docs["a1"]["secrets"]["acme_dns"]) == REG and not [w for w in waiting if "acme_dns" in w]
    # Still under Let's Encrypt over HTTP, it gets the registration too, so switching cert_issuer finds it in place;
    # a release whose facts name no cert_issuer (before 0.31, no acme_dns secret) does not, and none waits.
    verified = {"s.example.net": r.model_copy(update={"verified_at": 100})}
    f["a1"] = {**f["a1"], "cert_issuer": "acme"}
    docs, waiting, _ = apply.documents(c, f, Observed(), registrations=verified)
    assert json.loads(docs["a1"]["secrets"]["acme_dns"]) == REG
    assert "acme_dns" not in apply.documents(c, f, Observed())[0]["a1"]["secrets"]
    assert not [w for w in apply.documents(c, f, Observed())[1] if "acme_dns" in w]
    f["a1"] = {k: v for k, v in f["a1"].items() if k != "cert_issuer"}
    assert "acme_dns" not in apply.documents(c, f, Observed(), registrations=verified)[0]["a1"]["secrets"]
    f["a1"] = {**f["a1"], "cert_issuer": "acme-dns"}

    # The check says what is left: a CNAME to add, then one that pointed and no longer does.
    net.observed = Observed(facts={n: Kept(id="i", at=1, facts=v) for n, v in f.items()},
                            cnames={"s.example.net": "missing"})
    net.settings = net.settings.model_copy(update={"registrations": {"s.example.net": r}})
    check = next(x for x in checks.machines(net) if x.key == "acme-dns-parents")
    assert (check.state, check.machines) == ("warning", ["a1"])
    assert check.said == f"to add: _acme-challenge.s.example.net missing, not {FULL}"
    net.settings = net.settings.model_copy(update={"registrations": {
        "s.example.net": r.model_copy(update={"verified_at": 100})}})
    assert next(x for x in checks.machines(net) if x.key == "acme-dns-parents").state == "fail"


def test_install_under_acme_dns_carries_its_parents_registration_and_refuses_what_cant_hold():
    from dotdash_manager.adapters.morzer import Authority

    def install(name: str, kind: str, domain: str, issuer: str | None = "acme-dns", roster: str = ROSTER) -> str:
        net.live = net.draft = Copy(roster=loads(roster + '\n[[relay]]\nname = "r1"\n'))
        return tickets.script(net, name, kind, "install", {"domain": domain, "cert_issuer": issuer,
                                                         "upstreams": "socks5://u:p@203.0.113.7:1080"})

    net = Aggregate()
    key, public = state.signing_key()
    net.authority = Authority(target="s3://b/net", key=key, identity="AGE-SECRET-KEY-1X", public=public, recipient="age1r")
    gone = "s.example.net has no acme-dns registration whose CNAME points at it yet: register it on acme-dns's page"
    with pytest.raises(Refused, match=gone):
        install("a1", "server", "a1.s.example.net")
    r = acme.parse(json.dumps(REG))
    net.settings = net.settings.model_copy(update={"registrations": {"s.example.net": r}})
    with pytest.raises(Refused, match=gone):
        install("a1", "server", "a1.s.example.net")
    net.settings = net.settings.model_copy(update={"registrations": {"s.example.net": r.model_copy(update={"verified_at": 1})}})
    for name, kind in ("a1", "server"), ("r1", "relay"):
        s = install(name, kind, f"{name}.s.example.net")
        assert f"--domain {name}.s.example.net \\\n" in s and "  --set cert_issuer=acme-dns\n" in s
        assert f"secret set acme_dns <<'DOTDASH_END'\n{acme.secret(r)}\nDOTDASH_END" in s.split("\nelse\n")[0]
    assert "cert_issuer" not in install("a1", "server", "a1.s.example.net", "acme")
    with pytest.raises(Refused, match="only for a domain of three labels or more"):
        install("a1", "server", "example.net")
    with pytest.raises(Refused, match="c1 is a canary: only a server's or a relay's certificate"):
        install("c1", "canary", "c1.s.example.net")
    with pytest.raises(Refused, match="The manager follows no acme-dns"):
        install("a1", "server", "a1.s.example.net", roster=ROSTER.split("[[utility]]")[0])


def test_a_machine_taken_over_again_brings_its_parents_registration_where_the_manager_has_none():
    from dotdash_manager.app import tickets

    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(ROSTER))
    # Before its facts are in, it says so; before a release that names its cert_issuer, its domain gives its parent.
    assert "once its facts, which name its parent, are in" in tickets.adopt(net, "a1", "server", json.dumps(REG))[0]
    net.observed = Observed(facts={"a1": Kept(id="i", at=1, facts={"domain": "x7.s.example.net"})})
    said = tickets.adopt(net, "a1", "server", json.dumps(REG))
    assert net.settings.registrations["s.example.net"].fulldomain == FULL and "s.example.net's registration" in said[0]
    # One held stays.
    assert tickets.adopt(net, "a1", "server", json.dumps({**REG, "password": "q" * 40})) == []
    assert net.settings.registrations["s.example.net"].password == "p" * 40


def test_a_name_being_installed_shows_its_addresses_and_its_parents_cname(monkeypatch):
    def resolve(name, kind, lifetime):
        if name == "x7.s.example.net" and kind == "A":
            return [SimpleNamespace(to_text=lambda: "203.0.113.7")]
        if name == "_acme-challenge.s.example.net":
            return [SimpleNamespace(target=f"{FULL}.")]
        raise dns.resolver.NoAnswer() if name == "x7.s.example.net" else dns.resolver.NXDOMAIN()

    monkeypatch.setattr(dns.resolver, "resolve", resolve)
    assert acme.addresses("x7.s.example.net") == (["203.0.113.7"], None)
    assert acme.addresses("new.s.example.net") == ([], "no such name")
    assert acme.parent("x7.s.example.net") == "s.example.net" and acme.parent("example.net") is None
