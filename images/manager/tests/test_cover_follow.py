"""A dotdash-utils cover app the manager follows (roster.App): taken over on
its host by a ticket, under its host's folder and credential, its document
its release alone, released and removed with its host, and alerting by its
host's site."""

import re

import pytest
from test_api import started
from test_rollout import row
from test_through import channel
from test_tickets import curl, ready, urls

from dotdash_manager import Refused
from dotdash_manager.app import apply, checks, draft, through
from dotdash_manager.app.aggregate import Aggregate, Copy, Kept, Observed, Published
from dotdash_manager.core import alerts, cover, join, takeover
from dotdash_manager.core.render import render
from dotdash_manager.core.roster import app_name, loads

ROSTER = """
[[group]]
name = "a"

[[server]]
name = "a1"

[[relay]]
name = "r1"
folder = "r0"

[[app]]
name = "r1-vaultwarden"
product = "vaultwarden"
host = "r1"
folder = "r0"
id = "inst_V"
key = "RWv"
"""


def test_a_cover_app_is_its_hosts_in_its_folder_and_two_at_most():
    net = loads(ROSTER)
    assert net.find("r1-vaultwarden").host == "r1"
    with pytest.raises(Refused, match="no server or relay here"):
        loads(ROSTER.replace('host = "r1"', 'host = "r9"'))
    with pytest.raises(Refused, match="not in r1's folder"):
        loads(ROSTER.replace('folder = "r0"\nid', 'folder = "r1"\nid'))
    more = '\n[[app]]\nname = "r1-{p}"\nproduct = "{p}"\nhost = "r1"\nfolder = "r0"\n'
    loads(ROSTER + more.format(p="beszel"))
    with pytest.raises(Refused, match="three cover apps"):
        loads(ROSTER + more.format(p="beszel") + more.format(p="gotify"))
    with pytest.raises(Refused, match="vaultwarden twice"):
        loads(ROSTER + more.format(p="vaultwarden").replace("r1-vaultwarden", "r1-vw"))
    assert app_name("r1", "uptime-kuma") == "r1-uptime-kuma" and len(app_name("h" * 32, "uptime-kuma")) == 32


def test_its_document_names_its_release_alone_by_the_cover_apps_line():
    c = Copy(roster=loads('app_release = "0.5.0"\n' + ROSTER))
    assert render(c.roster, c.state(), {})[0]["r1-vaultwarden"] == {}
    o = Observed(rows={"r1-vaultwarden": {"morzer": "0.21.0"}})
    assert apply.documents(c, {}, o)[0]["r1-vaultwarden"] == {"release": {"version": "0.5.0"}}


def test_with_no_release_on_its_line_apply_shows_its_empty_document_and_the_release_it_drops():
    c = Copy(roster=loads(ROSTER))
    net = Aggregate(live=c, draft=c)
    got = next(m for m in apply.preview(net)[0].machines if m.name == "r1-vaultwarden")
    assert (got.state, got.digest, got.changes) == ("first", apply.digest({}), [])
    net.observed.published["r1-vaultwarden"] = Published(id="inst_V", serial=1, at=0, expires_at=1, digest="0" * 64,
                                                         document={"release": {"version": "0.5.0"}})
    got = next(m for m in apply.preview(net)[0].machines if m.name == "r1-vaultwarden")
    assert got.state == "changed" and [x.summary for x in got.changes] == ["its update timer decides again"]


def test_removed_renamed_or_released_its_host_takes_it_along():
    net = Aggregate()
    net.live = net.draft = Copy(roster=loads(ROSTER))
    draft.rename(net, "r1", "r2")
    assert net.draft.roster.find("r1-vaultwarden").host == "r2", "its host's new name; the folder stays"
    draft.remove_machine(net, "r2")
    assert net.draft.roster.app == []

    script = join.release("r1", "relay", [("r1-vaultwarden", "vaultwarden")])
    assert "morzer --product dotdash-relay config set sync.enabled=false" in script
    assert "morzer --product vaultwarden config set sync.enabled=false" in script
    assert script.count("dotdash-released") == 2


def test_down_it_alerts_as_its_hosts_site_answering_502():
    net = loads(ROSTER)
    assert alerts.lines(net, [("r1-vaultwarden row", None, "down"), ("r1-vaultwarden row", "down", None)]) == [
        "cover app vaultwarden on r1: services down: its site answers visitors with 502",
        "cover app vaultwarden on r1: up again"]


