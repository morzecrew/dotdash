import hashlib
import json
import os
import uuid
from pathlib import Path

import pytest

from dotdash_manager import Refused
from dotdash_manager.core import keys as state
from dotdash_manager.core.render import applied_keys, flags_line, relay_id, relay_line, render, subscription_urls
from dotdash_manager.core.roster import loads

VECTORS = Path(__file__).resolve().parents[3] / ".github" / "tests" / "relay-id.json"
GOLDEN = Path(__file__).parent / "fixtures" / "render-two-groups.json"
ROSTER = """
subscription = true
desktops = ["laptop"]
pools = { p = ["laptop", "tablet", "203.0.113.5"] }
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[group]]
name = "b"
devices = ["tablet"]
[[server]]
name = "a1"
group = "a"
id = "inst_A1"
key = "RWa"
[[server]]
name = "a2"
group = "a"
id = "inst_A2"
key = "RWb"
[[server]]
name = "b1"
group = "b"
id = "inst_B1"
key = "RWc"
[[relay]]
name = "r1"
id = "inst_R1"
key = "RWr"
[[relay]]
name = "r2"
id = "inst_R2"
key = "RWs"
groups = ["b"]
via = ["r1"]
tunnel_group = "b"
[[canary]]
name = "c1"
watches = "r1"
[[canary]]
name = "c2"
watches = "b1"
[[client]]
name = "home"
device = "phone"
"""
RELAY = {"entry_host": "203.0.113.5", "site": "r1.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
         "own_site": {"xhttp_path": "x"}, "kcp": {"port": 8447, "header": "dtls", "open": "quic", "seed": "K"},
         "hysteria2": {"port": 443}, "cdn_hosts": ["c.example.net"], "name": "r1", "nonce": "0123456789abcdef"}
R2 = {**RELAY, "entry_host": "198.51.100.9", "site": "r2.example.net", "cdn_hosts": [], "name": "r2",
      "nonce": "fedcba9876543210"}


def fixed_state(net) -> dict:
    """A state of fixed keys and ids, so what render makes of it is the same
    every run."""
    hexes = lambda g, n: hashlib.sha256(f"{g}{n}".encode()).hexdigest()
    keys = {g: {"reality_key": state.b64url(bytes.fromhex(hexes(g, "rk"))), "vless_seed": hexes(g, "vs") * 2,
                "reality_short_id": hexes(g, "sid")[:16], "xhttp_path": hexes(g, "xp")[:32],
                "kcp_seed": hexes(g, "ks")[:32], "subscription_key": hexes(g, "sk"), "relay_seed": hexes(g, "rs"),
                "hysteria2_key": hexes(g, "hk"), "hysteria2_seed": hexes(g, "hs")}
            for g in ("a", "b")}
    ids = {n: f"{i:08x}-0000-4000-8000-{i:012x}" for i, n in enumerate(["phone@a", "laptop@a", "tablet@b", "canary-c1@a",
                                                                         "canary-c2@b", "canary-c1@b"], 1)}
    return {**state.fill(net), "keys": keys, "ids": ids, "passwords": {"home": "pw"}}


def server(st, group, domain, **more) -> dict:
    return {"domain": domain, "https_port": 443, "public_key": state.public_key(st["keys"][group]["reality_key"]),
            "encryption": f"enc-{group}", "name": group, "ids_at_relays": True, **more}


@pytest.fixture
def net():
    return loads(ROSTER)


@pytest.fixture
def st(net):
    return fixed_state(net)


@pytest.fixture
def facts(st):
    return {"a1": server(st, "a", "a1.example.net", xhttp_reality_port=8443),
            "a2": server(st, "a", "a2.example.net", xhttp_reality_port=8443),
            "b1": server(st, "b", "b1.example.net"), "r1": RELAY, "r2": R2}


def test_two_groups_render_as_the_golden(st, facts):
    """Every document of a two-group network, and what waits: regenerate with
    DOTDASH_GOLDEN=1 after a change meant to alter them, and read the diff."""
    net = loads(ROSTER.replace('tunnel_group = "b"\n', 'tunnel_group = "b"\noff = ["hysteria2"]\nipv6 = "block"\n'))
    got = json.dumps(render(net, st, facts, burnt={"r1"}, off={"r2": {"mkcp"}}, split={"r2"}), indent=1, sort_keys=True) + "\n"
    if os.environ.get("DOTDASH_GOLDEN"):
        GOLDEN.write_text(got)
    assert got == GOLDEN.read_text()


