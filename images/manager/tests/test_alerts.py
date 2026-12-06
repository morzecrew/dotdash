import asyncio

import httpx
import pytest
from test_observe import NOW, PASS, ROSTER, Fake, facts, keyring, network, unlocked

from dotdash_manager.adapters import telegram
from dotdash_manager.app.aggregate import Observed
from dotdash_manager.app.observe import Observer
from dotdash_manager.app.vault import Vault
from dotdash_manager.core import alerts
from dotdash_manager.core.roster import loads
from forze_kms.local import LockableKeyManagement

HOUR = 3600
TOKEN = "123456:" + "A" * 35


def row(stale=False, running=3, refused=None) -> dict:
    sync = {"enabled": True, "applied": None, "refused": refused and {"serial": refused, "at": None, "step": None,
                                                                      "class": "params", "names": ["relays"]},
            "fetch": "ok", "fetch_at": None, "pending": [], "interval": None}
    return {"age": "1m0s ago", "stale": stale, "services": 3, "running": running, "problem": "", "sync": sync}


class Telegram:
    """Telegram as the observe loop sends to it: what it got, or Failed."""

    def __init__(self):
        self.got, self.down = [], False

    async def __call__(self, token, chat, text):
        if self.down:
            raise telegram.Failed("Telegram didn't answer: timed out")
        self.got.append((token, chat, text))


async def alerting(tmp_path, token=TOKEN):
    net = network()
    net.settings = net.settings.model_copy(update={"telegram_token": token, "telegram_chat": "-100123"})
    return await unlocked(tmp_path, net), Fake({}), Telegram()


async def round_at(v, mz, tg, at):
    await Observer(v, mz, lambda: at, notify=tg).observe()


def test_a_burnt_relay_alerts_once_and_its_return_too(tmp_path):
    async def main():
        v, mz, tg = await alerting(tmp_path)
        for i in range(5):
            mz.facts = facts(v.network, NOW + i * HOUR, through=False)
            for _ in range(2):
                await round_at(v, mz, tg, NOW + i * HOUR + 60)
        assert [t.split("\n")[1:] for _, _, t in tg.got] == [["canary c1: gets through to none of its targets"],
                                                             ["relay r1: burnt"]], "each once, its paths said by burnt"
        assert tg.got[0][:2] == (TOKEN, "-100123") and tg.got[0][2].startswith("2027-01-15 08:01 UTC\n")
        mz.facts = facts(v.network, NOW + 5 * HOUR)
        await round_at(v, mz, tg, NOW + 5 * HOUR + 60)
        assert tg.got[-1][2].split("\n")[1:] == ["canary c1: gets through again", "relay r1: back"]
    asyncio.run(main())


def test_rows_refusals_certificates_and_a_canary_offline_alert_and_recover(tmp_path):
    async def main():
        v, mz, tg = await alerting(tmp_path)
        mz.facts = facts(v.network)
        mz.facts["a1"]["cert_days"] = 5
        mz.facts["c1"]["internet"] = False
        mz.rows_, mz.serials = {"a1": row(stale=True), "r1": row(refused=7), "r2": row(running=2)}, {"r1": 7}
        await round_at(v, mz, tg, NOW)
        assert tg.got[-1][2].split("\n")[1:] == [
            "server a1: its certificate runs out in under 14 days", "server a1: its row went stale: down or cut off",
            "canary c1: its own network lost the internet", "relay r1: REFUSED document 7", "relay r2: services down"]
        mz.rows_ = {}
        await round_at(v, mz, tg, NOW + HOUR)
        assert len(tg.got) == 1, "no row read is no change"
        mz.facts = facts(v.network)
        mz.rows_ = {"a1": row(), "r1": row(), "r2": row()}
        await round_at(v, mz, tg, NOW + 2 * HOUR)
        assert tg.got[-1][2].split("\n")[1:] == [
            "server a1: its certificate was renewed", "server a1: up again", "canary c1: gets through again",
            "relay r1: refuses no document", "relay r2: up again"]
        await round_at(v, mz, tg, NOW + 3 * HOUR)
        assert len(tg.got) == 2
    asyncio.run(main())