def test_taken_over_on_its_host_it_joins_with_the_hosts_folder_and_credential(tmp_path):
    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"},
                                      "credentials": "kind: s3\nsecret: own-a1\n"})
        r = c.post("/api/machines", json={"name": "x", "settings": {"kind": "app", "product": "gotify", "host": "a1"}})
        assert r.headers["x-error-code"] == "manager.invalid", "an app comes in by Take over alone"
        r = c.post("/api/machines/a1/tickets", json={"action": "update", "product": "gotify"})
        assert r.headers["x-error-code"] == "manager.invalid"

        ticket = c.post("/api/machines/a1/tickets", json={"action": "takeover", "product": "vaultwarden"}).json()
        assert "| ssh root@a1 sh |" in ticket["command"] and ticket["warnings"] == []
        script_url, result_url = urls(ticket)
        script = bare.get(script_url).text
        assert script.startswith("#!/bin/sh\n# dotdash-manager takeover a1-vaultwarden")
        assert "morzer --product vaultwarden" in script and "secret: own-a1" in script
        assert "/backups/a1 sync.recipient=" in script and "sync.authority=RW" in script and "dotdash-utils/vaultwarden:stable" in script and "06:30:00 UTC" in script
        assert takeover.command("vaultwarden") in script
        out = "dotdash-read vaultwarden\ndotdash-read-end\ndotdash-joined a1-vaultwarden inst_7 RW7=\n"
        r = bare.post(result_url, content=out)
        assert r.text.startswith("vaultwarden on a1: taken over as inst_7, kept as it is\n")
        m = c.get("/api/machines/a1-vaultwarden").json()
        assert (m["kind"], m["host"], m["product"], m["joined"], m["own_credentials"]) == (
            "app", "a1", "vaultwarden", True, True), "its host's credential"
        assert c.app.state.vault.network.draft.roster.find("a1-vaultwarden").folder == "a1"

        ticket = c.post("/api/machines/a1-vaultwarden/tickets", json={"action": "update", "version": "0.5.0"}).json()
        assert "| ssh root@a1 sh |" in ticket["command"]
        assert "morzer --product vaultwarden update --to 0.5.0" in bare.get(urls(ticket)[0]).text

        draft.join(c.app.state.vault.network, "a1", "server", ("inst_A", "RWa"), None)
        ticket = c.post("/api/machines/a1/tickets", json={"action": "release"}).json()
        script_url, result_url = urls(ticket)
        assert "morzer --product vaultwarden config set sync.enabled=false" in bare.get(script_url).text
        r = bare.post(result_url, content="dotdash-released a1\ndotdash-released a1-vaultwarden\n")
        assert r.text.startswith("a1: released.") and "- vaultwarden on it too" in r.text
        assert not c.get("/api/machines/a1-vaultwarden").json()["joined"]


def test_installed_on_its_host_it_comes_up_with_its_own_values_and_its_host_serves_it(tmp_path):
    assert cover.install("vaultwarden", "relay", "r1.example.net") == {
        "parameters": {"network": "dotdash-relay_edge", "domain": "r1.example.net"}}
    kuma, kuma2 = (cover.install("uptime-kuma", "server", "a1.example.net") for _ in range(2))
    assert kuma["parameters"]["network"] == "dotdash_edge" and kuma["parameters"]["name"].endswith(" Status")
    assert kuma["secrets"]["admin_password"] != kuma2["secrets"]["admin_password"], "made afresh for each install"
    assert cover.install("beszel", "relay", "r1.example.net")["parameters"]["email"].endswith("@r1.example.net")
    assert cover.install("beszel", "relay", "r1.example.net")["secrets"]["password_env"].startswith("USER_PASSWORD=")
    reg = cover.install("registry", "relay", None)
    user, hashed = reg["secrets"]["htpasswd"].split(":", 1)
    assert "domain" not in reg["parameters"] and re.fullmatch(r"[a-z]+/[a-z]+:\d+\.\d+\.\d+", reg["parameters"]["image"])
    assert hashed.startswith("$2b$") and user
    # dufs' whole configuration, one read-only login dufs can split: a name
    # with no ":", a password with no "@/".
    memos = cover.install("memos", "relay", None)
    assert memos["parameters"] == {"network": "dotdash-relay_edge"} and len(memos["secrets"]["admin_password"]) == 24
    assert re.fullmatch(r'auth:\n  - "[a-z]+-[a-z]+:[A-Za-z0-9_-]{24}@/:ro"\n',
                        cover.install("dufs", "relay", None)["secrets"]["config"])

    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"}})
        r = c.post("/api/machines/a1/tickets", json={"action": "install", "product": "vaultwarden"})
        assert r.status_code == 409 and "not joined yet" in r.json()["detail"]
        net = c.app.state.vault.network
        draft.join(net, "a1", "server", ("inst_A", "RWa"), None)
        r = c.post("/api/machines/a1/tickets", json={"action": "install", "product": "vaultwarden"})
        assert r.status_code == 409 and "facts don't say yet" in r.json()["detail"]

        net.observed.facts["a1"] = Kept(id="inst_A", at=1, facts={"domain": "a1.example.net"})
        ticket = c.post("/api/machines/a1/tickets", json={"action": "install", "product": "vaultwarden"}).json()
        assert "| ssh root@a1 sh |" in ticket["command"]
        script_url, result_url = urls(ticket)
        script = bare.get(script_url).text
        assert "--release oci://ghcr.io/morzecrew/dotdash-utils/vaultwarden:stable" in script
        assert "--set network=dotdash_edge" in script and "--set domain=a1.example.net" in script
        assert "/backups/a1 sync.recipient=" in script and "sync.authority=RW" in script
        assert script.index("dotdash-joined") < script.index(
            "morzer --product dotdash config set cover=http://vaultwarden:8080"), "its host serves it once it runs"
        out = "dotdash-joined a1-vaultwarden inst_9 RW9=\ndotdash-serves a1-vaultwarden\n"
        r = bare.post(result_url, content=out)
        assert r.text.startswith("vaultwarden on a1: installed as inst_9\na1's site serves it\n")
        assert (m := net.draft.roster.find("a1-vaultwarden")).joined and m.folder == "a1"
        r = c.post("/api/machines/a1/tickets", json={"action": "install", "product": "vaultwarden"})
        assert r.status_code == 409 and "runs vaultwarden already" in r.json()["detail"]


