"""The takeover: what its script reads, how the read fills the draft, and that
a network set up by hand, taken over, shows an empty diff. The machines'
outputs are recorded as their scripts print them."""

import base64
import subprocess

import pytest
from dotdash_manager import Refused
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app import apply, draft, views
from dotdash_manager.app.aggregate import Aggregate, Kept, Reported, Settings
from dotdash_manager.core import takeover
from dotdash_manager.core.roster import COVER_APPS
from dotdash_manager.core.keys import SHARED_KEYS, at_relay, public_key
from dotdash_manager.core.render import relay_id, relay_line, server_line
from forze.base.exceptions import CoreException
from test_managed import managed

NOW = 1_800_000_000
PHONE, LAPTOP, CANARY = ("6e3c4bd2-5a4f-4b8e-9d1e-0f2a3b4c5d6e", "0f2a3b4c-5d6e-4b8e-9d1e-6e3c4bd25a4f",
                         "1d1e0f2a-3b4c-4d6e-8e3c-4bd25a4f9d1e")
KEYS = {k: make() for k, make in SHARED_KEYS.items()}
A1 = {"domain": "a1.example.net", "https_port": 443, "public_key": public_key(KEYS["reality_key"]), "encryption": "E",
      "ids_at_relays": True}
RELAY = {"site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E"}
R1 = {**RELAY, "entry_host": "203.0.113.1", "name": "r1", "nonce": "0123456789abcdef"}
R2 = {**RELAY, "entry_host": "203.0.113.2", "name": "r2", "nonce": "fedcba9876543210"}
C1 = {"checked_at": NOW, "targets": {"r1@g": {"server": "www.example.net", "address": "203.0.113.1",
                                          "paths": {"reality": True}}}}
DEFAULT = "# One relay per line, as its relay-entry task prints it: relay/1 <name> <nonce> ..."


def b64(v: str) -> str:
    return base64.b64encode(v.encode()).decode()


def output(kind: str, params: dict, secrets: dict) -> str:
    """What a takeover script prints on stdout, as it printed it on a machine."""
    return "\n".join([f"{takeover.BEGIN} {kind}", *(f"parameter {k} {b64(v)}" for k, v in params.items()),
                      *(f"secret {k} {b64(v)}" for k, v in secrets.items()), takeover.END]) + "\n"


def relays_text() -> str:
    return f"{relay_line(R1)}\n{relay_line(R2)}"


def server_read(**params) -> dict:
    """a1 as it runs by hand: group g, two devices and a canary's line, two
    relays (r2 standby), the parameter holding the lines beside the secret."""
    p = {"name": "g", "subscription": "true", "direct": "false", "cdn_hosts": "cdn.example.net", "cdn_extra": "none",
         "servers": "self", "relays": f"{DEFAULT}\n{relays_text()}\n", "relay_flags": "# One relay per line\nr2 standby",
         "pools": "# One pool per line: <pool> <device name, relay host or CDN host>...", "hello_split": "false",
         "reality_second_key": "false", **params}
    s = {**KEYS, "vless_clients": f"# devices\n{PHONE} phone\n{LAPTOP}  laptop desktop\n{CANARY} canary-c1\n",
         "relays": relays_text() + "\n"}
    return takeover.read(output("server", p, s), "server")


def relay_read(f: dict, via: str | None = None, **params) -> dict:
    servers = server_line("g", [A1["domain"]], A1, KEYS, relay_id(KEYS["relay_seed"], f["name"], f["nonce"]))
    p = {"name": f["name"], "ipv6": "allow", "server_link": "xhttp-reality", "via_link": "reality",
         "via_fingerprint": "chrome", "tunnel_group": "", **params}
    return takeover.read(output("relay", p, {"servers": servers + "\n", **({"via": via} if via else {})}), "relay")


def canary_read() -> dict:
    """c1 as it runs by hand, its targets line as r1's relay-entry printed it,
    with its id at g's relays."""
    line = f"# r1, by hand\ncanary/1 r1@g www.example.net 203.0.113.1 443 P S E {at_relay(KEYS['relay_seed'], CANARY)}\n"
    return takeover.read(output("canary", {}, {"targets": line}), "canary")


def taken(net: Aggregate, name: str, kind: str, got: dict, **fields) -> list[str]:
    """A takeover as a ticket's result settles it: into the draft, and what it held."""
    joined = (f"inst_{name.upper()}", f"RW{name}=")
    said = draft.take_over(net, name, kind, got, joined, fields.get("group"), fields.get("watches"), None)
    net.observed.reported[name] = Reported(id=joined[0], at=NOW, document=takeover.reported(kind, got))
    return said


