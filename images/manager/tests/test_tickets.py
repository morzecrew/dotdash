"""Tickets, and the first run through them: the bucket and the authority, a
server taken over by its script, a fresh one installed, a release."""

import asyncio
import json
import re
import subprocess
from datetime import UTC, datetime
from ipaddress import ip_address

import pytest
from dotdash_manager.adapters.morzer import Authority
from dotdash_manager.app.aggregate import Observed, Published
from dotdash_manager.app.apply import digest
from dotdash_manager.app.tickets import LIMIT, PATH, RUN, TTL, Tickets, ref, unready
from dotdash_manager.core.roster import loads
from dotdash_manager.core import keys
from fastapi.testclient import TestClient
from forze.base.exceptions import CoreException
from forze.base.primitives import FrozenTimeSource, bind_time_source
from test_api import PASS, signed_up, started
from test_backups import needs_age
from test_observe import Fake
from test_takeover import A1, KEYS

PHONE = "6e3c4bd2-5a4f-4b8e-9d1e-0f2a3b4c5d6e"
RECIPIENT = "age1" + "q" * 58


def code(e: pytest.ExceptionInfo) -> str:
    return e.value.code


def test_a_ticket_is_fetched_once_then_posted_once_each_in_time():
    now = [0.0]
    t = Tickets(clock=lambda: now[0])
    token, ttl = t.issue("a1", "takeover", "server", "SCRIPT", {})
    assert ttl == TTL and len(token) == 22 and PATH.fullmatch(f"/api/t/{token}") and PATH.fullmatch(f"/api/t/{token}/script")
    with pytest.raises(CoreException) as e:
        t.result(token)
    assert code(e) == "manager.ticket", "posted before its script was fetched: spent"
    with pytest.raises(CoreException):
        t.script(token)
    token, _ = t.issue("a1", "takeover", "server", "SCRIPT", {})
    now[0] += TTL + 1
    with pytest.raises(CoreException):
        t.script(token)
    token, _ = t.issue("a1", "takeover", "server", "SCRIPT", {})
    assert t.script(token) == "SCRIPT" and t.open[next(iter(t.open))].script is None, "the script is kept no longer"
    with pytest.raises(CoreException):
        t.script(token)
    now[0] += RUN + 1
    with pytest.raises(CoreException):
        t.result(token)
    token, _ = t.issue("r1", "install", "relay", "S", {"credentials": "c"})
    t.script(token)
    got = t.result(token)
    assert (got.machine, got.action, got.kind, got.fields) == ("r1", "install", "relay", {"credentials": "c"})
    with pytest.raises(CoreException):
        t.result(token)
    assert t.open == {}


def test_a_tickets_dialog_follows_it_by_its_ref_and_can_cancel_it():
    now = [0.0]
    t = Tickets(clock=lambda: now[0])
    token, _ = t.issue("a1", "install", "server", "SCRIPT", {})
    r = ref(token)
    assert len(r) == 16 and r not in token and t.status(r) == ("open", None)
    t.script(token)
    assert t.status(r) == ("running", None), "fetched: the manager hears of it at its post"
    t.end(t.result(token), False, "a1's script stopped before its last line")
    assert t.status(r) == ("failed", "a1's script stopped before its last line")
    t.cancel(r)
    assert t.status(r)[0] == "failed", "an ended ticket stays as it ended"

    token, _ = t.issue("a1", "install", "server", "SCRIPT", {})
    t.cancel(r := ref(token))
    assert t.status(r) == ("cancelled", None) and t.open == {}
    with pytest.raises(CoreException):
        t.script(token)
    token, _ = t.issue("a1", "install", "server", "SCRIPT", {})
    t.script(token)
    t.cancel(ref(token))
    with pytest.raises(CoreException):
        t.result(token)

    token, _ = t.issue("a1", "install", "server", "SCRIPT", {})
    now[0] += TTL + 1
    assert t.status(ref(token)) == ("expired", None)
    now[0] += RUN
    t.issue("a2", "install", "server", "SCRIPT", {})
    with pytest.raises(CoreException) as e:
        t.status(r)
    assert code(e) == "manager.ticket", "kept RUN seconds after it ended, then forgotten"


