import json
import os
import subprocess
import time

import pytest
from forze.base.exceptions import CoreException
from dotdash_manager import Refused
from dotdash_manager.adapters.morzer import Authority, Morzer, check, roster, to_yaml
from dotdash_manager.core import keys
from dotdash_manager.core.roster import loads
from dotdash_manager.core.status import OLDER

HEAD = '[[group]]\nname = "g"\n'
KEY, PUBLIC = keys.signing_key()
AUTH = Authority(target="t", key=KEY, public=PUBLIC, identity="AGE-SECRET-KEY-1TEST\n",
                 credentials="kind: s3\nsecret: hush\n")


def adapter(text: str, binary: str = "morzer") -> Morzer:
    return Morzer(AUTH, loads(HEAD + text).machines, binary)
RELAY = {"entry_host": "203.0.113.5", "site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
         "kcp": {"port": 8447, "header": "dtls", "open": "none", "seed": "K"}, "cdn_hosts": ["c.example.net"],
         "traffic": {"started": 1, "devices": {"phone@a": 10}}, "name": "edge-1", "nonce": "0123456789abcdef",
         "groups": {"a": {"state": "live", "servers": {"a.example.net": True}, "devices": 1, "digest": "0123abcd",
                          "list_age": 42}, "b": {"state": "starting"}}}
SERVER = {"domain": "a.example.net", "https_port": 443, "public_key": "P", "encryption": "mlkem768x25519plus.native.0rtt.x"}
CANARY = {"server": "www.example.net", "address": "203.0.113.5", "public_key": "", "checked_at": 1, "internet": None,
          "paths": {"reality": True, "xhttp-reality": False}, "cdn": {"c.example.net": True}, "reality_split": None,
          "blocked_by": None,
          "latency_ms": {"reality": 120}, "direct_ms": None}


def scored(score) -> dict:
    """SERVER with its exit scored so."""
    return {**SERVER, "exit": {"ipv4": "203.0.113.7", "score": score}}


def test_facts_as_the_bundles_print_them_pass_their_nulls_left_out():
    # RELAY is a 0.28 relay on a borrowed site: no own_site, cdn_path or cert_days.
    assert check("relay", RELAY) == (RELAY, "")
    own = {**RELAY, "site": "r1.example.net", "own_site": {"xhttp_path": "x"}, "cdn_path": "c", "cert_days": 60}
    assert check("relay", own) == (own, ""), "a 0.29 relay, on its own domain"
    assert check("server", SERVER) == (SERVER, "")
    exit_ = {"ipv4": "203.0.113.7", "flag": "\U0001F1E9\U0001F1EA"}
    assert check("server", {**SERVER, "exit": exit_}) == ({**SERVER, "exit": exit_}, "")
    full = {**exit_, "score": {"risk": 66, "type": "Hosting", "proxy": False, "vpn": True, "hosting": True},
            "direct": False}
    assert check("server", {**SERVER, "exit": full}) == ({**SERVER, "exit": full}, "")
    assert check("server", {**SERVER, "exit": {**exit_, "score": {"vpn": False}}})[1] == "", "each field as known"
    ups = {"upstream-0": {"alive": True, "delay_ms": 120}, "upstream-b1": {"alive": False, "delay_ms": None},
           "ipv6-0": {"alive": True, "delay_ms": 0}}
    assert check("server", {**SERVER, "upstreams": ups}) == (
        {**SERVER, "upstreams": {**ups, "upstream-b1": {"alive": False}}}, ""), "a dead line's null delay left out"
    f, why = check("canary", CANARY)
    assert why == "" and f == {k: v for k, v in CANARY.items() if v is not None}
    assert check("relay", {**RELAY, "kcp": None, "later": [1, {"x": True}]})[0] == {
        **{k: v for k, v in RELAY.items() if k != "kcp"}, "later": [1, {"x": True}]}