def test_without_a_token_nothing_is_sent_or_kept(tmp_path):
    async def main():
        v, mz, tg = await alerting(tmp_path, token=None)
        mz.facts = facts(v.network, through=False)
        mz.rows_ = {"a1": row(stale=True)}
        await round_at(v, mz, tg, NOW)
        assert tg.got == [] and v.network.observed.alerts == {}
    asyncio.run(main())


def test_what_was_alerted_survives_a_restart(tmp_path):
    async def main():
        v, mz, tg = await alerting(tmp_path)
        mz.facts, mz.rows_ = facts(v.network), {"a1": row(stale=True)}
        await round_at(v, mz, tg, NOW)
        kms = LockableKeyManagement()
        again = Vault(tmp_path, kms)
        await again.unlock(PASS, keyring(kms))
        assert again.network.observed.alerts == {"a1 row": ["stale", NOW]}
        await round_at(again, mz, tg, NOW + HOUR)
        assert len(tg.got) == 1
    asyncio.run(main())


def test_a_failed_send_keeps_the_round_and_is_tried_again(tmp_path):
    async def main():
        v, mz, tg = await alerting(tmp_path)
        mz.facts, mz.rows_ = facts(v.network), {"a1": row(stale=True)}
        tg.down = True
        observer = Observer(v, mz, lambda: NOW, notify=tg)
        await observer.observe()
        assert v.network.observed.at == NOW and v.network.observed.health, "the round went on"
        assert observer.alert_failed.said == "Telegram didn't answer: timed out" and observer.alert_sent is None
        assert v.network.observed.alerts == {}
        tg.down = False
        observer.clock = lambda: NOW + 60
        await observer.observe()
        assert [t.split("\n")[1:] for _, _, t in tg.got] == [["server a1: its row went stale: down or cut off"]]
        assert observer.alert_failed is None and observer.alert_sent.said == "1 change(s)"
    asyncio.run(main())


def test_lines_name_machines_and_verdicts_never_what_facts_carry():
    net = loads(ROSTER)
    o = Observed(health={"r1": {"fails": 0, "paths": {"cdn:cdn.example.org": 3, "odd.example.org": 3, "xhttp": 3,
                                             "reality": 1}}},
                 stands={"r2": "r1"})
    f = {"r1": {"entry_host": "203.0.113.1", "site": "www.example.net", "cert_days": -2}}
    now = alerts.states(net, o, f, {})
    assert now == {"r1 path:cdn:cdn.example.org": "off", "r1 path:odd.example.org": "off", "r1 path:xhttp": "off",
                   "r1 cert": "expired", "r2 stands": "r1"}
    said = alerts.lines(net, alerts.due(now, {}, NOW))
    assert said == ["relay r1: its certificate ran out", "relay r1: a CDN off", "relay r1: a path off",
                    "relay r1: xhttp off", "relay r2: stands in for r1"]
    assert not [s for s in ("example", "203.0.113") if s in "\n".join(said)]
    # A CDN the operator named goes by its name, never its host.
    named = loads(ROSTER + '[cdns.cdn_0000000a]\nname = "edge-a"\nkind = "site"\nof = "r1"\n'
                           'hosts = [{ host = "CDN.example.org" }]\n')
    assert alerts.lines(named, alerts.due(now, {}, NOW))[1] == "relay r1: CDN edge-a off"


def test_a_row_written_mid_update_alerts_neither_down_nor_back():
    net = loads(ROSTER)
    busy = {**row(running=1), "published_at": "2027-01-15T08:00:00Z",
            "operation": {"kind": "update", "outcome": "running", "at": "2027-01-15T07:58:00Z"}}
    assert "a1 row" not in alerts.states(net, Observed(rows={"a1": busy}), {}, {})
    assert alerts.states(net, Observed(rows={"a1": busy}), {}, {"a1 row": ["down", NOW]})["a1 row"] == "down"
    busy["operation"]["outcome"] = "failed"
    assert alerts.states(net, Observed(rows={"a1": busy}), {}, {})["a1 row"] == "down"