def test_a_canary_waits_until_its_targets_have_applied_a_document_naming_it():
    """Its targets know its id only from their own documents: one still to
    publish, then one not applied yet, keeps its install ticket back."""
    roster = loads('[[group]]\nname = "g"\n[[server]]\nname = "a"\ngroup = "g"\nid = "inst_1"\nkey = "RW1"\n'
                   '[[relay]]\nname = "r1"\nid = "inst_2"\nkey = "RW2"\n')
    docs = {"a": {"parameters": {"x": "with c1"}}, "r1": {"parameters": {"y": "with c1"}}}
    doc = {"secrets": {"targets": "canary/1 a@g site a.example 443 k s none id1\ncanary/1 r1@g site r.example 443 k s none id2\n"}}
    o = Observed()
    assert unready(o, roster, docs, doc) == "a, r1 must know it first: publish"
    for n, i in ("a", "inst_1"), ("r1", "inst_2"):
        o.published[n] = Published(id=i, serial=7, at=0, expires_at=1, digest=digest(docs[n]), document=docs[n])
        o.serials[n] = 7
    o.rows["a"] = {"sync": {"applied": {"serial": 7}}}
    o.rows["r1"] = {"sync": {"applied": {"serial": 6}}}
    assert unready(o, roster, docs, doc).startswith("r1 have not applied the document that names it yet")
    o.rows["r1"] = {"sync": {"applied": {"serial": 7}}}
    assert unready(o, roster, docs, doc) is None
    assert unready(o, roster, docs, {"parameters": {"dotdash_server": "a.example"}}) is None, "a canary from before targets"


def test_wrong_tickets_make_their_source_wait_and_no_other():
    t = Tickets()
    token, _ = t.issue("a1", "takeover", "server", "SCRIPT", {})
    a, b = ip_address("192.0.2.7"), ip_address("2001:db8::1")
    clock = FrozenTimeSource(instant=datetime(2026, 12, 5, 12, 0, 1, tzinfo=UTC))

    def script(source, token):
        # forze's limit keeps its sources in memory: no context to ask.
        with bind_time_source(clock):
            return asyncio.run(t.counted(None, source, lambda: t.script(token)))

    for _ in range(LIMIT.threshold):
        with pytest.raises(CoreException):
            script(a, "x" * 22)
    with pytest.raises(CoreException) as e:
        script(a, token)
    assert code(e) == "manager.backoff" and e.value.details["retry_at"] > clock.instant
    assert script(b, token) == "SCRIPT", "a stranger's wrong tickets hold nobody else off"
    clock.instant += LIMIT.window
    with pytest.raises(CoreException) as e:
        script(a, token)
    assert code(e) == "manager.ticket", "past the window: a again, and the ticket spent"


def ready(c: TestClient, tmp_path, credentials: str | None = None) -> None:
    """Signed up, with a bucket on a directory, an authority and a recovery recipient."""
    signed_up(c)
    authorised(c, tmp_path, credentials)


def authorised(c: TestClient, tmp_path, credentials: str | None = None) -> None:
    net = c.app.state.vault.network
    key, public = keys.signing_key()
    net.authority = Authority(target=(tmp_path / "bucket").as_uri(), credentials=credentials, key=key,
                              identity="AGE-SECRET-KEY-1X", public=public, recipient=RECIPIENT)
    net.settings = net.settings.model_copy(update={"recovery": RECIPIENT})


def curl(c: TestClient) -> TestClient:
    """curl at the same service: no cookie, no Origin."""
    return TestClient(c.app, base_url="http://localhost:8470")


def urls(ticket: dict) -> tuple[str, str]:
    script, result = re.fullmatch(r"curl -fsS http://localhost:8470(\S+) \| ssh root@\S+ sh \| "
                                  r"curl -sS --fail-with-body --data-binary @- http://localhost:8470(\S+)",
                                  ticket["command"]).groups()
    return script, result