def test_the_relay_id_is_the_images(net):
    """The shared vector, as xray-entrypoint relay-id and the server's
    relay-config derive it."""
    for v in json.loads(VECTORS.read_text())["vectors"]:
        assert relay_id(v["seed"], v["name"], v["nonce"]) == v["id"], v


def test_a_devices_id_at_relays_is_the_servers(net):
    """The shared vectors, as the server's subscription.sh and client-config
    derive it (tasks/relays.sh)."""
    for v in json.loads(VECTORS.read_text())["device_ids"]:
        assert state.at_relay(v["seed"], v["id"]) == v["at_relay"], v


def test_each_client_is_mapped_from_its_groups_pseudonym_as_the_servers_derive_it(net, st):
    """The shared vectors, as the server's device-pseudonyms derives them; and
    each group's devices and canaries by what its relays count them as."""
    for v in json.loads(VECTORS.read_text())["pseudonyms"]:
        assert state.pseudonym(v["seed"], v["name"]) == v["pseudonym"], v
    names = state.pseudonyms(net, st)
    p = lambda g, n: f"{state.pseudonym(st['keys'][g]['relay_seed'], n)}@{g}"
    assert names == {p("a", "phone"): "phone@a", p("a", "laptop"): "laptop@a", p("a", "canary-c1"): "canary-c1@a",
                     p("b", "tablet"): "tablet@b", p("b", "canary-c1"): "canary-c1@b", p("b", "canary-c2"): "canary-c2@b"}


def test_each_groups_servers_get_its_keys_its_devices_and_every_relay_serving_it(net, st, facts):
    docs, waiting = render(net, st, facts)
    a1, b1 = docs["a1"], docs["b1"]
    assert a1["parameters"]["name"] == "a" and b1["parameters"]["name"] == "b"
    assert a1["parameters"]["servers"] == "self,a2.example.net" and b1["parameters"]["servers"] == "self"
    assert a1["secrets"]["relay_seed"] == docs["a2"]["secrets"]["relay_seed"] == st["keys"]["a"]["relay_seed"]
    assert b1["secrets"]["reality_key"] == st["keys"]["b"]["reality_key"] != a1["secrets"]["reality_key"]
    # No relay in vless_clients: each comes in by the id its servers derive.
    names = lambda doc: [line.split()[1] for line in doc["secrets"]["vless_clients"].splitlines()]
    # c1 watches r1, which serves both groups: a device of each, by an id of its own there.
    assert names(a1) == ["phone", "laptop", "canary-c1"] and names(b1) == ["tablet", "canary-c1", "canary-c2"]
    assert a1["secrets"]["relays"] == a1["parameters"]["relays"] == relay_line(RELAY)
    assert b1["secrets"]["relays"] == f"{relay_line(RELAY)}\n{relay_line(R2)}"
    assert relay_line(RELAY) == ("relay/1 r1 0123456789abcdef 203.0.113.5 r1.example.net P S E xhttp=x kcp=8447,dtls,K,quic "
                                 "hy2=443 cdn=c.example.net")
    # Another group's devices are no pool members here.
    assert a1["parameters"]["pools"] == "p laptop 203.0.113.5" and b1["parameters"]["pools"] == "p tablet 203.0.113.5"
    # Nor are the hosts of a relay that doesn't serve the group (r2 serves b alone), which no line here names.
    docs = render(net.model_copy(update={"pools": {"p": ["laptop@a", "tablet@b", "203.0.113.5", "198.51.100.9"]}}), st, facts)[0]
    assert docs["a1"]["parameters"]["pools"] == "p laptop 203.0.113.5"
    assert docs["b1"]["parameters"]["pools"] == "p tablet 203.0.113.5 198.51.100.9"
    assert "relay_flags" not in a1["parameters"] and a1["unset"] == {"parameters": ["relay_flags"]}
    assert waiting == []


def test_a_relay_gets_a_server_line_per_group_it_serves_with_its_id_there(net, st, facts):
    docs, _ = render(net, st, facts)
    r1, r2 = docs["r1"], docs["r2"]
    a, b = r1["secrets"]["servers"].splitlines()
    pbk = state.public_key(st["keys"]["a"]["reality_key"])
    rid = relay_id(st["keys"]["a"]["relay_seed"], "r1", "0123456789abcdef")
    assert a == (f"server/1 a a1.example.net,a2.example.net 443 {pbk} {st['keys']['a']['reality_short_id']} enc-a {rid} "
                 f"xr=8443,{st['keys']['a']['xhttp_path']}")
    assert b.startswith("server/1 b b1.example.net 443 ") and b.endswith(relay_id(st["keys"]["b"]["relay_seed"], "r1", "0123456789abcdef"))
    assert rid != relay_id(st["keys"]["b"]["relay_seed"], "r1", "0123456789abcdef")
    # Narrowed to b: its line alone, through r1 (via, a secret of relay/1 lines).
    assert r2["secrets"]["servers"].startswith("server/1 b ") and len(r2["secrets"]["servers"].splitlines()) == 1
    assert r2["secrets"]["via"] == relay_line(RELAY)
    assert r2["parameters"] == {"ipv6": "allow", "server_link": "xhttp-reality", "via_link": "reality", "via_fingerprint": "chrome",
                                "tunnel_group": "b"}
    assert r1["unset"] == {"secrets": ["via"], "parameters": ["tunnel_group"]}
    assert not any(n.startswith("dotdash_") or n == "vless_clients" for doc in (r1, r2) for n in [*doc["parameters"], *doc["secrets"]])


