"""A kind's line through the manager (app.through): each new release named
as the kind's, in the draft for Publish, or with auto-apply sent at the
kind's hour in waves."""

import asyncio

from test_apply import network
from test_observe import NOW, Fake, facts, unlocked
from test_rollout import row

from dotdash_manager.app import apply, draft, through
from dotdash_manager.app.aggregate import Published
from dotdash_manager.app.observe import Observer
from dotdash_manager.app.releases import Channel, ReleaseInfo, Releases

DAY = 86400


def channel(version: str, at: int = 0, unattended: bool = True, generation: int = 0) -> Channel:
    return Channel(channel="c", state="ok", newest=ReleaseInfo(
        version=version, released_at=at, rollback_safe=unattended, unattended=unattended,
        database_schema_produces=generation, database_schema_max=generation))


def fleet(kinds: list[str], auto: bool):
    """The test network on 0.30.0, live, its kinds through the manager."""
    net = network()
    for n in ("a1", "r1", "r2", "c1"):
        net.observed.rows[n] = row("0.30.0", morzer="0.23.0")
        net.observed.published[n] = Published(id=net.live.roster.find(n).id, serial=1, at=NOW, expires_at=NOW + 1,
                                              digest="d", document={})
    draft.set_shared(net, {"through": kinds})
    net.live = net.draft.model_copy(deep=True)
    net.settings = net.settings.model_copy(update={"auto_apply": auto})
    return net


def test_without_auto_apply_each_new_release_waits_in_the_draft_and_a_newer_one_replaces_it():
    net = fleet(["relay"], auto=False)
    [line] = through.step(net, net.observed, {"relay": channel("0.31.0"), "server": channel("0.31.0")}, NOW)
    assert (net.draft.roster.relay_release, net.live.roster.relay_release) == ("0.31.0", None)
    assert net.draft.roster.server_release is None, "servers' line is Nightly"
    assert line.said == "Release 0.31.0 for relays: drafted by the manager, for Publish"
    assert through.step(net, net.observed, {"relay": channel("0.31.0")}, NOW) == []
    through.step(net, net.observed, {"relay": channel("0.31.1")}, NOW)
    assert net.draft.roster.relay_release == "0.31.1"
    [line] = through.step(net, net.observed, {"relay": channel("0.32.0", unattended=False)}, NOW)
    assert line.outcome == "warning" and line.said.endswith("it needs you: then each machine's Update to on its page")
    assert through.step(net, net.observed, {"relay": channel("0.31.5")}, NOW) == [], "only forward"


def test_with_auto_apply_it_goes_out_at_the_kinds_hour_in_waves():
    net = fleet(["relay"], auto=True)
    pushed = through.hour("relay", NOW) + 60
    assert through.step(net, net.observed, {"relay": channel("0.31.0", pushed)}, NOW) == [], "before 04:00 UTC"
    [line] = through.step(net, net.observed, {"relay": channel("0.31.0", pushed)}, NOW + DAY)
    assert (net.live.roster.relay_release, net.draft.roster.relay_release) == ("0.31.0", "0.31.0")
    assert net.observed.rollout.waves == [["r1"], ["r2"]] and line.said.startswith(
        "Rollout of 0.31.0: by the manager at the relays' hour, in 2 waves")
    assert through.step(net, net.observed, {"relay": channel("0.31.1")}, NOW + DAY) == [], "a rollout runs"

    net.observed.rollout = None
    [line] = through.step(net, net.observed, {"relay": channel("0.32.0", unattended=False)}, NOW + DAY)
    assert (net.live.roster.relay_release, net.draft.roster.relay_release) == ("0.31.0", "0.32.0"), \
        "one that needs you waits in the draft"
    through.step(net, net.observed, {"relay": channel("0.32.1")}, NOW + DAY)
    assert (net.live.roster.relay_release, net.draft.roster.relay_release) == ("0.32.1", "0.32.1")


def test_one_machine_goes_at_once_a_hold_holds_it_and_cover_apps_take_their_newest_product():
    net = fleet(["server", "app", "utility"], auto=True)
    [line] = through.step(net, net.observed, {"server": channel("0.31.0")}, NOW)
    assert net.live.roster.server_release == "0.31.0" and net.observed.rollout is None
    assert line.said == "Release 0.31.0 for servers: sent by the manager at their hour"
    assert through.newest("app", {"vaultwarden": channel("0.5.0"), "beszel": channel("0.5.1")}).version == "0.5.1"
    assert through.step(net, net.observed, {"utility": channel("0.5.0")}, NOW) == [], "no acme-dns here"
    net.live = net.live.model_copy(update={"roster": net.live.roster.model_copy(update={"hold_updates": True})})
    assert through.step(net, net.observed, {"server": channel("0.31.1")}, NOW) == []