def test_only_a_tickets_two_routes_take_curl(tmp_path):
    with started(tmp_path) as c:
        ready(c, tmp_path)
        bare, token = curl(c), "A" * 22
        for method, path in ("POST", f"/api/t/{token}"), ("GET", f"/api/t/{token}/script"):
            r = bare.request(method, path)
            assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.ticket"), "past the guard, to the ticket"
            r = c.request(method, path)
            assert (r.status_code, r.headers["x-error-code"]) == (403, "manager.origin"), "a browser's: refused"
            assert bare.request(method, path, headers={"origin": "http://evil.example"}).status_code == 403, \
                "a page's, a GET too: refused"
        assert bare.post("/api/groups", json={"name": "a"}).headers["x-error-code"] == "edge_origin_refused"
        assert bare.post("/api/devices/x@a/keep").headers["x-error-code"] == "edge_origin_refused"
        # Not a ticket's: the edge guard takes it with no Origin, and the session refuses it.
        assert bare.post("/api/t/short").headers["x-error-code"] == "auth_required"
        for path in "/api/machines", "/api/t/short/script", f"/api/t/{token}/other":
            assert bare.get(path).status_code == 401, path
        assert bare.post(f"/api/t/{token}/script").status_code == 405


def stand_in(tmp_path, params: dict) -> dict:
    """A machine for a script: a morzer that answers config get from params,
    logs the rest and says its row, and the server's rendered secrets."""
    root, bin_ = tmp_path / "a1", tmp_path / "bin"
    run = root / "run" / "dotdash" / "secrets"
    for d in root / "etc" / "dotdash", run, bin_:
        d.mkdir(parents=True)
    for k, v in {**KEYS, "vless_clients": f"{PHONE} phone\n"}.items():
        (run / k).write_text(v + "\n")
    answers = "\n".join(f" {k}) printf '%s\\n' {json.dumps(v)};;" for k, v in params.items())
    (bin_ / "morzer").write_text(
        f'#!/bin/sh\n[ "$1" != --product ] || shift 2\necho "$*" >>{tmp_path / "calls"}\n'
        f'if [ "$1 $2" = "config get" ]; then case $3 in\n{answers}\n *) exit 1;;\nesac; exit 0; fi\n'
        '[ "$1 $2" != "fleet publish" ] || [ "${3:-}" != --dry-run ] || '
        'echo \'{"data": {"row": {"installation_id": "inst_7", "signing_key": "RW7="}}}\'\n')
    (bin_ / "morzer").chmod(0o755)
    return {"root": root, "bin": bin_}


