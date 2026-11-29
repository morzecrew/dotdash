import base64
import json
import subprocess

import pytest
from dotdash_manager import Refused, adopt, state
from dotdash_manager.cli import app
from dotdash_manager.roster import loads
from typer.testing import CliRunner

ROSTER = ('target = "file:///t"\nkey = "k"\nidentity = "i"\nauthority = "a"\nsubscription = true\n'
          '[[group]]\nname = "g"\ndevices = ["phone", "laptop"]\n[[group]]\nname = "h"\ndevices = ["tv"]\n'
          '[[server]]\nname = "a"\ngroup = "g"\n[[relay]]\nname = "r1"\n')
PHONE, OLD, R1 = "6e3c4bd2-5a4f-4b8e-9d1e-0f2a3b4c5d6e", "0f2a3b4c-5d6e-4b8e-9d1e-6e3c4bd25a4f", "1d1e0f2a-3b4c-4d6e-8e3c-4bd25a4f9d1e"


def server_output(clients: str, **override) -> str:
    """What adopt.COMMAND prints on a server holding these."""
    values = {k: make() for k, make in state.SHARED_KEYS.items()} | override | {"vless_clients": clients}
    return "".join(f"{k} {base64.b64encode(v.encode()).decode()}\n" for k, v in values.items())


def test_command_prints_what_parse_reads(tmp_path):
    for k, make in state.SHARED_KEYS.items():
        (tmp_path / k).write_text(make() + "\n")
    (tmp_path / "vless_clients").write_text(f"{PHONE} phone\n")
    out = subprocess.run(["sh", "-c", adopt.COMMAND.replace("/run/dotdash/secrets", str(tmp_path))],
                         capture_output=True, text=True, check=True).stdout
    keys, ids, unnamed, desktops = adopt.parse(out)
    assert set(keys) == set(state.SHARED_KEYS) and ids == {"phone": PHONE} and unnamed == 0 and desktops == set()
    assert keys["xhttp_path"] == (tmp_path / "xhttp_path").read_text().strip()
    # A server from before relay ids has no relay_seed: the manager keeps its own.
    (tmp_path / "relay_seed").unlink()
    out = subprocess.run(["sh", "-c", adopt.COMMAND.replace("/run/dotdash/secrets", str(tmp_path))],
                         capture_output=True, text=True, check=True).stdout
    assert "relay_seed" not in adopt.parse(out)[0]
    (tmp_path / "kcp_seed").unlink()
    out = subprocess.run(["sh", "-c", adopt.COMMAND.replace("/run/dotdash/secrets", str(tmp_path))],
                         capture_output=True, text=True, check=True).stdout
    with pytest.raises(Refused, match="lacks kcp_seed"):
        adopt.parse(out)


def test_parse_refuses_what_no_server_printed():
    good = server_output(f"{PHONE} phone\n")
    for text, says in [
        (good + "upstreams eA==\n", "none of its shared keys"),
        (good.replace("kcp_seed", "#kcp"), "none of its shared keys"),
        ("\n".join(line for line in good.splitlines() if not line.startswith("kcp_seed")), "lacks kcp_seed"),
        (server_output("nope phone\n"), "does not start with a UUID"),
        (server_output(f"{PHONE} Phone\n"), "not a name the roster can hold"),
        (server_output(f"{PHONE} phone\n{OLD} phone\n"), "names phone twice"),
        (server_output("x", reality_key="notakey"), "not an X25519 private key"),
        (server_output("x", vless_seed="two words"), "more than one word"),
    ]:
        with pytest.raises(Refused, match=says):
            adopt.parse(text)


