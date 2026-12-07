import asyncio
from datetime import UTC, datetime

import pytest
from dotdash_manager.app import activity, apply, checks, draft
from dotdash_manager.app.aggregate import Published, Rollout
from dotdash_manager.app.observe import Observer
from dotdash_manager.app.rollout import advance, held, kept, next_wave, waves, within
from forze.base.exceptions import CoreException
from test_apply import network
from test_observe import NOW, Fake, facts, unlocked


def at(t: int) -> str:
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def row(version="0.29.0", written=NOW, **more) -> dict:
    """A fleet row on version, written at written, every service up."""
    sync = {"enabled": True, "applied": None, "refused": None, "fetch": "ok", "fetch_at": None, "pending": [],
            "interval": None}
    return {"age": "1m0s ago", "stale": False, "services": 3, "running": 3, "problem": "", "version": version,
            "published_at": at(written), "operation": None, "sync": sync, **more}


def test_waves_go_a_server_of_each_group_then_half_the_relays_then_canaries_and_clients():
    machines = [("a1", "server", "a"), ("a2", "server", "a"), ("b1", "server", "b"), ("a3", "server", "a"),
                ("r1", "relay", None), ("r2", "relay", None), ("r3", "relay", None),
                ("c1", "canary", None), ("k1", "client", None)]
    assert waves(machines) == [["a1", "b1"], ["a2"], ["a3"], ["r1", "r2"], ["r3"], ["c1", "k1"]]
    assert waves([("r1", "relay", None)]) == [["r1"]], "one relay, a wave of its own"
    assert waves([("r1", "relay", None), ("r2", "relay", None)]) == [["r1"], ["r2"]]
    assert waves([("c1", "canary", None), ("c2", "canary", None)]) == [["c1", "c2"]]
    assert waves([]) == []


def rollout(wave=0, **more) -> Rollout:
    return Rollout(at=NOW, revision=3, waves=[["a1", "b1"], ["r1"], ["c1"]], wave=wave, since=NOW,
                   was={"a1": None, "b1": "0.28.0", "r1": "hold", "c1": None},
                   to={n: "0.29.0" for n in ("a1", "b1", "r1", "c1")}, **more)


def test_a_wave_done_at_two_rounds_running_sends_the_next_and_the_last_ends_it():
    r, rows = rollout(), {"a1": row(), "b1": row()}
    assert held(r) == {"r1", "c1"}
    r = advance(r, rows, {}, NOW + 600, 1800)
    assert (r.wave, r.settled) == (0, True), "done once: one more round to settle"
    r = advance(r, rows, {}, NOW + 660, 1800)
    assert (r.wave, r.since, r.settled, held(r)) == (1, NOW + 660, False, {"c1"})
    # r1 not done: still on 0.28.0, mid-update, a service down, or stale.
    for not_yet in (row("0.28.0"), row(operation={"kind": "update", "outcome": "running", "at": at(NOW + 700)},
                                         written=NOW + 760), row(running=2), row(stale=True)):
        assert advance(r, {"r1": not_yet}, {}, NOW + 800, 1800) == r
    # Done, then not at the next round: settles again.
    r = advance(r, {"r1": row()}, {}, NOW + 800, 1800)
    assert advance(r, {"r1": row("0.28.0")}, {}, NOW + 860, 1800).settled is False
    r = advance(advance(r, {"r1": row()}, {}, NOW + 860, 1800), {}, {}, NOW + 900, 1800)
    assert r.wave == 2 and held(r) == set()
    rows = {"c1": row()}
    assert advance(advance(r, rows, {}, NOW + 960, 1800), rows, {}, NOW + 1020, 1800) is None, "after the last"