def test_a_server_taken_over_by_its_ticket_publishes_a_document_changing_nothing(tmp_path):
    params = {"name": "g", "subscription": "false", "servers": "self", "cdn_hosts": "none", "direct": "true",
              "cdn_extra": "none", "relays": "# One relay per line", "relay_flags": "# One relay per line",
              "pools": "# One pool per line", "hello_split": "false", "reality_second_key": "false"}
    machine = stand_in(tmp_path, params)
    with started(tmp_path / "data") as c:
        ready(c, tmp_path)
        r = c.post("/api/machines/a1/tickets", json={"action": "takeover"})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid") and "kind" in r.json()["detail"]
        ticket = c.post("/api/machines/a1/tickets", json={"action": "takeover", "kind": "server"}).json()
        assert ticket["warnings"] == [] and ticket["expires_at"] > 0
        script_url, result_url = urls(ticket)
        bare = curl(c)
        script = bare.get(script_url).text
        assert bare.get(script_url).status_code == 404, "fetched once"
        assert "set -eu\nexec 3>&1 >&2" in script and script.startswith("#!/bin/sh\n# dotdash-manager takeover a1")
        ran = subprocess.run(["sh"], input=script.replace("/etc/dotdash", str(machine["root"] / "etc/dotdash"))
                             .replace("/run/dotdash", str(machine["root"] / "run/dotdash")),
                             capture_output=True, text=True, check=True, env={"PATH": f"{machine['bin']}:/usr/bin:/bin"})
        # What it read went to the manager alone: the terminal saw its steps.
        assert "reading what a1 holds" in ran.stderr and ran.stdout.startswith("dotdash-read server\n")
        assert ran.stdout.endswith("dotdash-joined a1 inst_7 RW7=\n") and KEYS["vless_seed"] not in ran.stderr
        calls = (tmp_path / "calls").read_text()
        assert "config set sync.target=" in calls and "sync.authority=RW" in calls and "fleet publish\n" in calls

        c.app.state.observer.morzer = mz = Fake({"a1": A1})
        r = bare.post(result_url, content=ran.stdout)
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/plain")
        assert r.text.startswith("a1: taken over as inst_7, a server kept as it is\n")
        r = bare.post(result_url, content=ran.stdout)
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.ticket"), "spent"
        assert mz.rounds == 1, "its facts were read once it was in"
        p = c.get("/api/apply").json()
        assert [(m["name"], m["state"], m["against"], m["changes"]) for m in p["machines"]] == [
            ("a1", "first", "reported", [])] and p["blocked"] == []
        assert c.get("/api/devices").json()[0]["name"] == "phone"
        sent = c.post("/api/apply", json={"revision": p["revision"], "digest": p["digest"]}).json()["sent"]
        assert [s["name"] for s in sent] == ["a1"] and mz.sent[0][1]["secrets"]["vless_clients"] == f"{PHONE} phone"
        p = c.get("/api/apply").json()
        assert [(m["state"], m["against"]) for m in p["machines"]] == [("unchanged", "last")]
        assert c.app.state.vault.network.observed.reported == {}, "its first document went out"

        # Restored on another laptop, the network follows the same authority.
        c.post("/api/backups")
        snap = json.loads(next((tmp_path / "data/backups").iterdir()).read_text())
        authority = c.get("/api/network/authority").json()
    with started(tmp_path / "other") as c:
        assert c.post("/api/restore", json={"code": c.app.state.vault.code, "passphrase": PASS,
                                            "snapshot": snap}).status_code == 200
        assert c.get("/api/network/authority").json() == authority
        assert [(m["name"], m["joined"]) for m in c.get("/api/machines").json()] == [("a1", True)]