def test_take_keeps_the_groups_names_and_says_who_moves():
    net = loads(ROSTER)
    made = {k: "made" for k in state.SHARED_KEYS}
    st = {"keys": {"g": dict(made), "h": dict(made)}, "ids": {"phone": "new", "laptop": "new2", "tv": "new3"}}
    keys, ids, unnamed, _ = adopt.parse(server_output(f"# devices\n{PHONE} phone\n{OLD} tablet\n{R1} relay-r1\n{OLD}\n"))
    said = adopt.take(st, net, "g", keys, ids, unnamed)
    # Its relay_seed too: the relays' ids there stay what they were.
    assert st["keys"]["g"] == keys and keys["relay_seed"] and st["keys"]["h"] == made
    assert st["ids"]["phone"] == PHONE and "relay-r1" not in st["ids"] and st["ids"]["laptop"] == "new2"
    assert said[0] == "adopted: the server's keys, as g's; ids of 1 of g's 2 names"
    assert "new to the server, so new links: laptop" in said
    assert said[2].startswith("relays' clients of the release before, dropped at the next sync") and said[2].endswith("relay-r1")
    assert said[3] == "on the server but not in g, losing access at the next sync unless added: tablet"
    assert said[4].startswith("1 line(s)")


def test_take_refuses_ids_xray_takes_for_one():
    st = {"keys": {"g": {}}, "ids": {}}
    keys, ids, unnamed, _ = adopt.parse(server_output(f"{PHONE} phone\n{PHONE[:14]}ffff{PHONE[18:]} laptop\n"))
    with pytest.raises(Refused, match="phone and laptop have ids that differ only in bytes 6 and 7"):
        adopt.take(st, loads(ROSTER), "g", keys, ids, unnamed)


def test_cli_adopts_once_and_not_after_a_publish(tmp_path, monkeypatch):
    (tmp_path / "network.toml").write_text(ROSTER)
    monkeypatch.chdir(tmp_path)
    # One process runs every invocation here, and a run's lock lasts as long as it.
    monkeypatch.setattr(state, "lock", lambda path: 0)
    run = CliRunner().invoke
    out = server_output(f"{PHONE} phone\n")
    r = run(app, ["adopt", "a"], input=out)
    assert r.exit_code == 0, r.output
    st = json.loads((tmp_path / "dotdash-state.json").read_text())
    assert st["ids"]["phone"] == PHONE and st["keys"]["g"] == adopt.parse(out)[0]
    assert run(app, ["adopt", "r1"], input=out).exit_code != 0
    st["published"] = {"inst_1": {"digest": "d", "at": 1}}
    (tmp_path / "dotdash-state.json").write_text(json.dumps(st))
    r = run(app, ["adopt", "a"], input=server_output(f"{OLD} phone\n"))
    assert r.exit_code != 0 and "already published" in str(r.exception)
    assert run(app, ["adopt", "a", "--force"], input=server_output(f"{OLD} phone\n")).exit_code == 0
    assert json.loads((tmp_path / "dotdash-state.json").read_text())["ids"]["phone"] == OLD


def test_adopt_makes_the_state_of_a_roster_naming_the_server_joined(tmp_path, monkeypatch):
    (tmp_path / "network.toml").write_text(ROSTER.replace('name = "a"\n', 'name = "a"\nid = "inst_A"\nkey = "RWa"\n'))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(state, "lock", lambda path: 0)
    out = server_output(f"{PHONE} phone\n")
    r = CliRunner().invoke(app, ["adopt", "a"], input=out)
    assert r.exit_code == 0, r.output
    assert json.loads((tmp_path / "dotdash-state.json").read_text())["keys"]["g"] == adopt.parse(out)[0]


def test_parse_takes_the_first_word_of_a_key_file_and_no_newline():
    keys, _, _, _ = adopt.parse(server_output("", reality_short_id="0123456789abcdef\n"))
    assert keys["reality_short_id"] == "0123456789abcdef"