def test_a_failed_update_a_refusal_or_too_long_pauses_it_and_paused_it_stays():
    r = rollout()
    failed = {"kind": "update", "outcome": "compensated", "at": at(NOW + 60)}
    got = advance(r, {"a1": row(operation=failed)}, {}, NOW + 120, 1800)
    assert got.paused == "a1's update ended compensated" and got.wave == 0
    assert advance(got, {"a1": row(), "b1": row()}, {}, NOW + 180, 1800) == got, "paused: nothing more"
    before = {**failed, "at": at(NOW - 60), "outcome": "failed"}
    assert advance(r, {"a1": row("0.28.0", operation=before)}, {}, NOW + 120, 1800).paused is None, \
        "a failure from before the wave went out"
    refused = {"enabled": True, "applied": {"serial": 7}, "refused": {"serial": 8, "class": "release", "step": None,
                                                                       "names": []}, "pending": [], "fetch": "ok"}
    assert advance(r, {"b1": row(sync=refused)}, {"b1": 8}, NOW + 120, 1800).paused == "b1 refused its document"
    assert advance(r, {"b1": row(sync=refused)}, {"b1": 9}, NOW + 120, 1800).paused is None, "an older one"
    late = advance(r, {"a1": row(), "b1": row("0.28.0")}, {}, NOW + 1801, 1800)
    assert late.paused == "wave 1 ran past 30 minutes: b1 not done"


def test_go_on_now_stop_and_machines_gone():
    r = rollout(paused="a1's update ended failed")
    assert next_wave(r, NOW + 5).model_dump(include={"wave", "since", "paused"}) == {
        "wave": 1, "since": NOW + 5, "paused": None}
    assert next_wave(rollout(wave=2), NOW) is None
    # Stop: what the held had, hold where their update timer decided.
    assert kept(r) == {"r1": "hold", "c1": "hold"} and kept(rollout(wave=1)) == {"c1": "hold"}
    assert kept(rollout().model_copy(update={"was": {**rollout().was, "c1": "0.27.0"}}))["c1"] == "0.27.0"
    # A machine gone from live waits in no wave: an empty one reads done.
    r = within(rollout(), {"a1", "b1", "c1"})
    assert r.waves == [["a1", "b1"], [], ["c1"]]
    r = advance(advance(next_wave(r, NOW), {}, {}, NOW + 60, 1800), {}, {}, NOW + 120, 1800)
    assert r.wave == 2