def test_a_fresh_server_is_added_installed_edited_and_released(tmp_path):
    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        c.post("/api/groups", json={"name": "g"})
        r = c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"},
                                          "credentials": "kind: s3\nsecret: own-a1\n"})
        assert r.status_code == 201 and "own-a1" not in r.text
        m = r.json()
        assert (m["settings"], m["own_credentials"], m["joined"], m["live"]) == (
            {"kind": "server", "provider": None, "address_since": None, "release": None, "group": "g"}, True, False, False)
        assert c.post("/api/machines", json={"name": "a1", "settings": {"kind": "relay"}}).headers["x-error-code"] == \
            "manager.taken"
        r = c.post("/api/machines/a1/tickets", json={"action": "release"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.not_joined")
        r = c.post("/api/machines/a1/tickets", json={"action": "update", "version": "0.25.0"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.not_joined")

        ticket = c.post("/api/machines/a1/tickets", json={"action": "install", "domain": "a1.example.net",
                                                          "upstreams": "socks5://u:p@h:1080"}).json()
        assert ticket["warnings"] == [], "its own credential goes in its script"
        script_url, result_url = urls(ticket)
        script = bare.get(script_url).text
        assert "--domain a1.example.net" in script and "secret set upstreams <<'DOTDASH_END'\nsocks5://u:p@h:1080" in script
        assert "secret: own-a1" in script and "secret: manager" not in script
        r = bare.post(result_url, content="Applying…\ndotdash-joined a1 inst_9 RW9=\n")
        assert r.text == "a1: joined as inst_9. Apply shows its first document once its facts are in\n"
        assert c.get(f"/api/tickets/{ticket['ref']}").json() == {
            "state": "done", "said": "a1: joined as inst_9. Apply shows its first document once its facts are in"}
        assert c.get("/api/machines/a1").json()["joined"]

        # The script run on another machine: refused, and the ticket spent.
        ticket = c.post("/api/machines/a1/tickets", json={"action": "install"}).json()
        script_url, result_url = urls(ticket)
        bare.get(script_url)
        r = bare.post(result_url, content="dotdash-joined b1 inst_8 RW8=\n")
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.ticket_result")
        assert "another machine" in r.json()["detail"] and bare.post(result_url, content="").status_code == 404
        state = c.get(f"/api/tickets/{ticket['ref']}").json()
        assert state["state"] == "failed" and "another machine" in state["said"]
        assert bare.get(f"/api/tickets/{ticket['ref']}").status_code == 401, "a session's, not curl's"
        assert ticket["url"] == "http://localhost:8470" + result_url

        ticket = c.post("/api/machines/a1/tickets", json={"action": "install"}).json()
        assert c.get(f"/api/tickets/{ticket['ref']}").json() == {"state": "open", "said": None}
        assert c.delete(f"/api/tickets/{ticket['ref']}").status_code == 204
        assert c.get(f"/api/tickets/{ticket['ref']}").json()["state"] == "cancelled"
        assert bare.get(urls(ticket)[0]).status_code == 404, "a cancelled ticket's script is gone"

        r = c.patch("/api/machines/a1", json={"settings": {"kind": "server", "group": "g", "provider": "p1"},
                                              "credentials": ""})
        assert r.json()["settings"]["provider"] == "p1" and not r.json()["own_credentials"] and r.json()["joined"]
        r = c.patch("/api/machines/a1", json={"settings": {"kind": "relay"}})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid")
        ticket = c.post("/api/machines/a1/tickets", json={"action": "install"}).json()
        assert ticket["warnings"][0].startswith("a1 has no credential of its own: the manager's goes into its script")
        script = bare.get(urls(ticket)[0]).text
        assert "secret: manager" in script and "--credentials sync_target" in script, "the manager's, as it warns"

        assert c.post("/api/machines/a1/tickets", json={"action": "update"}).headers["x-error-code"] == "manager.invalid"
        assert c.post("/api/machines/a1/tickets", json={"action": "update", "version": "0.25"}).status_code == 422
        ticket = c.post("/api/machines/a1/tickets", json={"action": "update", "version": "0.25.0"}).json()
        script_url, result_url = urls(ticket)
        assert "--product dotdash update --to 0.25.0" in bare.get(script_url).text and ticket["warnings"] == []
        r = bare.post(result_url, content="dotdash-updated a1 0.24.0\n")
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.ticket_result")
        ticket = c.post("/api/machines/a1/tickets", json={"action": "update", "version": "0.25.0"}).json()
        script_url, result_url = urls(ticket)
        bare.get(script_url)
        assert bare.post(result_url, content="dotdash-updated a1 0.25.0\n").text.startswith("a1: updated to 0.25.0.")

        ticket = c.post("/api/machines/a1/tickets", json={"action": "release"}).json()
        script_url, result_url = urls(ticket)
        assert "config set sync.enabled=false" in bare.get(script_url).text
        r = bare.post(result_url, content="dotdash-released a1\n")
        assert r.text.startswith("a1: released.") and not c.get("/api/machines/a1").json()["joined"]
        assert c.delete("/api/machines/a1").status_code == 204 and c.get("/api/machines").json() == []
        assert c.delete("/api/machines/a1").headers["x-error-code"] == "manager.no_machine"


def test_a_ticket_says_what_stops_its_machine_coming_up(tmp_path):
    with started(tmp_path) as c:
        signed_up(c)
        r = c.post("/api/machines/a1/tickets", json={"action": "takeover", "kind": "server"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.no_authority")
        authorised(c, tmp_path)
        assert c.post("/api/machines/A1/tickets", json={"action": "takeover", "kind": "server"}).status_code == 422
        r = c.post("/api/machines/a1/tickets", json={"action": "install"})
        assert (r.status_code, r.headers["x-error-code"]) == (404, "manager.no_machine")
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "r1", "settings": {"kind": "relay"}})
        c.post("/api/machines", json={"name": "c1", "settings": {"kind": "canary", "watches": "r1"}})
        r = c.post("/api/machines/c1/tickets", json={"action": "install"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.cannot_join")
        assert r.json()["detail"] == "c1 can't come up yet: c1: watches nothing in a group with a server yet"
        r = c.post("/api/machines/r1/tickets", json={"action": "install", "domain": "r1.s.example.net",
                                                     "cert_issuer": "acme-dns"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.cannot_join")
        assert r.json()["detail"].startswith("The manager follows no acme-dns")
        assert c.post("/api/machines/r1/tickets", json={"action": "install", "cert_issuer": "internal"}).status_code == 422
        r = c.post("/api/machines/r1/tickets", json={"action": "takeover", "kind": "server"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.taken")


@needs_age
def test_the_bucket_and_the_authority_at_first_run(tmp_path):
    with started(tmp_path / "data") as c:
        signed_up(c)
        assert c.get("/api/network/authority").json() == {"target": None, "credentials": False, "public_key": None,
                                                          "recipient": None}
        assert c.post("/api/network/bucket/test").headers["x-error-code"] == "manager.no_authority"
        target = (tmp_path / "bucket").as_uri()
        r = c.put("/api/network/bucket", json={"target": target, "credentials": "kind: s3\nsecret: manager-cred\n"})
        assert r.json() == {"target": target, "credentials": True, "public_key": None, "recipient": None}
        assert c.put("/api/network/bucket", json={"target": "nowhere"}).status_code == 422
        assert c.post("/api/network/bucket/test").json()["ok"]
        made = c.post("/api/network/authority", json={}).json()
        assert made["public_key"].startswith("RW") and made["recipient"].startswith("age1") and made["target"] == target
        net = c.app.state.vault.network
        assert keys.signing_public(net.authority.key) == made["public_key"] and net.authority.identity.startswith("AGE-")
        assert net.signer is not None and c.get("/api/network").json()["target"] == target
        out = c.get("/api/network/authority").text + c.get("/api/network").text
        assert not [s for s in ("manager-cred", net.authority.key.split()[-1], net.authority.identity) if s in out]

        key, public = keys.signing_key()
        identity = net.authority.identity
        assert c.post("/api/network/authority", json={"key": key}).status_code == 422, "both, or neither"
        r = c.post("/api/network/authority", json={"key": "nope", "identity": identity})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.authority")
        r = c.post("/api/network/authority", json={"key": key, "identity": identity})
        assert r.json()["public_key"] == public and r.json()["recipient"] == made["recipient"]

        # Once a machine follows them, the target and the authority stay; the credential may change.
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server"}})
        from dotdash_manager.app import draft
        draft.join(net, "a1", "server", ("inst_1", "RW1="), None)
        r = c.put("/api/network/bucket", json={"target": target + "/other"})
        assert (r.status_code, r.headers["x-error-code"]) == (409, "manager.joined")
        assert c.post("/api/network/authority", json={}).headers["x-error-code"] == "manager.joined"
        assert c.put("/api/network/bucket", json={"target": target, "credentials": ""}).json()["credentials"] is False


def test_the_mirror_reaches_every_script_and_snapshot_and_says_how_to_take_it_off(tmp_path):
    from dotdash_manager.app import draft

    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        assert c.post("/api/network/mirror/test").headers["x-error-code"] == "manager.no_mirror"
        r = c.put("/api/network/mirror", json={"target": (tmp_path / "bucket").as_uri()})
        assert (r.status_code, r.headers["x-error-code"]) == (422, "manager.invalid"), "not the bucket itself"
        mirror = (tmp_path / "mirror").as_uri()
        r = c.put("/api/network/mirror", json={"target": mirror, "credentials": "secret: mirror-cred\n"}).json()
        assert (r["mirror"], r["mirror_credentials"], r["remove"]) == (mirror, True, {})
        assert c.post("/api/network/mirror/test").json()["ok"] and "mirror-cred" not in c.get("/api/backups").text

        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"}})
        script = bare.get(urls(c.post("/api/machines/a1/tickets", json={"action": "takeover"}).json())[0]).text
        assert "secret set backup_mirror <<'DOTDASH_END'\nsecret: mirror-cred\n" in script
        assert f"backup target add {mirror}/backups/a1 --credentials backup_mirror" in script
        assert c.post("/api/backups").json()["last_mirror"]["ok"] and (tmp_path / "mirror/backups/manager").is_dir()

        # Cleared once a1 took it: the command that takes it off a1, as scripts never do.
        draft.join(c.app.state.vault.network, "a1", "server", ("inst_1", "RW1="), None)
        r = c.put("/api/network/mirror", json={"target": None}).json()
        assert (r["mirror"], r["mirror_credentials"]) == (None, False)
        assert r["remove"] == {"a1": f"sudo morzer --product dotdash backup target remove {mirror}/backups/a1"}
        assert c.post("/api/backups").json()["last_mirror"] is None


def test_a_route_that_runs_morzer_says_when_it_is_missing(tmp_path):
    from dotdash_manager.adapters.morzer import Morzer

    from dotdash_manager.app import draft

    with started(tmp_path) as c:
        ready(c, tmp_path)
        c.app.state.observer.morzer = lambda authority, machines: Morzer(authority, machines, str(tmp_path / "none"))
        # A joined machine, whose facts a round reads.
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server"}})
        draft.join(c.app.state.vault.network, "a1", "server", ("inst_1", "RW1="), None)
        for method, path in ("POST", "/api/network/bucket/test"), ("POST", "/api/observe"):
            r = c.request(method, path)
            assert (r.status_code, r.headers["x-error-code"]) == (503, "manager.morzer_missing"), path
            assert "morzer isn't installed" in r.json()["detail"]


def test_a_relay_syncs_through_its_tunnel_only_while_a_group_carries_it():
    from types import SimpleNamespace

    from dotdash_manager.app.aggregate import Kept
    from dotdash_manager.app.tickets import tunnel_state

    roster = loads('[[group]]\nname = "g"\n[[relay]]\nname = "r1"\nsync_tunnel = true\n[[relay]]\nname = "r2"\n')
    net = SimpleNamespace(draft=SimpleNamespace(roster=roster), observed=Observed())
    assert (tunnel_state(net, "r1"), tunnel_state(net, "r2")) == ("waits", "off"), "no facts: nothing carries it"
    net.observed.facts["r1"] = Kept(id="inst_1", at=0, facts={"groups": {"g": {"state": "down"}}})
    assert tunnel_state(net, "r1") == "waits"
    net.observed.facts["r1"] = Kept(id="inst_1", at=0, facts={"groups": {"g": {"state": "live"}}})
    assert tunnel_state(net, "r1") == "on"


def test_each_machines_update_ticket_shows_on_it_until_the_manager_forgets_it():
    from dotdash_manager.app import views
    from test_views import network

    now = [0.0]
    t = Tickets(clock=lambda: now[0])
    v = {"version": "0.26.0"}
    t.issue("a", "install", "server", "SCRIPT", {})
    token, _ = t.issue("a", "update", "server", "SCRIPT", v)
    assert t.updates() == {"a": ("pending", "0.26.0", ref(token))}, "an install is no update"
    t.script(token)
    assert t.updates()["a"][0] == "running"
    by = {m.name: m for m in views.machines(network(), updates=t.updates())}
    assert by["a"].update == views.UpdateTicket(state="running", version="0.26.0", ref=ref(token))
    assert by["r1"].update is None
    t.end(t.result(token), True, "a: updated to 0.26.0")
    now[0] += 1
    other, _ = t.issue("r1", "update", "relay", "SCRIPT", {"version": "0.26.1"})
    assert t.updates() == {"a": ("done", "0.26.0", ref(token)), "r1": ("pending", "0.26.1", ref(other))}
    now[0] += 1
    t.cancel(ref(t.issue("a", "update", "server", "SCRIPT", v)[0]))
    assert "a" not in t.updates(), "the newest cancelled: nothing under way"
    now[0] += TTL + 1
    assert t.updates()["r1"][0] == "expired"
    now[0] += RUN
    assert t.updates() == {}