def observed(net: Aggregate, facts: dict) -> None:
    ids = {m.name: m.id for m in net.machines()}
    net.observed = net.observed.model_copy(update={"at": NOW, "facts": {
        n: Kept(id=ids[n], at=NOW, facts=f) for n, f in facts.items()}})


def fleet() -> Aggregate:
    """The fleet set up by hand, taken over relays first, its facts in."""
    net = Aggregate(authority=Authority(target="file:///t", key="k", identity="i"),
                    settings=Settings(recovery="age1" + "q" * 58))
    taken(net, "r1", "relay", relay_read(R1))
    taken(net, "r2", "relay", relay_read(R2))
    taken(net, "a1", "server", server_read())
    taken(net, "c1", "canary", canary_read(), watches="r1")
    observed(net, {"a1": A1, "r1": R1, "r2": R2, "c1": C1})
    return net


def test_the_names_read_are_each_bundles_managed_ones():
    # acme-dns's and the cover apps' manifests are dotdash-utils': acme-dns
    # manages register_token, the cover apps nothing.
    theirs = {("utility", ((), ("register_token",))), *((a, ((), ())) for a in COVER_APPS)}
    assert theirs <= takeover.MANAGED.items()
    for kind, (params, secrets) in takeover.MANAGED.items() - theirs:
        assert (set(params), set(secrets)) == (managed(kind)["parameters"], managed(kind)["secrets"]), kind


def test_the_script_prints_what_read_takes(tmp_path):
    """The read section against a stand-in morzer and secrets directory: what
    morzer gives and the files there, nothing else, decoded as it was."""
    run = tmp_path / "run" / "dotdash-relay" / "secrets"
    run.mkdir(parents=True)
    (run / "servers").write_text("server/1 g a.example 443 pk sid E id\nserver/1 h b.example 443 pk sid E id\n")
    (tmp_path / "morzer").write_text('#!/bin/sh\ncase $5 in\n name) echo r1;;\n ipv6) echo block;;\n'
                                     ' tunnel_group) echo;;\n *) exit 1;;\nesac\n')
    (tmp_path / "morzer").chmod(0o755)
    script = takeover.command("relay").replace("/run/", f"{tmp_path}/run/")
    subprocess.run(["sh", "-n"], input=script, text=True, check=True)
    out = subprocess.run(["sh", "-eu"], input=script, capture_output=True, text=True, check=True,
                         env={"PATH": f"{tmp_path}:/usr/bin:/bin"}).stdout
    assert takeover.read(out, "relay") == {
        "parameters": {"ipv6": "block", "tunnel_group": "", "name": "r1"},
        "secrets": {"servers": (run / "servers").read_text()}}


def test_read_refuses_what_no_script_printed():
    good = output("relay", {"name": "r1"}, {"servers": "x"})
    assert takeover.read("Applying…\n" + good + "dotdash-joined r1 inst_1 RW=\n", "relay")["parameters"] == {"name": "r1"}
    for text, kind, says in [("Applying…\n", "relay", "printed no read section"),
                             (good.replace(takeover.END, ""), "relay", "stopped in its read section"),
                             (good, "server", "read as a relay, not a server"),
                             (good.replace("secret servers", "secret upstreams"), "relay",
                              "no takeover script prints: 'secret upstreams'"),
                             (good.replace("parameter name", "parameter servers"), "relay", "no takeover script prints"),
                             (good.replace(b64("r1"), "!!"), "relay", "name is not base64")]:
        with pytest.raises(Refused, match=says):
            takeover.read(text, kind)


def test_reported_writes_values_as_render_does():
    got = {"parameters": {"cdn_hosts": "a.example, b.example", "cdn_extra": '# x\ne.example {\n "a": [1,\n 2]\n}',
                          "relay_flags": "# hand\nr1 split off=mkcp\nr1 off=cdn:c.example standby\nr2 via=r1,r3 via=r2",
                          "pools": "# One pool per line", "relays": DEFAULT, "subscription": "true\n"},
           "secrets": {"vless_clients": f"# c\n\n{PHONE}   phone\n", "reality_key": "K\n"}}
    assert takeover.reported("server", got) == {
        "parameters": {"cdn_hosts": "a.example,b.example", "cdn_extra": 'e.example {"a": [1, 2]}',
                       "relay_flags": "r1 standby off=cdn:c.example,mkcp split\nr2 via=r1,r3", "subscription": "true"},
        "secrets": {"vless_clients": f"{PHONE} phone", "reality_key": "K"}}
    # A relay's name is its own, read and never reported.
    assert takeover.reported("relay", {"parameters": {"name": "r1", "ipv6": "allow"}}) == {"parameters": {"ipv6": "allow"}}