def test_a_canarys_target_not_read_yet_passes_as_a_reading_of_no_path():
    """0.25's facts give a target its probe has not read yet with measured_at
    null and nothing found, which health.judge counts neither way."""
    unread = {"server": "www.example.net", "address": "203.0.113.5", "public_key": "P", "measured_at": None,
              "paths": {}, "cdn": {}, "reality_split": None, "burst": None, "stalled_up": []}
    read = {**unread, "measured_at": 1796165083, "paths": {"reality": True}, "reality_split": True}
    f, why = check("canary", {"checked_at": 1796165090, "internet": None, "targets": {"r1@a": unread, "r1@b": read}})
    assert why == "" and f["targets"] == {"r1@a": {k: v for k, v in unread.items() if v is not None},
                                          "r1@b": {k: v for k, v in read.items() if v is not None}}


@pytest.mark.parametrize(("kind", "doc", "says"), [
    ("relay", [], "not a JSON object"),
    ("relay", {}, "entry_host: Field required"),
    ("relay", {**RELAY, "kcp": {"header": "dtls", "seed": "K"}}, "kcp.port: Field required"),
    ("relay", {**RELAY, "name": "x\n203.0.113.9 evil.example P S E"}, "facts.name holds whitespace"),
    ("relay", {**RELAY, "entry_host": "203.0.113.5 cdn-only"}, "facts.entry_host holds whitespace"),
    ("relay", {**RELAY, "encryption": 'none","address":"evil.example'}, "facts.encryption holds"),
    ("relay", {**RELAY, "site": ""}, "site: String should have at least 1 character"),
    ("relay", {**RELAY, "cdn_hosts": "c.example.net"}, "cdn_hosts: Input should be a valid list"),
    ("relay", {**RELAY, "cdn_only": "false"}, "cdn_only: Input should be a valid boolean"),
    ("relay", {**RELAY, "traffic": {"started": 1, "devices": {"phone": "10"}}}, "traffic.devices.phone"),
    ("relay", {**RELAY, "groups": {"a": {"state": "live", "digest": "evil"}}}, "groups.a.digest"),
    ("relay", {**RELAY, "groups": {"a-b": {"state": "live"}}}, "groups.a-b.[key]"),
    ("relay", {**RELAY, "groups": {"a": {"devices": 3}}}, "groups.a.state: Field required"),
    ("relay", {**RELAY, "nonce": "0123"}, "nonce: String should match"),
    ("relay", {**RELAY, "name": "a/b"}, "name: String should match"),
    ("server", {**SERVER, "https_port": "443"}, "https_port: Input should be a valid integer"),
    ("server", {**SERVER, "https_port": True}, "https_port: Input should be a valid integer"),
    ("server", {**SERVER, "hysteria2_port": 70000}, "hysteria2_port"),
    ("server", {**SERVER, "exit": "\U0001F1E9\U0001F1EA 203.0.113.7"}, "facts.exit holds whitespace"),
    ("server", {**SERVER, "exit": {"ipv4": "evil.example"}}, "exit.ipv4: String should match"),
    ("server", {**SERVER, "exit": {"ipv4": "203.0.113.7", "flag": "DE"}}, "exit.flag: String should match"),
    ("server", {**SERVER, "exit": {"ipv4": "203.0.113.7", "direct": "true"}}, "exit.direct: Input should be a valid bool"),
    ("server", scored("risk 66"), "facts.exit.score holds whitespace"),
    ("server", scored([66]), "exit.score: Input should be"),
    ("server", scored({"risk": 101}), "exit.score.risk: Input should be less"),
    ("server", scored({"risk": "66"}), "exit.score.risk: Input should be a valid integer"),
    ("server", scored({"risk": True}), "exit.score.risk: Input should be a valid integer"),
    ("server", scored({"type": "Hosting\u2028evil"}), "facts.exit.score.type holds"),
    ("server", scored({"type": "evil.example"}), "exit.score.type: String should match"),
    ("server", scored({"vpn": "false"}), "exit.score.vpn: Input should be a valid boolean"),
    ("server", {**SERVER, "upstreams": {"203.0.113.9:1080": {"alive": True}}}, "upstreams.203.0.113.9:1080.[key]"),
    ("server", {**SERVER, "upstreams": {"upstream-0": {"alive": "true"}}}, "upstreams.upstream-0.alive: Input should be"),
    ("server", {**SERVER, "upstreams": {"upstream-0": {"delay_ms": 5}}}, "upstreams.upstream-0.alive: Field required"),
    ("server", {**SERVER, "upstreams": {"upstream-0": {"alive": True, "delay_ms": -1}}}, "delay_ms: Input should be"),
    ("canary", {**CANARY, "paths": {"reality\x1b[2J": False}}, "facts.paths holds"),
    ("canary", {**CANARY, "paths": {"Reality,xhttp": False}}, "paths.Reality,xhttp.[key]"),
    ("canary", {**CANARY, "paths": {"reality": "true"}}, "paths.reality: Input should be a valid boolean"),
    ("canary", {**CANARY, "internet": "false"}, "internet: Input should be a valid boolean"),
    ("canary", {**CANARY, "cdn": {'c.example.net"}': True}}, "facts.cdn holds"),
    ("canary", {**CANARY, "cdn": {"c.example.net": "true"}}, "cdn.c.example.net: Input should be a valid boolean"),
])
def test_facts_that_would_crash_a_sync_or_reach_devices_are_refused(kind, doc, says):
    f, why = check(kind, doc)
    assert f is None and says in why, why
    assert "\x1b" not in why and "evil" not in why, "the reason names keys, never a value"