def test_a_relay_that_goes_via_another_gets_via_in_its_groups_relay_flags(net, st, facts):
    """Only a relay the roster says goes through another has its id in that
    one's list, which via= in relay_flags gives, by the name its facts carry:
    no list carries another relay's otherwise."""
    docs, _ = render(net, st, facts)
    assert docs["b1"]["parameters"]["relay_flags"] == "r2 via=r1" and "relay_flags" not in docs["a1"]["parameters"]
    docs, _ = render(net, st, {**facts, "r1": {**RELAY, "name": "edge"}})
    assert docs["b1"]["parameters"]["relay_flags"] == "r2 via=edge"
    # Its own flags beside it.
    docs, _ = render(net, st, facts, burnt={"r2"})
    assert docs["b1"]["parameters"]["relay_flags"] == "r2 off=hysteria2,mkcp,reality,xhttp via=r1"
    # One with no relay/1 line yet is in no group's relays, so no via= names it.
    docs, _ = render(net, st, {**facts, "r1": {k: v for k, v in RELAY.items() if k != "nonce"}})
    assert "relay_flags" not in docs["b1"]["parameters"]
    # None without via.
    docs, _ = render(loads(ROSTER.replace('via = ["r1"]\n', '')), st, facts)
    assert "relay_flags" not in docs["b1"]["parameters"]


def test_a_relay_narrowed_to_some_groups_is_in_their_relays_alone(st, facts):
    net = loads(ROSTER.replace('[[relay]]\nname = "r1"\n', '[[relay]]\nname = "r1"\ngroups = ["a"]\n')
                .replace('groups = ["b"]\nvia = ["r1"]\n', 'groups = ["b"]\n'))
    docs, _ = render(net, st, facts)
    assert docs["a1"]["secrets"]["relays"] == relay_line(RELAY) and docs["b1"]["secrets"]["relays"] == relay_line(R2)
    assert [line.split()[1] for line in docs["r1"]["secrets"]["servers"].splitlines()] == ["a"]
    # The canary watching r1 is a device of the one group r1 serves, a.
    assert "canary-c1" in docs["a1"]["secrets"]["vless_clients"] and "canary-c1" not in docs["b1"]["secrets"]["vless_clients"]


def test_a_burnt_relay_stays_in_relays_with_every_path_off(net, st, facts):
    """Out of relays, a relay is out of its id there: its canaries could never
    get through again. So devices lose its links by relay_flags alone."""
    docs, _ = render(net, st, facts, burnt={"r1"}, off={"r2": {"cdn:x.example.net"}}, split={"r2"})
    assert docs["a1"]["secrets"]["relays"] == relay_line(RELAY)
    assert docs["a1"]["parameters"]["relay_flags"] == "r1 off=cdn:c.example.net,hysteria2,mkcp,reality,xhttp"
    assert docs["b1"]["parameters"]["relay_flags"].splitlines()[1] == "r2 off=cdn:x.example.net split via=r1"
    assert docs["a1"]["parameters"]["pools"] == "p laptop" and "r1" in docs
    assert flags_line(RELAY, set(), False, True) == "r1 standby" and flags_line(RELAY, set(), False, False) is None


def test_the_rosters_own_off_and_split_join_what_the_canaries_find(st, facts):
    """A relay no canary watches keeps the operator's own flags: sync writes
    relay_flags whole."""
    net = loads(ROSTER.replace('key = "RWr"\n', 'key = "RWr"\noff = ["cdn:x.example.net", "mkcp"]\nsplit = true\n'))
    flags = lambda **found: render(net, st, facts, **found)[0]["a1"]["parameters"]["relay_flags"]
    assert flags() == "r1 off=cdn:x.example.net,mkcp split"
    assert flags(off={"r1": {"reality", "mkcp"}}) == "r1 off=cdn:x.example.net,mkcp,reality split"
    # Kept from devices, split too, or their Xray configs would keep REALITY through it.
    assert flags(burnt={"r1"}) == "r1 off=cdn:c.example.net,cdn:x.example.net,hysteria2,mkcp,reality,xhttp"
    # The canaries' split alone, as before.
    assert render(loads(ROSTER), st, facts, split={"r1"})[0]["a1"]["parameters"]["relay_flags"] == "r1 split"