def test_a_release_leaving_a_later_data_generation_than_a_cover_app_reads_is_drafted_for_you_not_sent():
    """morzer's gate refuses it on that machine, so auto-apply leaves it in
    the draft at the cover apps' hour; one at the generation it reads, or one
    that declares none, goes out."""
    def kuma():
        net = fleet(["app"], auto=True)
        draft.change(net, lambda r: r["app"].append({"name": "a1-kuma", "product": "uptime-kuma", "host": "a1",
                                                     "folder": "a1"}))
        net.live = net.draft.model_copy(deep=True)
        net.observed.rows["a1-kuma"] = row("0.5.0", morzer="0.23.0")
        return net

    known = {("uptime-kuma", "0.5.0"): channel("0.5.0", generation=1).newest}
    net = kuma()
    [line] = through.step(net, net.observed, {"uptime-kuma": channel("0.6.0", generation=2)}, NOW, known)
    assert (net.live.roster.app_release, net.draft.roster.app_release) == (None, "0.6.0")
    assert line.outcome == "warning" and line.said.endswith("it needs you: then each machine's Update to on its page")
    net = kuma()
    through.step(net, net.observed, {"uptime-kuma": channel("0.6.0", generation=2)}, NOW, {})
    assert net.live.roster.app_release is None, "0.5.0 not read yet: taken to read the first generation"

    for same in (channel("0.5.1", generation=1), channel("0.5.1")):
        net = kuma()
        [line] = through.step(net, net.observed, {"uptime-kuma": same}, NOW, known)
        assert net.live.roster.app_release == "0.5.1" and line.said.endswith("sent by the manager at their hour")


def test_switching_a_line_through_the_manager_names_the_release_its_machines_run(tmp_path):
    """So the Publish that switches it names a release in each relay's
    document, and their update timers have nothing left to install."""
    from test_api import signed_up, started

    net = fleet([], auto=False)
    rows = {n: row("0.30.1" if n == "r2" else "0.30.0", morzer="0.23.0") for n in ("a1", "r1", "r2", "c1")}
    net.observed.rows.update(rows)
    with started(tmp_path) as c:
        signed_up(c)
        c.app.state.vault.network = net
        c.app.state.observer.morzer = mz = Fake(facts(net))
        mz.rows_ = rows
        releases = c.app.state.releases
        releases.tried = dict.fromkeys(releases.channels, float("inf"))
        releases.channels["relay"] = channel("0.31.0")
        n = c.put("/api/network", json={**c.get("/api/network").json(), "through": ["relay"]}).json()
        assert (n["through"], n["relay_release"]) == (["relay"], "0.30.0"), \
            "the lowest they run: r2 refuses an older one, so none moves"
        assert net.live.roster.relay_release is None, "for Publish"
        n = c.put("/api/network", json={**n, "through": ["relay", "server"], "server_release": "0.29.0"}).json()
        assert (n["relay_release"], n["server_release"]) == ("0.30.0", "0.29.0"), "one named stays"

    net.observed.rows.clear()
    assert through.running(net, "relay", {"relay": channel("0.31.0")}) == "0.31.0", "none known: the newest"
    assert through.running(net, "relay", {"relay": channel("0.31.0", unattended=False)}) is None, \
        "not one that needs you: the line drafts it once live, for Publish and a ticket each"


def test_a_line_through_with_nothing_named_in_live_is_named_by_the_next_publish():
    """A line switched before it named a release: each round drafts the
    newest, the one its relays run too, and one that needs you, which Publish
    sends all the same (morzer's gate leaves it to each one's ticket, its
    update timer stopped); live never moves while auto-apply is off."""
    net = fleet(["relay"], auto=False)
    through.step(net, net.observed, {"relay": channel("0.30.0")}, NOW)
    assert (net.draft.roster.relay_release, net.live.roster.relay_release) == ("0.30.0", None)
    through.step(net, net.observed, {"relay": channel("0.31.0", unattended=False)}, NOW + DAY)
    assert (net.draft.roster.relay_release, net.live.roster.relay_release) == ("0.31.0", None)
    net.live = net.draft.model_copy(deep=True)
    assert [apply.release_of(net.live.roster, m, "relay") for m in net.live.roster.relay] == [{"version": "0.31.0"}] * 2