def test_a_failed_read_takes_the_last_good_facts_for_a_day():
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n')
    ok = lambda *args, stdin=None: subprocess.CompletedProcess(args, 0, json.dumps({"data": {"facts": json.dumps(RELAY)}}), "")
    fail = lambda *args, stdin=None: subprocess.CompletedProcess(args, 1, "", "age: no identity matched\n")
    kept = {"gone": {"id": "inst_G", "at": 0, "facts": RELAY}}
    mz.run = ok
    assert mz.gather(kept, 1000) == ({"r1": RELAY}, {})
    assert kept == {"r1": {"id": "inst_R1", "at": 1000, "facts": RELAY}}, "a machine left the roster: its facts go"
    mz.run = fail
    assert mz.gather(kept, 1000 + 5 * 3600) == ({"r1": RELAY}, {
        "r1": "age: no identity matched; its facts of 5 h ago stand in, for 24 h at most"})
    assert kept["r1"]["at"] == 1000, "a stand-in is no new reading"
    facts, said = mz.gather(kept, 1000 + 25 * 3600)
    assert facts == {} and "its last facts are 25 h old, past 24 h: LEFT OUT of every document" in said["r1"]
    # Another installation under the name: the old one's facts aren't its.
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_NEW"\nkey = "RWr"\n')
    mz.run = fail
    assert mz.gather(kept, 1001)[0] == {}


def test_a_morzer_call_that_hangs_fails_in_time(tmp_path, monkeypatch):
    from dotdash_manager.adapters import morzer

    monkeypatch.setattr(morzer, "TIMEOUT", 0.2)
    bin_ = tmp_path / "morzer"
    bin_.write_text("#!/bin/sh\nexec sleep 30\n")
    bin_.chmod(0o755)
    mz = adapter("", str(bin_))
    began = time.monotonic()
    r = mz.run("state", "facts", "--json")
    assert time.monotonic() - began < 5
    assert r.returncode == 124 and r.stderr == "morzer state facts gave no answer in 0.2 s: is the target reachable?"


def test_gather_leaves_refused_facts_out_and_says_why():
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n')
    bad = {**RELAY, "kcp": {"header": "dtls", "seed": "K"}}
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 0, json.dumps({"data": {"facts": json.dumps(bad)}}), "")
    assert mz.gather() == ({}, {"r1": "its facts are refused: kcp.port: Field required; left out"})


def test_to_yaml():
    assert to_yaml({"secrets": {"a": "x\ny"}, "unset": {"parameters": ["relays"]}}) == \
        'secrets:\n  a: "x\\ny"\nunset:\n  parameters: ["relays"]\n'