def test_a_relays_own_ipv6_wins_over_the_rosters(st, facts):
    net = loads(ROSTER.replace('subscription = true\n', 'subscription = true\nipv6 = "block"\n')
                .replace('key = "RWr"\n', 'key = "RWr"\nipv6 = "allow"\n'))
    docs, _ = render(net, st, facts)
    assert docs["r1"]["parameters"]["ipv6"] == "allow" and docs["r2"]["parameters"]["ipv6"] == "block"


def test_a_relays_tunnel_groups_go_out_comma_separated_in_its_order(st, facts):
    net = loads(ROSTER.replace('key = "RWr"\n', 'key = "RWr"\ntunnel_group = ["b", "a"]\n'))
    assert render(net, st, facts)[0]["r1"]["parameters"]["tunnel_group"] == "b,a"


def test_a_relay_from_before_relay_lines_waits_out_of_relays(net, st, facts):
    old = {k: v for k, v in RELAY.items() if k != "nonce"}
    docs, waiting = render(net, st, {**facts, "r1": old})
    assert "r1" not in docs and docs["a1"]["unset"]["secrets"] == ["relays"]
    assert "r1: its release predates relay/1 lines (no nonce in its facts): update it; it is in no group's relays until then" in waiting
    assert "r2" not in docs and "r2: goes via r1, which has no relay/1 line in its facts yet" in waiting


def test_a_relays_own_line_reaches_the_servers_as_it_prints_it(net, st, facts):
    # A field this manager doesn't know, which building the line would drop.
    line = [*relay_line(R2).split(), "zz=1"]
    docs, waiting = render(net, st, {**facts, "r2": {**R2, "line": line}})
    assert docs["b1"]["secrets"]["relays"].splitlines()[1] == " ".join(line) and waiting == []
    # A line whose head isn't the facts' fields keeps the relay out.
    bad = ["relay/1", "r2", R2["nonce"], "192.0.2.1", *line[4:]]
    docs, waiting = render(net, st, {**facts, "r2": {**R2, "line": bad}})
    assert docs["b1"]["secrets"]["relays"] == relay_line(RELAY) and "r2" not in docs
    assert any(w.startswith("r2: its facts' relay/1 line does not start as its facts' fields say") for w in waiting)


def test_two_relays_with_one_name_keep_the_first(net, st, facts):
    docs, waiting = render(net, st, {**facts, "r2": {**R2, "name": "R1"}})
    assert docs["b1"]["secrets"]["relays"] == relay_line(RELAY) and "r2" not in docs
    assert any(w.startswith("r2: its name, R1, is r1's too") for w in waiting)


def test_a_relay_waits_while_a_groups_servers_change_keys(net, st, facts):
    # b1 shows another key (a swap not applied yet): r1 keeps its document
    # rather than drop b's devices; a group with no facts yet is left out.
    docs, waiting = render(net, st, {**facts, "b1": {**facts["b1"], "public_key": "old"}})
    assert "r1" not in docs and "r1: waits for b's servers to apply its keys" in waiting
    assert "b1: has not applied the keys yet" in waiting and "c2: waits for b1" in waiting
    docs, waiting = render(net, st, {k: v for k, v in facts.items() if k != "b1"})
    assert [line.split()[1] for line in docs["r1"]["secrets"]["servers"].splitlines()] == ["a"]
    assert "r1: b has no server with facts yet" in waiting and "r2" not in docs


def test_ids_xray_takes_for_one_go_out_to_no_one_across_groups(net, st, facts):
    phone = st["ids"]["phone@a"]
    with pytest.raises(Refused, match="phone@a and tablet@b have ids that differ only in bytes 6 and 7"):
        render(net, {**st, "ids": {**st["ids"], "tablet@b": phone[:14] + "ffff" + phone[18:]}}, facts)