def test_adopt_names_the_desktops_the_roster_does_not():
    net = loads(ROSTER.replace('subscription = true\n', 'subscription = true\ndesktops = ["pc"]\n')
                .replace('devices = ["phone", "laptop"]', 'devices = ["phone", "laptop", "pc"]'))
    st = {"keys": {"g": {}}, "ids": {}}
    PC = "2e3c4bd2-5a4f-4b8e-9d1e-0f2a3b4c5d6e"
    keys, ids, unnamed, desktops = adopt.parse(server_output(f"{PHONE} phone mobile\n{OLD} laptop desktop\n{PC} pc desktop\n"))
    assert desktops == {"laptop", "pc"}
    said = adopt.take(st, net, "g", keys, ids, unnamed, desktops)
    assert said[-1] == ("desktops on the server but not in the roster's desktops, getting CDN links at the next sync "
                        "unless added: laptop")


def test_command_prints_the_settings_morzer_gives(tmp_path):
    for k, make in state.SHARED_KEYS.items():
        (tmp_path / k).write_text(make() + "\n")
    (tmp_path / "vless_clients").write_text(f"{PHONE} phone\n")
    fake = tmp_path / "bin"
    fake.mkdir()
    # A morzer that knows every setting but direct, as a release before it.
    (fake / "morzer").write_text('#!/bin/sh\ncase $5 in\n subscription) echo true;;\n cdn_hosts) echo cdn.example.net;;\n'
                                ' pools) printf "# a comment\\nhome phone 203.0.113.5\\n";;\n'
                                ' relay_flags) printf "# a comment\\nr1 off=mkcp split\\n";;\n *) exit 1;;\nesac\n')
    (fake / "morzer").chmod(0o755)
    out = subprocess.run(["sh", "-c", adopt.COMMAND.replace("/run/dotdash/secrets", str(tmp_path))], capture_output=True,
                         text=True, check=True, env={"PATH": f"{fake}:/usr/bin:/bin"}).stdout
    assert adopt.parse(out)[1] == {"phone": PHONE}
    assert adopt.settings(out) == {"subscription": "true", "cdn_hosts": "cdn.example.net",
                                   "pools": "# a comment\nhome phone 203.0.113.5", "relay_flags": "# a comment\nr1 off=mkcp split"}


def test_changes_names_what_the_first_sync_would_change():
    net = loads(ROSTER.replace("subscription = true\n", 'direct = false\npools = { home = ["203.0.113.5", "phone"] }\n'))
    a = net.find("a")
    said = adopt.changes(net, a, {"subscription": "true", "cdn_hosts": "cdn.example.net", "direct": "true",
                                  "pools": "# a comment\nhome phone 203.0.113.5\nwork laptop", "name": "old"})
    assert said[0] == "subscription: the server has true, the roster false, which the next sync sets: every device's subscription URL stops"
    assert said[1] == "cdn_hosts: the server has cdn.example.net, its [[server]] none, which the next sync sets"
    assert said[2].startswith("pools: ") and said[3].startswith("direct: the server has true, the roster false")
    assert said[4].startswith("name: the server has old, its group g, which the next sync sets")
    assert said[5].startswith("join the relays before this server")
    # The same settings, or a release that gives none, leave only the order to join in.
    same = {"subscription": "false", "cdn_hosts": "none", "direct": "false", "pools": "# One pool per line\nhome phone 203.0.113.5",
            "name": "g"}
    assert adopt.changes(net, a, same) == adopt.changes(net, a, {"name": "none"}) == adopt.changes(net, a, {}) == said[5:]
    assert adopt.changes(loads(ROSTER.split("[[relay]]")[0]), a, {}) == []