def test_morzer_roster_lists_who_joined():
    assert roster(loads(HEAD).machines) == "schema: 1\ninstallations: []\n"
    net = loads(HEAD + '[[server]]\nname = "a"\nid = "inst_A"\nkey = "RWa"\n[[relay]]\nname = "r1"\n')
    assert roster(net.machines).splitlines()[2:] == ["  - product: dotdash", "    id: inst_A", "    key: RWa"]


def test_rows_keeps_verified_rows_of_joined_machines():
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n[[relay]]\nname = "r2"\nid = "inst_R2"\nkey = "RWs"\n')
    out = {"data": {"rows": [
        {"installation_id": "inst_R1", "signature": "verified", "age": "40m", "stale": False,
         "row": {"health": {"services": 5, "running": 4}}},
        {"installation_id": "inst_R2", "signature": "signed-by-another-key", "age": "1m", "row": {"health": {}}},
        {"installation_id": "inst_X", "signature": "verified", "row": {"health": {}}}]}}
    seen = []
    mz.run = lambda *args, stdin=None: seen.append(args) or subprocess.CompletedProcess(args, 0, json.dumps(out), "")
    assert mz.rows() == {"r1": {"age": "40m", "stale": False, "services": 5, "running": 4, "problem": "",
                                "version": None, "morzer": None, "staged": None, "facts_problem": None, "sync": None,
                                "published_at": None, "drift": None, "operation": None, "backup": None}}
    # A machine writes its own row: what is not a count says nothing.
    out["data"]["rows"][0]["row"]["health"] = {"services": "\x1b[2J5", "running": 4}
    assert mz.rows()["r1"]["services"] is None
    out["data"]["rows"][0]["row"]["health"] = ["not", "an", "object"]
    assert mz.rows()["r1"]["running"] is None
    # Each machine at its own prefix, with a roster of it alone.
    assert [a[:3] for a in seen[:2]] == [("fleet", "ls", "t/backups/r1"), ("fleet", "ls", "t/backups/r2")]
    assert "--stale-after" in seen[0] and seen[0][seen[0].index("--expect") + 1] == roster(mz.machines[:1])
    # Its morzer's release, and what became of the release its document named.
    out["data"]["rows"][0]["row"].update(manager_version="0.21.0", sync={"enabled": True, "release": {
        "version": "0.26.0", "state": "refused", "class": "gate", "at": "2026-12-03T02:10:00Z"}})
    r1 = mz.rows()["r1"]
    assert r1["morzer"] == "0.21.0" and r1["sync"]["release"] == {
        "version": "0.26.0", "hold": False, "state": "refused", "why": "gate", "at": "2026-12-03T02:10:00Z"}
    # How many attestations it keeps, here and on each target, where its morzer says (0.24, row schema 8):
    # None for every one, absent where it doesn't say.
    out["data"]["rows"][0]["row"]["backup"] = {"targets": 1}
    assert "attestations_kept" not in mz.rows()["r1"]["backup"]
    out["data"]["rows"][0]["row"]["backup"] |= {"attestations": {"kept": None, "kept_remote": None}}
    b = mz.rows()["r1"]["backup"]
    assert (b["attestations_kept"], b["attestations_kept_remote"]) == (None, None)
    out["data"]["rows"][0]["row"]["backup"] |= {"attestations": {"kept": 500, "kept_remote": "x"}}
    b = mz.rows()["r1"]["backup"]
    assert (b["attestations_kept"], b["attestations_kept_remote"]) == (500, None), "only a number is a count"
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 1, "", "no target")
    assert (mz.rows(), mz.unread) == ({}, {"r1", "r2"}), "no answer: unread, which observe keeps the last row for"