def test_a_client_machine_gets_every_url_of_its_device(net, st, facts):
    docs, _ = render(net, st, facts)
    token = hashlib.sha256(f"{st['keys']['a']['subscription_key']}:{st['ids']['phone@a']}".encode()).hexdigest()[:32]
    urls = [f"https://{h}/{token}" for h in ("a1.example.net", "a2.example.net", "r1.example.net")]
    assert docs["home"]["secrets"]["subscription_url"].splitlines() == urls
    # Each named by the machine it enters, the server or the relay, never by its host.
    named = subscription_urls(net, st, facts, "phone@a", applied_keys(net, st, facts, "a"), set(), {})
    assert [(r, n) for _, r, n in named] == [(False, "a1"), (False, "a2"), (True, "r1")]
    # A server likelier down than up goes last, so it never leads.
    docs, _ = render(net, st, facts, failing={"a1"})
    assert docs["home"]["secrets"]["subscription_url"].splitlines() == [urls[1], urls[0], urls[2]]


def test_direct_false_sends_client_machines_through_a_relay_of_their_group(st, facts):
    net = loads(ROSTER.replace("subscription = true", "subscription = true\ndirect = false"))
    docs, _ = render(net, st, facts)
    token = hashlib.sha256(f"{st['keys']['a']['subscription_key']}:{st['ids']['phone@a']}".encode()).hexdigest()[:32]
    assert docs["a1"]["parameters"]["direct"] == "false"
    assert docs["home"]["secrets"]["subscription_url"] == f"https://r1.example.net/{token}"
    # r1 burnt: r2 serves b alone, so phone has no relay to fetch through.
    docs, waiting = render(net, st, facts, burnt={"r1"})
    assert "home" not in docs and any(w.startswith("home: waits for a relay that phone@a's pools") for w in waiting)
    # r1 on a borrowed site, a relay before 0.29: its site is a neighbour's, never a subscription URL.
    borrowed = {k: v for k, v in RELAY.items() if k not in ("own_site", "cdn_path")} | {"site": "www.example.org"}
    docs, waiting = render(net, st, {**facts, "r1": borrowed})
    assert "home" not in docs and "www.example.org/" not in str(docs) and any(
        w.startswith("home: waits for a relay") for w in waiting)


def test_a_groups_servers_whose_ports_or_profiles_differ_are_said(net, st, facts):
    said = [w for w in render(net, st, {**facts, "a2": {**facts["a2"], "https_port": 8443}})[1] if "differ" in w]
    assert said == [("a's servers differ in https_port: each server's links name the others with its own, so some are dead; "
                     "give every server the same profiles and ports; relays take 443, a1's")]
    # Groups are compared within, never with each other.
    assert not any("differ" in w for w in render(net, st, facts)[1])


def test_nothing_applied_yet(net, st):
    docs, waiting = render(net, st, {})
    assert set(docs) == {"a1", "a2", "b1"} and docs["a1"]["unset"] == {"parameters": ["relays", "relay_flags"], "secrets": ["relays"]}
    assert docs["a1"]["parameters"]["servers"] == "self"
    assert "r1: no facts yet" in waiting and any(w.startswith("home: waits") for w in waiting)


def test_a_canary_checks_a_relay_in_each_group_it_serves_and_a_server_in_its_own(st, facts):
    """Its targets secret: a canary/1 line per target, a relay as each group's
    device, by the canary's id at that group's relays, which no server
    admits, a server under its group's keys by its own id, each value from
    the machine's facts as devices' links carry it."""
    net = loads(ROSTER.replace('name = "c1"\nwatches = "r1"', 'name = "c1"\nwatches = ["r1", "b1"]'))
    docs, waiting = render(net, st, facts)
    b, kb = st["ids"]["canary-c1@b"], st["keys"]["b"]
    ra = state.at_relay(st["keys"]["a"]["relay_seed"], st["ids"]["canary-c1@a"])
    rb = state.at_relay(kb["relay_seed"], b)
    assert len({ra, rb, b, st["ids"]["canary-c1@a"]}) == 4
    assert docs["c1"] == {"secrets": {"targets": "\n".join([
        f"canary/1 r1@a r1.example.net 203.0.113.5 443 P S E {ra} xhttp=x kcp=8447,dtls,quic,K hy2=443,{ra},none",
        f"canary/1 r1@b r1.example.net 203.0.113.5 443 P S E {rb} xhttp=x kcp=8447,dtls,quic,K hy2=443,{rb},none",
        f"canary/1 b1@b b1.example.net b1.example.net 443 {state.public_key(kb['reality_key'])} {kb['reality_short_id']} "
        f"enc-b {b} xhttp={kb['xhttp_path']}"])}}
    assert waiting == []
    # While a server of b says nothing of ids at relays (a release before
    # them), its relays' lists hold the canary's own id, and so does its line.
    old = {**facts, "b1": {k: v for k, v in facts["b1"].items() if k != "ids_at_relays"}}
    assert [line.split()[8] for line in render(net, st, old)[0]["c1"]["secrets"]["targets"].splitlines()] == [ra, b, b]
    # A target waiting for its machine is said, and the rest go without it.
    docs, waiting = render(net, st, {k: v for k, v in facts.items() if k != "b1"})
    assert [line.split()[1] for line in docs["c1"]["secrets"]["targets"].splitlines()] == ["r1@a", "r1@b"]
    assert "c1: waits for b1" in waiting and "c2: waits for b1" in waiting and "c2" not in docs
    # Nothing to send while none is there: r1 without facts, b1 without the keys.
    docs, waiting = render(net, st, {**{k: v for k, v in facts.items() if k != "r1"}, "b1": {**facts["b1"], "public_key": "old"}})
    assert "c1" not in docs and waiting.count("c1: waits for r1") == 1 and "c1: waits for b1" in waiting