def test_a_fleet_taken_over_shows_an_empty_diff():
    net = fleet()
    r = net.draft.roster
    assert [g.name for g in r.group] == ["g"] and r.group[0].devices == ["phone", "laptop"] and r.desktops == ["laptop@g"]
    assert net.draft.keys["g"] == KEYS, "the server's keys, relay_seed and all, so relays keep their ids"
    assert net.draft.ids == {"phone@g": PHONE, "laptop@g": LAPTOP, "canary-c1@g": CANARY}
    assert (r.subscription, r.direct, r.cdn_extra, r.pools, r.ipv6) == (True, False, {}, {}, "allow")
    assert [x.name for x in r.relay] == ["r1", "r2"] and r.find("r2").standby and not r.find("r1").standby
    assert r.find("a1").id == "inst_A1"
    assert [(c.name, c.kind, c.of, [h.host for h in c.hosts]) for c in r.cdns.values()] == [
        (None, "site", "a1", ["cdn.example.net"])], "its cdn_hosts, each an unnamed CDN of it"
    p = apply.preview(net)[0]
    assert [(m.name, m.state, m.against, m.changes) for m in p.machines] == [
        (n, "first", "reported", []) for n in ("a1", "r1", "r2", "c1")]
    assert p.waiting == [] and p.blocked == [] and p.edited


def test_what_a_takeover_cant_keep_shows_with_its_reason():
    net = fleet()
    # A server of 0.21, its relays in the secret alone, listing a server not
    # taken over; a relay's ipv6 set by hand after.
    net.observed.reported["a1"] = Reported(id="inst_A1", at=NOW, document=takeover.reported(
        "server", server_read(relays=DEFAULT, servers="self,a2.example.net")))
    net.observed.reported["r2"].document["parameters"]["ipv6"] = "block"
    changes = {m.name: [(c.name, c.item, c.kind, c.reason) for c in m.changes] for m in apply.preview(net)[0].machines}
    assert changes["a1"] == [
        ("relays", "r1", "added", apply.OWNED[("parameters", "relays")]),
        ("relays", "r2", "added", apply.OWNED[("parameters", "relays")]),
        ("servers", None, "changed", apply.OWNED[("parameters", "servers")])]
    assert changes["r2"] == [("ipv6", None, "changed", "a name its document manages")]
    # Its fleet row says 0.21: it reads the secret, so the parameter isn't sent, and 0.20's still is.
    net.observed.rows["a1"] = {"version": "0.21.0"}
    changes = {m.name: [(c.name, c.item) for c in m.changes] for m in apply.preview(net)[0].machines}
    assert changes["a1"] == [("servers", None)]
    assert apply.documents(net.draft, apply.facts(net), net.observed)[0]["a1"]["unset"]["parameters"][-1] == "relays"
    net.observed.rows["a1"] = {"version": "0.20.3"}
    assert apply.documents(net.draft, apply.facts(net), net.observed)[0]["a1"]["parameters"]["relays"]
    # Without the canary taken over, its line on the server goes, and the diff says why.
    net = fleet()
    draft.remove_machine(net, "c1")
    lines = [(c.item, c.kind, c.reason) for m in apply.preview(net)[0].machines for c in m.changes if m.name == "a1"]
    assert lines == [("canary-c1", "removed", apply.LINES["canary-"])]


def test_publish_waits_while_a_machine_taken_over_waits_for_facts():
    net = fleet()
    observed(net, {"a1": A1, "r1": R1, "c1": C1})
    p = apply.preview(net)[0]
    assert {m.name: m.state for m in p.machines}["r2"] == "waiting" and p.blocked == [
        "r2 was taken over and waits for its facts: the documents rendered without them would leave it out"]
    # a1's document, rendered without r2's line, would drop it: shown, and blocked.
    assert [(c.name, c.item, c.kind) for m in p.machines for c in m.changes if m.name == "a1"] == [
        ("relay_flags", None, "removed"), ("relays", "r2", "removed"), ("relays", "r2", "removed")]