def test_a_row_a_newer_morzer_wrote_and_a_refusal_for_it_say_update_the_manager():
    """morzer refuses such a row whole (its FleetRow.Validate): fleet ls prints
    it verified, with no row and that problem, and state facts and state
    publish refuse the machine for it. Every --json answer names the release
    of the morzer that gave it."""
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n')
    newer = "it was written by a newer manager (schema 7, this manager reads 6)"
    out = {"ok": False, "manager_version": "0.21.0",
           "data": {"rows": [{"installation_id": "inst_R1", "signature": "verified", "problem": newer}]}}
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 1, json.dumps(out), "")
    assert (mz.rows(), mz.newer) == ({}, {"r1": "0.21.0"})
    out["data"]["rows"][0]["signature"] = "signed-by-another-key"
    assert (mz.rows(), mz.newer, mz.unread) == ({}, {}, set()), "a row that doesn't verify says nothing"
    refused = {"ok": False, "manager_version": "0.21.0", "error": {
        "message": f"the row of dotdash inst_R1 does not verify against the roster's key: {newer}"}}
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 2, json.dumps(refused), "")
    assert mz.publish(mz.machines[0], {}, 60) == (0, OLDER)
    assert mz.facts(mz.machines[0]) == (None, OLDER)


def test_a_facts_pair_read_mid_write_is_read_again_and_an_error_shows_its_message(monkeypatch):
    """state facts reads the ciphertext and its signature in two requests, so a
    pair the machine writes between them reads as signed by no key: read again,
    once. Whatever still fails says morzer's message and hint, not its JSON."""
    import dotdash_manager.adapters.morzer as module
    monkeypatch.setattr(module, "TORN_WAIT", 0)
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n')
    torn = {"ok": False, "error": {"message": "the facts beside the row of dotdash-canary inst_C1 are not signed by "
                                              "the key the roster lists for it", "hint": "only the machine's key vouches"}}
    calls = []

    def run(*args, stdin=None):
        calls.append(args)
        if len(calls) == 1:
            return subprocess.CompletedProcess(args, 2, json.dumps(torn), "")
        return subprocess.CompletedProcess(args, 0, json.dumps({"data": {"facts": json.dumps(RELAY)}}), "")
    mz.run = run
    c1 = mz.machines[0]
    assert mz.facts(c1)[0] is not None and len(calls) == 2
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 2, json.dumps(torn), "")
    assert mz.facts(c1) == (None, "the facts beside the row of dotdash-canary inst_C1 are "
                                  "not signed by the key the roster lists for it (only the machine's key vouches)")
    other = {"ok": False, "error": {"message": "no facts are published beside the row of dotdash-canary inst_C1"}}
    calls.clear()
    mz.run = lambda *args, stdin=None: (calls.append(args), subprocess.CompletedProcess(args, 2, json.dumps(other), ""))[1]
    assert mz.facts(c1) == (None, "no facts are published beside the row of dotdash-canary inst_C1")
    assert len(calls) == 1, "only a torn pair is read again"


def test_a_row_read_mid_write_is_read_again_and_a_refusal_names_no_installation_id(monkeypatch):
    """fleet publish puts the row, then its signature: read between them, the
    row is bytes no key produced. A key the roster doesn't name is a real
    change, read once and said, as "its row" rather than by its id."""
    import dotdash_manager.adapters.morzer as module
    monkeypatch.setattr(module, "TORN_WAIT", 0)
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n')
    hint = "a document is encrypted only to a machine whose row the roster's key signed"
    refusal = lambda why: json.dumps({"ok": False, "error": {
        "message": f"the row of dotdash-relay inst_R1 does not verify against the roster's key: {why}", "hint": hint}})
    torn, calls = refusal("no key the roster names produced these bytes"), []

    def run(*args, stdin=None):
        calls.append(args)
        if len(calls) == 1:
            return subprocess.CompletedProcess(args, 2, torn, "")
        return subprocess.CompletedProcess(args, 0, json.dumps({"data": {"facts": json.dumps(RELAY)}}), "")
    mz.run = run
    assert mz.facts(mz.machines[0])[0] is not None and len(calls) == 2
    calls.clear()
    mz.run = lambda *args, stdin=None: (calls.append(args),
                                        subprocess.CompletedProcess(args, 2, refusal("signed by a key the roster "
                                                                                     "does not name"), ""))[1]
    assert mz.facts(mz.machines[0]) == (None, "its row does not verify against the roster's key: signed by a key the "
                                              f"roster does not name ({hint})")
    assert len(calls) == 1, "a key the roster doesn't name is no torn pair"
    # fleet ls: its row unverifiable as torn, then verified.
    rows = [{"installation_id": "inst_R1", "signature": "unverifiable",
             "problem": "no key the roster names produced these bytes"},
            {"installation_id": "inst_R1", "signature": "verified", "age": "1m", "row": {"health": {}}}]
    calls.clear()
    mz.run = lambda *args, stdin=None: (calls.append(args), subprocess.CompletedProcess(
        args, 0, json.dumps({"data": {"rows": [rows[min(len(calls), 2) - 1]]}}), ""))[1]
    assert mz.rows()["r1"]["age"] == "1m" and len(calls) == 2