def test_a_canarys_server_line_names_each_transport_the_server_serves(net, st, facts):
    pin = "ab" * 32
    b1 = {**facts["b1"], "xhttp_reality_port": 8443, "kcp": {"port": 8447, "header": "srtp"}, "hysteria2_port": 9443,
          "hysteria2_pin": pin}
    line = render(net, st, {**facts, "b1": b1})[0]["c2"]["secrets"]["targets"]
    kb, i = st["keys"]["b"], st["ids"]["canary-c2@b"]
    # The password is derived under the group's hysteria2_key, never the key itself.
    assert line.split()[9:] == [f"xhttp={kb['xhttp_path']}", "xr=8443", f"kcp=8447,srtp,none,{kb['kcp_seed']}",
                                f"hy2=9443,{state.hysteria2_auth(kb['hysteria2_key'], i)},{pin}"]
    assert kb["hysteria2_key"] not in line


def test_a_canarys_relay_line_carries_its_hysteria2_password_and_its_cdns(net, st, facts):
    pin, key = "ab" * 32, "cd" * 32
    # The vectors' derivation (platform-images, images/xray/entrypoint/testdata/hysteria2.json).
    assert state.hysteria2_auth("cfd1e43a16cc1f396e255bd80b0f79d33367ea0dda58e15236b1c5c183264a1a",
                                "3F2C1F0E-8A4B-4C1D-9E2F-0A1B2C3D4E5F") == "6df141e65b482d93ce0947a55a898de0"
    r1 = {**RELAY, "hysteria2": {"port": 443, "key": key, "pin": pin}, "cdn_path": "y",
          "origin_host": "o.example.org,alt.example.org/e/t/s/"}
    a, b = render(net, st, {**facts, "r1": r1})[0]["c1"]["secrets"]["targets"].splitlines()
    # Under the relay's key, from the canary's id at the group's relays.
    at = lambda g: state.at_relay(st["keys"][g]["relay_seed"], st["ids"][f"canary-c1@{g}"])
    assert a.split()[11:] == [f"hy2=443,{state.hysteria2_auth(key, at('a'))},{pin}", "cdn=c.example.net",
                              "door=o.example.org,alt.example.org/e/t/s", "cdnpath=y"]
    assert key not in a and b.split()[1] == "r1@b" and state.hysteria2_auth(key, at("b")) in b
    # Without a CDN path, no CDN: devices get none through it either.
    assert "cdn" not in render(net, st, facts)[0]["c1"]["secrets"]["targets"]
    # A CDN the roster gives a cdn_extra is left out, and said once.
    net = loads(ROSTER.replace("subscription = true",
                               'subscription = true\ncdn_extra = { "alt.example.org" = { uplinkHTTPMethod = "GET" } }'))
    docs, waiting = render(net, st, {**facts, "r1": r1})
    assert " door=o.example.org cdnpath=y" in docs["c1"]["secrets"]["targets"].splitlines()[0]
    assert [w for w in waiting if w.startswith("c1:")] == [
        "c1: checks none of r1's CDNs with a cdn_extra in the roster (alt.example.org): it doesn't carry their settings"]


def test_a_canary_from_before_targets_gets_no_document_and_is_told_to_update(net, st, facts):
    """It would refuse targets: until its facts say targets, nothing, and
    said; one with no facts yet installs a release that takes them."""
    old = {"server": "r1.example.net", "address": "203.0.113.5", "checked_at": 1, "paths": {"reality": True}}
    docs, waiting = render(net, st, {**facts, "c1": old, "c2": {"checked_at": 1, "targets": {}}})
    assert "c1" not in docs and "c2" in docs
    assert "c1: its release predates targets, so it gets no document from this manager: update it" in waiting