# The apps dotdash-utils added after the first five: each installs, swaps in
# and uninstalls as they do.
LATER = ("cyberchef", "memos", "dufs")


@pytest.mark.parametrize("app", LATER)
def test_a_later_app_swaps_in_beside_the_one_a_site_serves_and_uninstalls_as_the_first_five(tmp_path, app):
    url = cover.URLS[app]
    assert url.startswith(f"http://{app}:")
    assert cover.install(app, "relay", "r1.example.net")["parameters"]["network"] == "dotdash-relay_edge"
    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"}})
        net = c.app.state.vault.network
        draft.join(net, "a1", "server", ("inst_A", "RWa"), None)
        net.observed.facts["a1"] = Kept(id="inst_A", at=1, facts={"domain": "a1.example.net",
                                                                  "cover": "http://vaultwarden:8080"})
        draft.take_over(net, "a1-vaultwarden", "app", {}, ("inst_V", "RWv"), None, None, None, ("a1", "vaultwarden"))

        ticket = c.post("/api/machines/a1/tickets", json={"action": "install", "product": app}).json()
        script_url, result_url = urls(ticket)
        script = bare.get(script_url).text
        assert f"--release oci://ghcr.io/morzecrew/dotdash-utils/{app}:stable" in script
        assert "--set network=dotdash_edge" in script
        assert script.index("dotdash-joined") < script.index(f"morzer --product dotdash config set cover={url}")
        r = bare.post(result_url, content=f"dotdash-joined a1-{app} inst_9 RW9=\ndotdash-serves a1-{app}\n")
        assert r.text.startswith(f"{app} on a1: installed as inst_9\na1's site serves it\n")

        ticket = c.post(f"/api/machines/a1-{app}/tickets", json={"action": "uninstall"}).json()
        script = bare.get(urls(ticket)[0]).text
        assert f'config get cover 2>/dev/null || true)" = {url} ]; then\n' in script
        assert f"morzer --product {app} installation remove --force --confirm inst_9 --purge" in script


