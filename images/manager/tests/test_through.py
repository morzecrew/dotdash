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


def channel(version: str, at: int = 0, unattended: bool = True) -> Channel:
    return Channel(channel="c", state="ok", newest=ReleaseInfo(version=version, released_at=at,
                                                                rollback_safe=unattended, unattended=unattended))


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