def test_a_relay_goes_via_another_by_xhttp_but_not_one_on_a_borrowed_site(st, facts):
    net = loads(ROSTER.replace('via = ["r1"]\n', 'via = ["r1"]\nvia_link = "xhttp"\nvia_fingerprint = "none"\n'))
    docs, waiting = render(net, st, {**facts, "r1": {k: v for k, v in RELAY.items() if k != "own_site"}})
    assert "r2" not in docs and "r2: goes via r1 by XHTTP, which a relay on a borrowed site (before 0.29) lacks: " \
        "point a domain at it, set installation.domains and update it" in waiting
    docs, _ = render(net, st, facts)
    assert docs["r2"]["parameters"]["via_link"] == "xhttp" and docs["r2"]["parameters"]["via_fingerprint"] == "none"
    assert " xhttp=x " in docs["r2"]["secrets"]["via"]


def test_a_relay_through_xhttp_with_reality_and_a_standby_one(st, facts):
    net = loads(ROSTER.replace('key = "RWr"\n', 'key = "RWr"\nserver_link = "xhttp-reality"\nstandby = true\n'))
    docs, _ = render(net, st, facts)
    assert docs["r1"]["parameters"]["server_link"] == "xhttp-reality"
    assert docs["a1"]["parameters"]["relay_flags"] == "r1 standby"


def test_a_desktop_ends_its_line_with_desktop(net, st, facts):
    lines = render(net, st, facts)[0]["a1"]["secrets"]["vless_clients"].splitlines()
    assert lines[0].split()[1:] == ["phone"] and lines[1].split()[1:] == ["laptop", "desktop"]


def test_a_group_with_no_device_lets_in_one_id_no_device_holds(st, facts):
    # Group b with no device, and no canary watching a machine of it (r1 serves every group).
    net = loads(ROSTER.replace('devices = ["tablet"]', "devices = []").replace('"tablet", ', "")
                .replace('[[canary]]\nname = "c1"\nwatches = "r1"\n', "")
                .replace('[[canary]]\nname = "c2"\nwatches = "b1"\n', ""))
    held = render(net, st, facts)[0]["b1"]["secrets"]["vless_clients"]
    assert str(uuid.UUID(held)) == held  # one line, an id with no name
    assert render(net, st, facts)[0]["b1"]["secrets"]["vless_clients"] == held  # the same every Publish
    assert held not in render(net, st, facts)[0]["a1"]["secrets"]["vless_clients"]


def test_cdn_extra_reaches_every_server_only_when_the_roster_says(net, st, facts):
    assert "cdn_extra" not in render(net, st, facts)[0]["a1"]["parameters"]
    net = loads(ROSTER.replace("subscription = true", 'subscription = true\n'
                               'cdn_extra = { "alt.example.org" = { uplinkHTTPMethod = "GET", xPaddingObfsMode = true } }'))
    docs, _ = render(net, st, facts)
    for s in "a1", "b1":
        assert docs[s]["parameters"]["cdn_extra"] == 'alt.example.org {"uplinkHTTPMethod": "GET", "xPaddingObfsMode": true}'


def test_subscription_refresh_reaches_every_server_only_when_the_roster_says(net, st, facts):
    assert "subscription_refresh" not in render(net, st, facts)[0]["a1"]["parameters"]
    every = lambda hours: ROSTER.replace("subscription = true", f"subscription = true\nsubscription_refresh = {hours}")
    docs, _ = render(loads(every(12)), st, facts)
    assert [docs[s]["parameters"]["subscription_refresh"] for s in ("a1", "b1")] == ["12", "12"]
    with pytest.raises(Refused, match="subscription_refresh"):
        loads(every(25))


def test_a_burnt_relays_origin_names_leave_the_pools_without_their_paths(st, facts):
    net = loads(ROSTER.replace('pools = { p = ["laptop", "tablet", "203.0.113.5"] }',
                               'pools = { p = ["laptop", "o.example.org", "alt.example.org"] }'))
    r1 = {**RELAY, "cdn_path": "y", "origin_host": "o.example.org,alt.example.org/e/t/s/"}
    docs, _ = render(net, st, {**facts, "r1": r1})
    assert "origin=o.example.org,alt.example.org/e/t/s/" in docs["a1"]["secrets"]["relays"]
    docs, _ = render(net, st, {**facts, "r1": r1}, burnt={"r1"})
    assert docs["a1"]["parameters"]["pools"] == "p laptop"
    assert "cdn:alt.example.org,cdn:c.example.net,cdn:o.example.org," in docs["a1"]["parameters"]["relay_flags"]