def test_uninstalled_it_leaves_its_host_and_the_draft_its_site_back_on_the_bundled_page(tmp_path):
    script = join.uninstall("a1-gotify", "gotify", "dotdash", "http://gotify:8080", "inst_G")
    assert ('if [ "$(morzer --product dotdash config get cover 2>/dev/null || true)" = http://gotify:8080 ]; then\n'
            "  morzer --product dotdash config set cover=pages\nfi\n") in script, "the bundled page first, if it served it"
    with started(tmp_path / "data") as c:
        ready(c, tmp_path, credentials="kind: s3\nsecret: manager\n")
        bare = curl(c)
        c.post("/api/groups", json={"name": "g"})
        c.post("/api/machines", json={"name": "a1", "settings": {"kind": "server", "group": "g"}})
        net = c.app.state.vault.network
        draft.join(net, "a1", "server", ("inst_A", "RWa"), None)
        draft.take_over(net, "a1-gotify", "app", {}, ("inst_G", "RWg"), None, None, None, ("a1", "gotify"))
        r = c.post("/api/machines/a1/tickets", json={"action": "uninstall"})
        assert r.headers["x-error-code"] == "manager.invalid", "only a cover app is uninstalled from here"
        ticket = c.post("/api/machines/a1-gotify/tickets", json={"action": "uninstall"}).json()
        assert "| ssh root@a1 sh |" in ticket["command"]
        assert ticket["warnings"] == ["It takes gotify off a1 with its data there: its backups on the bucket stay"]
        script_url, result_url = urls(ticket)
        assert "morzer --product gotify installation remove --force --confirm inst_G --purge" in bare.get(script_url).text
        assert bare.post(result_url, content="").status_code >= 400, "stopped before its last line"
        ticket = c.post("/api/machines/a1-gotify/tickets", json={"action": "uninstall"}).json()
        bare.get(urls(ticket)[0])
        r = bare.post(urls(ticket)[1], content="dotdash-uninstalled a1-gotify\n")
        assert r.text.startswith("gotify on a1: uninstalled.")
        assert net.draft.roster.find("a1-gotify") is None


def test_checks_say_a_site_on_the_bundled_page_and_one_app_on_most_sites():
    net = Aggregate()
    net.live = Copy(roster=loads('[[group]]\nname = "a"\n\n[[server]]\nname = "a1"\nid = "inst_A"\nkey = "RWa"\n' + "".join(
        f'\n[[relay]]\nname = "{r}"\nid = "inst_{r}"\nkey = "RW{r}"\n' for r in ("r1", "r2"))))
    cover_of = {"a1": "pages", "r1": "http://vaultwarden:8080", "r2": "http://vaultwarden:8080"}
    net.observed = Observed(facts={n: Kept(id=f"inst_{n}", at=1, facts={"cover": v}) for n, v in cover_of.items()})
    apps, variety = checks.covers(net)
    assert (apps.state, apps.machines) == ("warning", ["a1"])
    assert (variety.state, variety.said, variety.machines) == ("warning", "vaultwarden serves 2 of 3 sites", ["r1", "r2"])
    net.observed.facts["r2"].facts["cover"] = "http://beszel:8090"
    assert [c.state for c in checks.covers(net)] == ["warning", "pass"]
    net.observed.facts = {}
    assert checks.covers(net) == [], "no site says what it serves: before 0.31"


def test_its_release_goes_by_its_own_row_and_the_line_moves_every_app_in_the_last_wave():
    """An app publishes a fleet row of its own, beside its host's under the
    host's folder: its morzer there decides whether its document names a
    release, and the verdict says so by the app's name. Update now on the
    cover apps' line moves every app, in one wave after the rest; through the
    manager, one product that needs you holds the line's release for all."""
    two = ROSTER + '\n[[app]]\nname = "a1-registry"\nproduct = "registry"\nhost = "a1"\nfolder = "a1"\nid = "inst_R"\n' \
        'key = "RWr"\n'
    named = lambda: Copy(roster=loads('app_release = "0.5.0"\n' + two))
    docs, _, said = apply.documents(named(), {}, Observed())
    assert "release" not in docs["r1-vaultwarden"]
    assert any(s.startswith("vaultwarden on r1: no fleet row of it read yet") for s in said)
    said = apply.documents(named(), {}, Observed(rows={"r1-vaultwarden": row("0.4.0", morzer="0.20.0")}))[2]
    assert any(s.startswith("vaultwarden on r1: its morzer takes no release") for s in said)

    net = Aggregate(live=Copy(roster=loads(two)), draft=named())
    for n, i in (("r1-vaultwarden", "inst_V"), ("a1-registry", "inst_R")):
        net.observed.rows[n] = row("0.4.0", morzer="0.23.0")
        net.observed.published[n] = Published(id=i, serial=1, at=0, expires_at=1, digest="d", document={})
    p, send = apply.preview(net)
    assert p.waves == [["r1-vaultwarden", "a1-registry"]]
    assert send["a1-registry"] == {"release": {"version": "0.5.0"}}, "the first wave's"

    kuma = {"vaultwarden": channel("0.5.0"), "uptime-kuma": channel("0.5.0", unattended=False)}
    assert through.newest("app", kuma, ["vaultwarden"]).unattended
    assert not through.newest("app", kuma, ["vaultwarden", "uptime-kuma"]).unattended