def test_a_server_pins_its_relays_flags_and_order():
    net = Aggregate()
    for f in (R2, R1):
        taken(net, f["name"], "relay", relay_read(f))
    said = taken(net, "a1", "server", server_read(relay_flags="r1 off=mkcp split\nr2 standby\nr9 split"))
    r = net.draft.roster
    assert [x.name for x in r.relay] == ["r1", "r2"], "devices' links come in the order the server lists relays"
    assert (r.find("r1").off, r.find("r1").split, r.find("r2").standby) == (["mkcp"], True, True)
    assert said == ["a canary not taken over yet, whose line goes unless it is: canary-c1",
                    "relays not taken over yet, which leave g's relays and relay_flags at Publish: r9: take them "
                    "over first, then a1 again"]
    # Taken over again, a relay keeps its pins, its place and its CDNs.
    draft.edit_machine(net, "r1", {**views.settings(r.find("r1")).model_dump(), "cdn_only": True}, None)
    cdn = draft.add_cdn(net, {"name": "edge", "kind": "site", "of": "r1", "hosts": [{"host": "e.example.net"}]})
    taken(net, "r1", "relay", relay_read(R1, server_link="reality", tunnel_group="g"))
    r = net.draft.roster
    assert [x.name for x in r.relay] == ["r1", "r2"] and (r.find("r1").off, r.find("r1").server_link) == (["mkcp"], "reality")
    assert r.find("r1").cdn_only and r.cdns[cdn].name == "edge" and r.cdns[cdn].of == "r1"
    assert r.find("r1").tunnel_group == ["g"] and r.find("r2").tunnel_group is None
    # Its door names a door CDN each, its path staying the relay's, and its cdn_only on comes in.
    taken(net, "r2", "relay", relay_read(R2, http_origin_host="d.example.net/e/tok/", cdn_only="true"))
    r = net.draft.roster
    assert r.find("r2").cdn_only is True
    assert [(c.kind, [h.host for h in c.hosts], c.hosts[0].path) for c in r.cdns.values() if c.of == "r2"] == [
        ("door", ["d.example.net"], None)]


def test_a_second_server_must_hold_its_groups_keys_and_ids():
    net = fleet()
    assert taken(net, "a2", "server", server_read()) == [] and net.draft.roster.find("a2").group == "g"
    other = server_read()
    other["secrets"]["vless_seed"] = "f" * 128
    with pytest.raises(Refused, match="a3's keys differ from g's, which a1 holds"):
        taken(net, "a3", "server", other)
    other = server_read()
    other["secrets"]["vless_clients"] = f"{LAPTOP} phone\n"
    with pytest.raises(Refused, match="phone has one id on a3 and another"):
        taken(net, "a3", "server", other)
    # Once live, a group's keys are the manager's.
    net.live = net.draft.model_copy(deep=True)
    net.live.keys["g"] = {**KEYS, "kcp_seed": "live"}
    with pytest.raises(Refused, match="which are live"):
        taken(net, "a4", "server", server_read())


def test_a_server_into_another_group_and_the_networks_settings():
    net = fleet()
    read = server_read(name="none", subscription="false", direct="true", relay_flags="")
    read["secrets"] = {**{k: make() for k, make in SHARED_KEYS.items()}, "vless_clients": f"{LAPTOP[:-1]}0 tv\n"}
    said = taken(net, "b1", "server", read, group="h")
    r = net.draft.roster
    assert [g.name for g in r.group] == ["g", "h"] and r.find("a1").group == "g"
    assert said[0].startswith("subscription: b1's differs from the network's") and r.subscription
    # direct is its group's own where it differs. r2 serves g alone, so b1 leaves it standby there.
    assert (r.direct, r.group[1].direct) == (False, True) and not any(w.startswith("direct") for w in said)
    assert r.find("r2").standby is True
    with pytest.raises(Refused, match="name is none, which names no group"):
        taken(Aggregate(), "b1", "server", server_read(name="none"))
    read["secrets"]["vless_clients"] = f"{PHONE} phone\n"
    with pytest.raises(Refused, match="lets in phone by the id of phone@g, which a relay serving both refuses"):
        taken(net, "b2", "server", read, group="h")
    # Its own phone, by an id of its own: another device of one name.
    read["secrets"]["vless_clients"] = f"{PHONE[:-1]}9 phone\n"
    taken(net, "b2", "server", read, group="h")
    assert net.draft.ids["phone@h"] == f"{PHONE[:-1]}9" and net.draft.ids["phone@g"] == PHONE