def test_gather_reads_facts_side_by_side_and_keeps_who_answered():
    machines = "".join(f'[[relay]]\nname = "r{i}"\nid = "inst_{i}"\nkey = "RW{i}"\n' for i in range(6))
    mz = adapter(machines + '[[relay]]\nname = "new"\n')

    def run(*args, stdin=None):
        time.sleep(0.5)
        inst = args[args.index("--installation") + 1]
        if inst == "inst_3":
            return subprocess.CompletedProcess(args, 1, "", "no facts yet")
        return subprocess.CompletedProcess(args, 0, json.dumps({"data": {"facts": json.dumps({**RELAY, "site": inst})}}), "")
    mz.run = run
    began = time.monotonic()
    facts, said = mz.gather()
    assert time.monotonic() - began < 2 and said == {"r3": "no facts yet; left out"}
    assert facts == {f"r{i}": {**RELAY, "site": f"inst_{i}"} for i in (0, 1, 2, 4, 5)}


# A morzer that reads each file it is given by path, as morzer does (--key
# twice, as a publish reads it, and its ML-DSA key beside it), and prints
# what it read with the path.
FAKE = """#!/usr/bin/env python3
import json, os, sys
args, read = sys.argv[1:], {}
for flag in ("--key", "--identity", "--credentials-file", "--expect"):
    if flag in args:
        path = args[args.index(flag) + 1]
        times = 2 if flag == "--key" else 1
        read[flag] = [path] + [open(path).read() for _ in range(times)]
if "--key" in args and os.path.exists(path := args[args.index("--key") + 1] + ".mldsa65"):
    read["mldsa65"] = [path, open(path).read()]
print(json.dumps({"data": {"serial": 7, "read": read, "stdin": sys.stdin.read(), "args": args,
                           "fds": sorted(os.listdir("/proc/self/fd"))}}))
"""


@pytest.mark.parametrize("libc", [False, True])
def test_secrets_reach_morzer_as_in_memory_files_and_never_a_disk(tmp_path, monkeypatch, libc):
    if libc:
        monkeypatch.delattr(os, "memfd_create", raising=False)
    elif not hasattr(os, "memfd_create"):
        pytest.skip("this Python is built without os.memfd_create")
    bin_ = tmp_path / "bin" / "morzer"
    bin_.parent.mkdir()
    bin_.write_text(FAKE)
    bin_.chmod(0o755)
    mz = adapter('[[server]]\nname = "a"\nid = "inst_A"\nkey = "RWa"\n', str(bin_))
    before = set(os.listdir("/proc/self/fd"))
    r = mz.run("state", "publish", *mz.common(mz.machines[0]), "--key", mz.key, "--identity", mz.identity, "--file", "-",
               stdin="doc")
    out = json.loads(r.stdout)["data"]
    assert out["read"]["--key"][1:] == [AUTH.key, AUTH.key], "read twice, from its start each time"
    assert out["read"]["mldsa65"][1] == keys.authority_pq(AUTH.key)[0], "the ML-DSA key beside it"
    assert out["read"]["--identity"][1:] == [AUTH.identity]
    assert out["read"]["--credentials-file"][1:] == [AUTH.credentials]
    assert out["read"]["--expect"][1] == roster(mz.machines)
    # The keys through symlinks in a private directory, to their in-memory files; the rest at /dev/fd/<n>.
    links = os.path.dirname(out["read"]["--key"][0])
    assert out["read"]["mldsa65"][0] == out["read"]["--key"][0] + ".mldsa65" and not os.path.exists(links)
    assert all(v[0].startswith("/dev/fd/") for k, v in out["read"].items() if k not in ("--key", "mldsa65"))
    assert out["stdin"] == "doc", "the document goes on stdin"
    for secret in (AUTH.key, keys.authority_pq(AUTH.key)[0], AUTH.identity, AUTH.credentials):
        assert secret not in " ".join(out["args"]) and secret not in repr(mz.common(mz.machines[0]) + [mz.key])
    assert set(os.listdir("/proc/self/fd")) == before, "each fd closes after the call"
    assert [p.name for p in tmp_path.rglob("*")] == ["bin", "morzer"], "nothing written beside the binary"