def test_changes_names_hand_made_relay_flags_and_a_differing_cdn_extra_or_servers():
    """The manager writes relay_flags whole, from the roster and its canaries:
    a hand-made off= or split the roster doesn't pin would go at the first
    sync, for good on a relay no canary watches."""
    net = loads(ROSTER.replace("subscription = true\n", 'subscription = true\ncdn_extra = { "e.example.net" = { a = 1 } }\n')
                .replace('name = "r1"\n', 'name = "r1"\nsplit = true\n[[relay]]\nname = "r2"\nstandby = true\n'
                         '[[relay]]\nname = "r3"\ngroups = ["h"]\n'))
    a = net.find("a")
    said = adopt.changes(net, a, {"relay_flags": "# hand-made\nr1 off=mkcp,cdn:c.example.net\nr2 standby\nr3 off=reality\nr9 split",
                                  "cdn_extra": 'e.example.net {"a": 2}\nf.example.net {"b": 1}', "servers": "self,a2.example.net"})
    assert said[0] == ("servers: the server has self,a2.example.net, the roster self and 0 other server(s) of g, which the "
                       "next sync sets, by their facts' domains: devices lose links to the rest")
    assert said[1] == ("cdn_extra: the server's differs from the roster's for e.example.net, f.example.net, which the next "
                       "sync sets: links through those hosts change")
    # r3 serves h alone, so a's relay_flags line for it goes too.
    assert said[2] == ("relay_flags: the server has r1 off=cdn:c.example.net,mkcp; r3 off=reality; r9 split, the roster "
                       "r1 split, which the next sync sets: pin a relay's own off=, split, standby and via in its [[relay]] to keep them")
    assert said[3].startswith("join the relays before this server")
    # A spare gets every path off at the next sync.
    spare = loads(ROSTER.replace('name = "r1"\n', 'name = "r1"\nspare = true\nsplit = true\n'))
    assert adopt.changes(spare, a, {"relay_flags": "r1 standby"})[0] == (
        "relay_flags: the server has r1 standby, the roster r1 off=hysteria2,mkcp,reality,xhttp, which the next sync sets: "
        "pin a relay's own off=, split, standby and via in its [[relay]] to keep them")


def test_changes_compares_a_relays_via_with_the_rosters():
    """A chain run by hand has via= in relay_flags: one the roster's via
    matches stays, and one it lacks is said, as the next sync drops it and
    the relay behind loses its way in."""
    net = loads(ROSTER + '[[relay]]\nname = "r2"\nvia = ["r1"]\n')
    a = net.find("a")
    # Repeated lines, and a relay naming itself, as the servers read them.
    assert adopt.changes(net, a, {"relay_flags": "r2 via=r1,r2\nr2 via=r1"}) == adopt.changes(net, a, {})
    assert adopt.changes(net, a, {"relay_flags": "# none"})[0] == (
        "relay_flags: the server has none, the roster r2 via=r1, which the next sync sets: pin a relay's own off=, split, "
        "standby and via in its [[relay]] to keep them")
    said = adopt.changes(loads(ROSTER + '[[relay]]\nname = "r2"\n'), a, {"relay_flags": "r2 standby via=r1"})
    assert said[0].startswith("relay_flags: the server has r2 standby via=r1, the roster none, ")


def test_changes_says_nothing_of_flags_extras_and_servers_the_roster_has():
    net = loads(ROSTER.replace("subscription = true\n", 'subscription = true\ncdn_extra = { "e.example.net" = { a = [1, 2] } }\n')
                .replace('[[server]]\nname = "a"\ngroup = "g"\n', '[[server]]\nname = "a"\ngroup = "g"\n[[server]]\nname = "b"\ngroup = "g"\n')
                .replace('name = "r1"\n', 'name = "r1"\noff = ["cdn:c.example.net", "mkcp"]\nsplit = true\n'
                         '[[relay]]\nname = "r2"\nspare = true\n'))
    join = adopt.changes(net, net.find("a"), {})
    assert adopt.changes(net, net.find("a"), {
        "relay_flags": "# One relay per line\nr1 split off=mkcp\nr1 off=cdn:c.example.net\nr2 off=reality,xhttp,mkcp,hysteria2,cdn:d.example.net",
        "cdn_extra": '# a comment\ne.example.net {\n  "a": [1,\n 2]\n}', "servers": "self, b.example.net"}) == join
    # A server leaving cdn_extra and relay_flags at none and empty, and a roster with none.
    bare = loads(ROSTER.split("[[relay]]")[0])
    assert adopt.changes(bare, bare.find("a"), {"relay_flags": "# One relay per line", "cdn_extra": "none", "servers": "self"}) == []