def test_publish_starts_waves_holds_the_rest_everywhere_and_the_rounds_go_on(tmp_path):
    """Publish moving every kind to 0.29.0 sends it to a1 alone; the rest keep
    their release in every document rendered, hold for those their update
    timer decided, until their wave; each wave
    goes once the one before runs it, a round after; a failure pauses it; Go
    on now sends the next; Stop leaves the rest on what they had, in the
    roster as in their documents."""
    net = network()
    net.settings.auto_apply = True
    t, mz = [NOW], Fake(facts(net))
    mz.rows_ = {n: row("0.28.0", morzer="0.29.0") for n in ("a1", "r1", "r2", "c1")}

    async def main():
        v = await unlocked(tmp_path, net)
        ob = Observer(v, mz, lambda: t[0])
        await ob.observe()
        assert [n for n, _, _ in mz.sent] == ["a1", "r1", "r2", "c1"], "auto-apply: each one's first"
        draft.set_shared(net, {"server_release": "0.29.0", "relay_release": "0.29.0", "canary_release": "0.29.0"})
        p, send = apply.preview(net)
        assert p.waves == [["a1"], ["r1"], ["r2"], ["c1"]] and list(send) == ["a1", "r1", "r2", "c1"]
        assert [(c.name, c.summary) for c in p.machines[0].changes] == [("release", "0.29.0")]
        await ob.publish(p.revision, p.digest)
        assert [(n, d["release"]) for n, d, *_ in mz.sent[4:]] == [
            ("a1", {"version": "0.29.0"}), *((n, {"hold": True}) for n in ("r1", "r2", "c1"))], "the rest off their timers"
        r = net.observed.rollout
        assert (r.wave, r.since, r.was, r.revision) == (0, NOW, dict.fromkeys(("a1", "r1", "r2", "c1")), p.revision)
        d = net.observed.deployments[-1]
        assert (d.cause, d.reason) == ("publish", "wave 1 of 4"), "the Publish sends the first wave"
        assert activity.deployment(d).said == f"Published revision {p.revision}, wave 1 of 4: 0 of 4 applied"
        assert net.observed.activity[-1].said == "Rollout of 0.29.0: in 4 waves, a1 · r1 · r2 · c1"
        # Held everywhere: a canary's first document, the preview, auto-apply's render.
        docs = apply.documents(net.draft, apply.facts(net), net.observed)[0]
        assert docs["a1"]["release"] == {"version": "0.29.0"}
        assert [docs[n]["release"] for n in ("r1", "r2", "c1")] == [{"hold": True}] * 3
        assert apply.preview(net)[1] == {}
        mz.rows_["a1"] = row(morzer="0.29.0")
        t[0] += 60
        await ob.observe()
        assert len(mz.sent) == 8 and net.observed.rollout.settled, "done once, auto-apply sends nothing early"
        t[0] += 60
        await ob.observe()
        r1, r1_doc = net.observed.rollout, mz.sent[-1][1]
        assert (r1.wave, r1.since, mz.sent[-1][0]) == (1, NOW + 120, "r1") and r1_doc["release"] == {"version": "0.29.0"}
        assert {k: v for k, v in r1_doc.items() if k != "release"} == mz.sent[1][1], "its last document, as it was"
        d = net.observed.deployments[-1]
        assert (d.cause, d.reason, d.revision, [s.name for s in d.machines]) == ("rollout", "wave 2 of 4", p.revision, ["r1"])
        # r1's update fails: paused, nothing more goes.
        mz.rows_["r1"] = row("0.28.0", morzer="0.29.0", operation={"kind": "update", "outcome": "failed", "at": at(t[0] + 30)})
        t[0] += 60
        await ob.observe()
        assert net.observed.rollout.paused == "r1's update ended failed" and len(mz.sent) == 9
        assert net.observed.activity[-1].said == "Rollout of 0.29.0 paused: r1's update ended failed"
        assert [(c.state, c.said, c.machines) for c in checks.documents(net, t[0]) if c.key == "rollout"] == [
            ("fail", "Paused at wave 2 of 4: r1's update ended failed", ["r1"])], "it needs you"
        with pytest.raises(CoreException) as e:
            await ob.go_on(0)
        assert e.value.code == "manager.stale", "it stands at wave 1 since"
        await ob.go_on(1)
        assert mz.sent[-1][0] == "r2" and net.observed.rollout.wave == 2
        assert net.observed.deployments[-1].reason == "wave 3 of 4, by Go on now"
        # Stop: c1, on its update timer, holds, in both copies and its document.
        revision = net.revision
        await ob.stop()
        assert net.observed.rollout is None and net.revision == revision + 1
        assert net.live.roster.find("c1").release == net.draft.roster.find("c1").release == "hold"
        assert len(mz.sent) == 10 and mz.sent[7][1]["release"] == {"hold": True}, "c1 held since Publish: nothing to send"
        assert net.observed.activity[-1].said == "Rollout of 0.29.0 stopped: c1 keeps its release"
        assert apply.preview(net)[1] == {} and net.draft == net.live
        with pytest.raises(CoreException) as e:
            await ob.stop()
        assert e.value.code == "manager.no_rollout"
    asyncio.run(main())


def test_one_machine_a_hold_or_an_old_morzer_goes_at_once_and_a_running_rollout_blocks_release_changes(tmp_path):
    net = network()
    for n in ("a1", "r1", "r2", "c1"):
        net.observed.rows[n] = row("0.28.0", morzer="0.29.0")
        net.observed.published[n] = Published(id=net.live.roster.find(n).id, serial=1, at=NOW, expires_at=NOW + 1,
                                              digest="d", document={})
    draft.set_shared(net, {"server_release": "0.29.0"})
    assert apply.planned(net) is None, "a1 alone"
    draft.set_shared(net, {"relay_release": "0.29.0"})
    assert apply.planned(net, NOW).waves == [["a1"], ["r1"], ["r2"]]
    net.observed.rows["r2"]["morzer"] = "0.20.0"
    assert apply.planned(net).waves == [["a1"], ["r1"]], "r2's morzer takes no release: its timer decides"
    draft.set_shared(net, {"server_release": "hold", "relay_release": None, "hold_updates": False})
    assert apply.planned(net) is None, "a hold is no update"
    draft.set_shared(net, {"server_release": "0.29.0", "relay_release": "0.29.0"})
    net.observed.rollout = apply.planned(net, NOW)
    assert apply.planned(net) is None and apply.preview(net)[0].waves == []
    assert apply.preview(net)[0].blocked == [
        "a release goes out in waves (wave 1 of 2): to change a1, r1, r2's release, let it finish, or Stop it, first"]