def test_publish_sends_the_document_valid_for_as_long_as_asked(tmp_path):
    bin_ = tmp_path / "morzer"
    bin_.write_text(FAKE)
    bin_.chmod(0o755)
    mz = adapter('[[server]]\nname = "a"\nid = "inst_A"\nkey = "RWa"\n', str(bin_))
    seen = []
    run = mz.run
    mz.run = lambda *args, stdin=None: seen.append((args, stdin)) or run(*args, stdin=stdin)
    assert mz.publish(mz.machines[0], {"parameters": {"name": "g"}}, 30 * 86400) == (7, "")
    args, stdin = seen[0]
    assert args[args.index("--valid-for") + 1] == "2592000s" and args[args.index("--installation") + 1] == "inst_A"
    assert args[args.index("--key") + 1] is mz.key and stdin == 'parameters:\n  name: "g"\n'
    assert args[args.index("--target") + 1] == "t/backups/a"
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 1, "", "serial 5 is not newer\n")
    assert mz.publish(mz.machines[0], {}, 60) == (0, "serial 5 is not newer")


def test_reach_tells_a_target_that_answers_from_one_that_doesnt():
    """fleet ls, with the manager's credential and no roster: before any
    machine joins, state ls refuses an empty one."""
    mz = Morzer(Authority(target="s3://b/net", credentials="secret: c"), [])
    seen = []
    answer = lambda code, out: lambda *args, stdin=None: seen.append(args) or subprocess.CompletedProcess(args, code, out, "")
    mz.run = answer(0, json.dumps({"ok": True, "data": {"rows": [{}, {}]}}))
    assert mz.reach() == (True, "s3://b/net answers to the manager's credential")
    assert seen[0][:3] == ("fleet", "ls", "s3://b/net") and "--expect" not in seen[0] and "--credentials-file" in seen[0]
    mz.run = answer(1, json.dumps({"ok": False, "error": {"message": "AccessDenied"}}))
    assert mz.reach() == (False, "AccessDenied")
    mz.run = answer(124, "")
    assert mz.reach() == (False, "morzer fleet ls gave no answer")


def test_published_reads_each_machine_at_its_prefix_and_keeps_who_answered():
    mz = adapter('[[relay]]\nname = "r1"\nid = "inst_R1"\nkey = "RWr"\n[[relay]]\nname = "r2"\nid = "inst_R2"\nkey = "RWs"\n'
                 '[[relay]]\nname = "r3"\n')

    def run(*args, stdin=None):
        target = args[args.index("--target") + 1]
        if target.endswith("/r2"):
            return subprocess.CompletedProcess(args, 1, "", "AccessDenied")
        rows = [{"installation_id": "inst_R1", "published": 4}, {"installation_id": "inst_X", "published": 9}]
        return subprocess.CompletedProcess(args, 0, json.dumps({"data": {"rows": rows}}), "")
    mz.run = run
    assert mz.published() == {"r1": 4}
    mz.run = lambda *args, stdin=None: subprocess.CompletedProcess(args, 1, "", "no target")
    with pytest.raises(Refused, match="state ls gave no rows: no target"):
        mz.published()


def test_no_morzer_is_a_clear_error_not_a_crash(tmp_path):
    """uv run on a laptop may lack morzer: every call says so, as 503."""
    mz = Morzer(Authority(target="file:///t"), [], binary=str(tmp_path / "morzer"))
    with pytest.raises(CoreException) as e:
        mz.reach()
    assert e.value.code == "manager.morzer_missing" and "morzer isn't installed" in str(e.value)