def test_a_rollout_paused_alerts_by_the_first_machine_of_its_wave():
    from dotdash_manager.app.aggregate import Rollout

    net = loads(ROSTER)
    r = Rollout(at=NOW, revision=1, waves=[["a1"], ["gone", "r1"]], wave=1, since=NOW, was={}, to={})
    assert "r1 rollout" not in alerts.states(net, Observed(rollout=r), {}, {}), "running: nothing to say"
    now = alerts.states(net, Observed(rollout=r.model_copy(update={"paused": "r1's update ended failed"})), {}, {})
    assert now["r1 rollout"] == "paused"
    assert alerts.lines(net, [("r1 rollout", None, "paused"), ("r1 rollout", "paused", None)]) == [
        "relay r1: the release rollout paused at its wave: see the manager",
        "relay r1: the release rollout is paused no more"]


def test_a_flapping_item_waits_and_one_back_meanwhile_is_never_sent():
    alerted = {"a1 row": ["stale", NOW]}
    assert alerts.due({}, alerted, NOW + 600) == [], "back within HOLD: waits"
    assert alerts.due({"a1 row": "stale"}, alerted, NOW + alerts.HOLD) == [], "and stale again: nothing to say"
    assert alerts.due({}, alerted, NOW + alerts.HOLD) == [("a1 row", "stale", None)]
    alerts.mark(alerted, [("a1 row", "stale", None)], {"a1"}, NOW + alerts.HOLD)
    assert alerts.due({"a1 row": "down"}, alerted, NOW + alerts.HOLD + 600) == [], "a fine one waits too"
    alerts.mark(alerted, [], {"a1"}, NOW + 2 * alerts.HOLD)
    assert alerted == {}, "forgotten once HOLD passed"
    alerts.mark(alerted, [("gone stands", None, "r1")], {"a1"}, NOW)
    assert alerted == {}, "a machine that left goes"


def test_more_changes_than_a_message_holds_are_counted():
    net = loads(ROSTER)
    said = alerts.lines(net, [("a1 row", None, "down")] * (alerts.LINES + 3))
    assert len(said) == alerts.LINES + 1 and said[-1] == "and 3 more: see the manager"


@pytest.fixture
def answers(monkeypatch):
    """Telegram's answers to what the adapter sends, by a mock transport: no network."""
    asked, real = [], httpx.AsyncClient

    def client(answer):
        def handler(request):
            asked.append(request)
            return answer(request)
        monkeypatch.setattr(telegram.httpx, "AsyncClient",
                            lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return asked, client


def test_the_adapter_sends_plain_text_and_never_says_the_token(answers):
    asked, client = answers
    client(lambda r: httpx.Response(200, json={"ok": True, "result": {}}))
    asyncio.run(telegram.send(TOKEN, "-100123", "hello"))
    assert str(asked[0].url) == f"https://api.telegram.org/bot{TOKEN}/sendMessage"
    assert asked[0].read() == b'{"chat_id":"-100123","text":"hello"}'
    client(lambda r: httpx.Response(401, json={"ok": False, "error_code": 401, "description": "Unauthorized"}))
    with pytest.raises(telegram.Failed, match="^Telegram refused it: Unauthorized$"):
        asyncio.run(telegram.send(TOKEN, "-100123", "hello"))

    def unreachable(r):
        raise httpx.ConnectError(f"cannot reach {r.url}")
    client(unreachable)
    with pytest.raises(telegram.Failed) as e:
        asyncio.run(telegram.send(TOKEN, "-100123", "hello"))
    assert TOKEN not in str(e.value) and "bot<token>/sendMessage" in str(e.value)