def test_a_group_may_set_direct_and_a_relay_be_standby_in_some_groups(st, facts):
    """b's own direct = false beside the network's true, and r1 standby in b
    alone: a's servers keep it a regular relay."""
    net = loads(ROSTER.replace("subscription = true", "subscription = true\ndirect = true")
                .replace('name = "b"\ndevices = ["tablet"]', 'name = "b"\ndevices = ["tablet"]\ndirect = false')
                .replace('name = "r1"\nid = "inst_R1"', 'name = "r1"\nid = "inst_R1"\nstandby = ["b"]'))
    docs, _ = render(net, st, facts)
    assert docs["a1"]["parameters"]["direct"] == "true" and docs["b1"]["parameters"]["direct"] == "false"
    flags = lambda s: [line for line in docs[s]["parameters"].get("relay_flags", "").splitlines() if line.startswith("r1")]
    assert not any("standby" in line for line in flags("a1")) and any("standby" in line for line in flags("b1"))
    # A group a relay doesn't serve can't take it as standby.
    with pytest.raises(Refused, match="standby in c, a group it doesn't serve"):
        loads(ROSTER.replace('name = "r1"\nid = "inst_R1"', 'name = "r1"\nid = "inst_R1"\nstandby = ["c"]'))


def test_a_relay_hidden_from_a_pool_goes_in_held_which_each_groups_servers_filter_as_any_pool(net, st, facts):
    """r2 serves b alone and was in no pool: hidden from p, it goes in held,
    which a's servers drop with every host no line there names. r1 was in p
    alone: it leaves p for held, and its CDN, in none, joins held too."""
    docs, _ = render(net, st, facts, hidden={"r2": ["p"]})
    assert docs["a1"]["parameters"]["pools"] == "p laptop 203.0.113.5"
    assert docs["b1"]["parameters"]["pools"] == "p tablet 203.0.113.5\nheld 198.51.100.9"
    docs, _ = render(net, st, facts, hidden={"r1": ["p"]})
    assert docs["a1"]["parameters"]["pools"] == "p laptop\nheld 203.0.113.5 c.example.net"
    assert "relay_flags" not in docs["a1"]["parameters"], "its paths stay on"


@pytest.mark.parametrize("line", [False, True])
def test_a_relays_link_name_goes_to_it_and_its_servers_in_one_publish(st, facts, line):
    """The servers' line for it and its id there change with the document that
    gives it the name, not once its facts come back with it."""
    net = loads(ROSTER.replace('name = "r1"\nid = "inst_R1"', 'name = "r1"\nlink_name = "edge"\nid = "inst_R1"'))
    if line:
        facts["r1"] = {**RELAY, "line": relay_line(RELAY).split()}
    docs, waiting = render(net, st, facts, named={"r1"})
    assert docs["r1"]["parameters"]["name"] == "edge" and not [w for w in waiting if "r1" in w]
    rid = relay_id(st["keys"]["a"]["relay_seed"], "edge", "0123456789abcdef")
    assert docs["r1"]["secrets"]["servers"].splitlines()[0].split()[7] == rid
    assert "relay/1 edge 0123456789abcdef 203.0.113.5 " in docs["a1"]["secrets"]["relays"]
    assert docs["r2"]["secrets"]["via"].startswith("relay/1 edge ")
    assert "name" not in render(loads(ROSTER), st, facts, named={"r1"})[0]["r1"]["parameters"], "none before a rename"
    # A relay before 0.28 (not in named) refuses a document naming name
    # whole: it gets none, and its id and line keep its own name.
    docs, waiting = render(net, st, facts)
    assert "name" not in docs["r1"]["parameters"] and [w for w in waiting if w.startswith("r1:")] == [
        "r1: its devices' links keep r1, as its release takes no name from the manager (0.28 and later do): "
        "update it, or set name=edge on it"]
    rid = relay_id(st["keys"]["a"]["relay_seed"], "r1", "0123456789abcdef")
    assert docs["r1"]["secrets"]["servers"].splitlines()[0].split()[7] == rid
    assert "relay/1 r1 0123456789abcdef 203.0.113.5 " in docs["a1"]["secrets"]["relays"]
    assert docs["r2"]["secrets"]["via"].startswith("relay/1 r1 ")
    # Its own name the link name already: nothing changes, nothing to say.
    docs, waiting = render(net, st, {**facts, "r1": {**RELAY, "name": "edge"}})
    assert "name" not in docs["r1"]["parameters"] and not [w for w in waiting if w.startswith("r1:")]
    assert "relay/1 edge 0123456789abcdef " in docs["a1"]["secrets"]["relays"]