def test_not_now_sets_a_drafted_release_aside_until_draft_it_or_a_newer_one():
    """The operator's own draft edit kept, the release out of the draft:
    each round drafts it no more, and with auto-apply on doesn't send it at
    the kind's hour either."""
    net = fleet(["relay"], auto=False)
    through.step(net, net.observed, {"relay": channel("0.31.0")}, NOW)
    draft.set_shared(net, {"ipv6": "block"})
    assert through.drafted(net) == {"relay": "0.31.0"}
    revision = net.revision
    assert through.set_aside(net, "relay", NOW, "0.40.0")
    assert (net.draft.roster.relay_release, net.draft.roster.ipv6, net.revision) == (None, "block", revision + 1)
    assert through.aside(net) == {"relay": "0.31.0"} and through.drafted(net) == {}
    assert not through.set_aside(net, "relay", NOW, "0.40.0"), "nothing drafted"
    assert through.step(net, net.observed, {"relay": channel("0.31.0")}, NOW) == []
    assert (net.draft.roster.relay_release, net.revision) == (None, revision + 1), "the revision stays for Publish"
    through.step(net, net.observed, {"relay": channel("0.30.5")}, NOW)
    assert (net.draft.roster.relay_release, through.aside(net)) == ("0.30.5", {"relay": "0.31.0"}), \
        "an older newest, 0.31.0 pulled, drafted as usual: 0.31.0 stays set aside should it come back"

    net.settings = net.settings.model_copy(update={"auto_apply": True})
    assert through.step(net, net.observed, {"relay": channel("0.31.0", through.hour("relay", NOW) - 60)}, NOW) == []
    assert net.live.roster.relay_release is None, "not sent at the relays' hour"

    draft.set_shared(net, {"through": []})
    assert not through.draft_it(net, "relay"), "the draft's line is Nightly"
    draft.set_shared(net, {"through": ["relay"]})
    assert through.draft_it(net, "relay") and not through.draft_it(net, "relay")
    assert (net.draft.roster.relay_release, through.aside(net)) == ("0.31.0", {})

    net = fleet(["relay"], auto=False)
    through.step(net, net.observed, {"relay": channel("0.31.0")}, NOW)
    through.set_aside(net, "relay", NOW, "0.40.0")
    [line] = through.step(net, net.observed, {"relay": channel("0.31.1")}, NOW)
    assert (net.draft.roster.relay_release, through.aside(net)) == ("0.31.1", {}) and line.what == "drafted"
    through.set_aside(net, "relay", NOW, "0.40.0")
    net.live = net.live.model_copy(update={"roster": net.live.roster.model_copy(update={"through": []})})
    through.step(net, net.observed, {"relay": channel("0.31.1")}, NOW)
    assert through.aside(net) == {}, "a line no longer through the manager keeps none"


def test_not_now_and_draft_it_through_the_api(tmp_path):
    from test_api import signed_up, started

    net = fleet(["relay"], auto=False)
    with started(tmp_path) as c:
        signed_up(c)
        c.app.state.vault.network = net
        assert c.post("/api/updates/relay/not-now").headers["x-error-code"] == "manager.nothing_drafted"
        assert c.post("/api/updates/relay/draft").headers["x-error-code"] == "manager.nothing_set_aside"
        assert c.post("/api/updates/client/not-now").status_code == 422
        through.step(net, net.observed, {"relay": channel("0.31.0")}, NOW)
        assert c.get("/api/network").json()["drafted"] == {"relay": "0.31.0"}
        revision = net.revision
        n = c.post("/api/updates/relay/not-now").json()
        assert (n["relay_release"], n["drafted"], n["set_aside"]) == (None, {}, {"relay": "0.31.0"})
        assert c.get("/api/apply").json()["edited"] is False
        n = c.post("/api/updates/relay/draft").json()
        assert (n["relay_release"], n["set_aside"]) == ("0.31.0", {})
        assert n["revision"] == revision + 2, "each a draft edit"


def once(auto: bool, edit=lambda r: None, **more):
    """The test network with Update now's 0.31.0 for relays published as a one-off."""
    net = fleet([], auto)
    draft.set_shared(net, {"relay_release": "0.31.0", "once": ["relay"], **more})
    draft.change(net, edit)
    net.live = net.draft.model_copy(deep=True)
    return net


def test_a_one_off_goes_back_to_nightly_once_every_relay_runs_it_and_auto_apply_sends_that():
    net = once(auto=True)
    net.observed.rows["r1"] = row("0.31.0", morzer="0.23.0")
    assert through.settle(net, net.observed, NOW) == [], "r2 is still on 0.30.0"
    net.observed.rows["r2"] = row("0.31.0", morzer="0.23.0")
    revision = net.revision
    [line] = through.settle(net, net.observed, NOW)
    for c in (net.live, net.draft):
        assert (c.roster.relay_release, c.roster.once) == (None, [])
    assert net.revision == revision + 1 and line.what == "sent" and line.machines == ["r1", "r2"]
    assert line.said == "Release 0.31.0 for relays: each runs it, so back to Nightly"
    assert through.settle(net, net.observed, NOW) == []