def test_a_canary_whose_id_was_a_device_takes_its_line():
    net = Aggregate()
    taken(net, "r1", "relay", relay_read(R1))
    read = server_read()
    read["secrets"]["vless_clients"] = f"{PHONE} phone\n{CANARY} watcher desktop\n"
    taken(net, "a1", "server", read)
    assert net.draft.roster.group[0].devices == ["phone", "watcher"]
    said = taken(net, "c1", "canary", canary_read(), watches="r1")
    assert said == ["watcher, a device of g, has c1's id: it goes, and the servers know the id as canary-c1 from "
                    "Publish on"]
    assert net.draft.roster.group[0].devices == ["phone"] and net.draft.ids["canary-c1@g"] == CANARY
    # A line from before ids at relays carries the id itself.
    raw = takeover.read(output("canary", {}, {"targets": f"canary/1 r1@g www.example.net 203.0.113.1 443 P S E {CANARY}\n"}),
                        "canary")
    taken(net, "c1", "canary", raw, watches="r1")
    assert net.draft.ids["canary-c1@g"] == CANARY
    # One whose servers aren't taken over yet: its id at relays derives from
    # nothing known, and no server may take it, so it gets a new one.
    net = Aggregate()
    taken(net, "r1", "relay", relay_read(R1))
    said = taken(net, "c1", "canary", canary_read(), watches="r1")
    assert said == [("c1's line for r1 carries an id at relays that derives from no id its servers reported: it gets a "
                     "new one at Publish")]
    assert at_relay(KEYS["relay_seed"], CANARY) not in net.draft.ids.values()
    with pytest.raises(Refused, match="give the ticket what c2 watches"):
        taken(net, "c2", "canary", canary_read())
    with pytest.raises(Refused, match="c2 holds no targets line with an id"):
        taken(net, "c2", "canary", takeover.read(output("canary", {}, {"targets": "# none yet"}), "canary"), watches="r1")


def test_a_relay_is_taken_over_under_its_own_name():
    with pytest.raises(Refused, match="names itself r1: take it over as r1"):
        taken(Aggregate(), "x", "relay", relay_read(R1))
    with pytest.raises(Refused, match="serves no group yet"):
        taken(Aggregate(), "r1", "relay", takeover.read(output("relay", {"name": "r1"}, {}), "relay"))
    net = Aggregate()
    taken(net, "r1", "relay", relay_read(R1, ipv6="block"))
    said = taken(net, "r2", "relay", relay_read(R2, via=f"{relay_line(R1)}\nrelay/1 r3 n h s pk sid E", via_link="xhttp"))
    r2 = net.draft.roster.find("r2")
    assert (r2.via, r2.via_link, r2.ipv6, net.draft.roster.ipv6) == (["r1"], "xhttp", "allow", "block")
    assert said == ["goes via r3, not taken over yet: take them over first, then r2 again, or its via changes at Publish"]


def test_a_relay_taken_over_keeps_its_sni_names_and_its_doors_edges():
    from test_alerts import row

    net = fleet()
    door = draft.add_cdn(net, {"kind": "door", "of": "r1", "hosts": []})
    assert taken(net, "r1", "relay", relay_read(R1, cdn_hosts="c.example.net, d.example.net",
                                                http_origin_from="192.0.2.1, 198.51.100.0/24")) == []
    r = net.draft.roster
    assert [(c.kind, [h.host for h in c.hosts], c.edges) for c in r.cdns.values() if c.of == "r1"] == [
        ("door", [], ["192.0.2.1", "198.51.100.0/24"]), ("site", ["c.example.net"], None),
        ("site", ["d.example.net"], None)]
    # A relay of 0.28 takes both from them: its first document sets what it has.
    net.observed.rows = {"r1": {**row(), "version": "0.28.0"}}
    r1 = next(m for m in apply.preview(net)[0].machines if m.name == "r1")
    assert (r1.state, r1.changes) == ("first", []), [c.summary for c in r1.changes]
    said = taken(net, "r1", "relay", relay_read(R1, cdn_hosts="bad_host", http_origin_from="any"))
    assert said == ["its cdn_hosts names 'bad_host', which is no host name: it goes"]
    assert net.draft.roster.cdns[door].edges == ["192.0.2.1", "198.51.100.0/24"], "edges set stay"


def test_a_takeover_refused_leaves_the_draft_as_it_was():
    net = fleet()
    before = net.draft
    with pytest.raises(CoreException, match="a1 is a server in the draft, not a relay"):
        taken(net, "a1", "relay", relay_read(R1))
    bad = server_read()
    bad["secrets"]["reality_key"] = "notakey"
    with pytest.raises(Refused, match="not an X25519 private key"):
        taken(net, "a1", "server", bad)
    assert net.draft is before