def test_without_auto_apply_it_goes_back_in_the_draft_and_an_edit_since_or_a_pin_stays():
    net = once(auto=False)
    for n in ("r1", "r2"):
        net.observed.rows[n] = row("0.31.0", morzer="0.23.0")
    [line] = through.settle(net, net.observed, NOW)
    assert (net.draft.roster.relay_release, net.live.roster.relay_release) == (None, "0.31.0")
    assert line.said.endswith("back to Nightly at the next Publish") and line.what == "drafted"
    assert through.settle(net, net.observed, NOW) == [], "once, not every round"

    net = once(auto=False)
    draft.set_shared(net, {"relay_release": "hold"})
    for n in ("r1", "r2"):
        net.observed.rows[n] = row("0.31.0", morzer="0.23.0")
    assert through.settle(net, net.observed, NOW) == [] and net.draft.roster.relay_release == "hold"

    net = once(auto=True, once=[])
    for n in ("r1", "r2"):
        net.observed.rows[n] = row("0.31.0", morzer="0.23.0")
    assert through.settle(net, net.observed, NOW) == [] and net.live.roster.relay_release == "0.31.0", \
        "a release named to stay on: going back to an older one"


def test_a_machine_of_its_own_release_or_an_older_morzer_is_not_waited_for_and_a_hold_waits():
    net = once(auto=True)
    net.observed.rows["r1"] = row("0.31.0", morzer="0.23.0")
    net.observed.rows["r2"] = row("0.30.0", morzer="0.20.0")
    assert [x.machines for x in through.settle(net, net.observed, NOW)] == [["r1"]], \
        "r2's morzer takes no release from its document: its update timer decides anyway"
    net = once(auto=True, edit=lambda r: next(m for m in r["relay"] if m["name"] == "r2").update(release="hold"))
    net.observed.rows["r1"] = row("0.31.0", morzer="0.23.0")
    assert [x.machines for x in through.settle(net, net.observed, NOW)] == [["r1"]], "r2 holds by its own"
    net = once(auto=True, hold_updates=True)
    for n in ("r1", "r2"):
        net.observed.rows[n] = row("0.31.0", morzer="0.23.0")
    assert through.settle(net, net.observed, NOW) == [], "every update held"


def test_a_round_sends_the_first_wave_at_the_relays_hour(tmp_path):
    net = network()
    net.settings.auto_apply = True
    t, mz = [NOW], Fake(facts(net))
    mz.rows_ = {n: row("0.30.0", morzer="0.23.0") for n in ("a1", "r1", "r2", "c1")}
    # The registry as last read: nothing read again here.
    releases = Releases()
    releases.tried = dict.fromkeys(releases.channels, float("inf"))
    releases.channels["relay"] = channel("0.31.0", through.hour("relay", NOW) - 60)

    async def main():
        v = await unlocked(tmp_path, net)
        ob = Observer(v, mz, lambda: t[0], releases=releases)
        await ob.observe()
        assert len(mz.sent) == 4 and net.live.roster.relay_release is None, "relays' line is Nightly"
        draft.set_shared(net, {"through": ["relay"]})
        p, _ = apply.preview(net)
        await ob.publish(p.revision, p.digest)
        t[0] += 60
        await ob.observe()
        assert net.live.roster.relay_release == "0.31.0" and net.observed.rollout.waves == [["r1"], ["r2"]]
        assert [(n, d["release"]) for n, d, *_ in mz.sent[-2:]] == [
            ("r1", {"version": "0.31.0"}), ("r2", {"hold": True})], "r2 waits for its wave"

    asyncio.run(main())


def test_a_round_hands_the_relays_back_to_their_timers_once_they_run_update_nows_one_off(tmp_path):
    net = once(auto=True)
    t, mz = [NOW], Fake(facts(net))
    mz.rows_ = {n: row("0.31.0" if n[0] == "r" else "0.30.0", morzer="0.23.0") for n in ("a1", "r1", "r2", "c1")}
    releases = Releases()
    releases.tried = dict.fromkeys(releases.channels, float("inf"))

    async def main():
        ob = Observer(await unlocked(tmp_path, net), mz, lambda: t[0], releases=releases)
        await ob.observe()
        assert (net.live.roster.relay_release, net.live.roster.once) == (None, [])
        assert {n: d.get("release") for n, d, *_ in mz.sent if n[0] == "r"} == {"r1": None, "r2": None}

    asyncio.run(main())
