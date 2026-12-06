
from dotdash_manager.core import keys as state
from dotdash_manager.core.health import BURN_AFTER, CAUSES, FRESH, alive, blocked, failing, judge, spares
from dotdash_manager.core.render import relay_line, render
from dotdash_manager.core.roster import loads

ROSTER = """
pools = { a = ["phone", "203.0.113.5", "c.example.net"], b = ["203.0.113.5"] }
[[group]]
name = "g"
devices = ["phone"]
[[server]]
name = "s"
[[relay]]
name = "r1"
[[relay]]
name = "r2"
[[canary]]
name = "c1"
watches = "r1"
[[canary]]
name = "c2"
watches = "r2"
"""
R1 = {"entry_host": "203.0.113.5", "site": "one.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
      "cdn_hosts": ["c.example.net"], "name": "r1", "nonce": "0123456789abcdef"}
R2 = {**R1, "entry_host": "203.0.113.6", "site": "two.example.net", "cdn_hosts": [], "name": "r2"}
EVERY = "cdn:c.example.net,hysteria2,mkcp,reality,xhttp"


def canary(relay: dict, at: int, up: bool, internet: bool | None = True) -> dict:
    return {"server": relay["site"], "address": relay["entry_host"], "checked_at": at, "internet": internet,
            "paths": {"reality": up, "xhttp": False}}


def run(net, health, at, c1_up=False, c2_up=True, **c1):
    facts = {"r1": R1, "r2": R2, "c1": canary(R1, at, c1_up, **c1), "c2": canary(R2, at, c2_up)}
    return judge(net, facts, health)


def test_a_relay_is_burnt_after_its_readings_in_a_row_fail_and_back_once_one_gets_through():
    net, health = loads(ROSTER), {}
    for at in range(1, BURN_AFTER):
        assert run(net, health, at)[0] == set()
    burnt, say = run(net, health, BURN_AFTER)
    assert burnt == {"r1"} and health["r1"]["since"] == 1
    assert any(line.startswith("burnt: relay r1:") for line in say)
    # One path through, from one reading, and it is back.
    assert run(net, health, BURN_AFTER + 1, c1_up=True)[0] == set()
    assert health["r1"]["fails"] == 0 and health["r1"]["at"] == BURN_AFTER + 1 and "since" not in health["r1"]


def test_a_reading_counts_once_and_an_offline_canary_or_stale_target_not_at_all():
    net, health = loads(ROSTER), {}
    for _ in range(BURN_AFTER):
        run(net, health, 7)
    assert health["r1"]["fails"] == 1
    for at in range(8, 8 + BURN_AFTER):
        run(net, health, at, internet=False)
    assert health["r1"]["fails"] == 1
    moved = {"r1": R1, "r2": R2, "c1": canary(R2, 99, False), "c2": canary(R2, 99, True)}
    judge(net, moved, health)
    assert health["r1"]["fails"] == 1


def test_a_quiet_canarys_old_success_does_not_hold_a_relay_up():
    net = loads(ROSTER.replace('name = "c2"\nwatches = "r2"', 'name = "c2"\nwatches = "r1"')
                + '[[canary]]\nname = "c3"\nwatches = "r2"\n')
    health, old = {}, 1000
    for n in range(1, BURN_AFTER + 1):
        # c1 fails every hour; c2 got through once, three hours back, and went quiet.
        now = old + 3 * 3600 + n * 3600
        facts = {"r1": R1, "r2": R2, "c1": canary(R1, now, False), "c2": canary(R1, old, True),
                 "c3": canary(R2, now, True)}
        burnt, _ = judge(net, facts, health)
    assert burnt == {"r1"} and health["r1"]["fails"] == BURN_AFTER
    # Two canaries an hour apart, as their schedules fall, both count.
    health = {}
    facts = {"r1": R1, "r2": R2, "c1": canary(R1, old + FRESH, False), "c2": canary(R1, old + FRESH - 3600, True),
             "c3": canary(R2, old, True)}
    judge(net, facts, health)
    assert health["r1"]["fails"] == 0


def test_a_canary_whose_clock_runs_ahead_neither_burns_a_relay_nor_holds_it():
    net = loads(ROSTER.replace('name = "c2"\nwatches = "r2"', 'name = "c2"\nwatches = "r1"')
                + '[[canary]]\nname = "c3"\nwatches = "r2"\n')
    health, now = {}, 10_000
    for n in range(BURN_AFTER + 1):
        # c2 says it read a year on, failing; c1, on time, gets through.
        facts = {"r1": R1, "r2": R2, "c1": canary(R1, now + n * 3600, True), "c2": canary(R1, now + 365 * 86400, False),
                 "c3": canary(R2, now + n * 3600, True)}
        burnt, _ = judge(net, facts, health, None, now + n * 3600)
    assert burnt == set() and health["r1"]["fails"] == 0 and health["r1"]["at"] == now + BURN_AFTER * 3600
    # A few minutes ahead still counts.
    facts["c1"] = canary(R1, now + BURN_AFTER * 3600 + 900, False)
    judge(net, facts, health, None, now + BURN_AFTER * 3600 + 400)
    assert health["r1"]["fails"] == 1


def test_every_relay_failing_at_once_drops_none():
    net, health = loads(ROSTER), {}
    for at in range(1, BURN_AFTER):
        run(net, health, at, c2_up=False)
    burnt, say = run(net, health, BURN_AFTER, c2_up=False)
    assert burnt == set() and "check the canaries' network" in say[-1]


def test_a_burnt_relay_loses_every_path_and_the_pools_but_stays_in_relays():
    """Out of relays, it would be out of its id there, and its canaries could
    never get through again."""
    net = loads(ROSTER)
    st = state.fill(net)
    facts = {"s": {"domain": "s.example.net", "https_port": 443, "public_key": state.public_key(st["keys"]["g"]["reality_key"]),
                   "encryption": "E"}, "r1": R1, "r2": R2}
    doc = render(net, st, facts, {"r1"})[0]["s"]
    params = doc["parameters"]
    assert doc["secrets"]["relays"] == f"{relay_line(R1)}\n{relay_line(R2)}"
    assert params["relay_flags"] == f"r1 off={EVERY}"
    assert params["pools"] == "a phone"
    docs = render(net, st, facts)[0]
    assert docs["s"]["parameters"]["pools"] == "a phone 203.0.113.5 c.example.net\nb 203.0.113.5"


def test_a_burnt_relays_door_names_leave_the_pools_too():
    net = loads(ROSTER.replace('"c.example.net"]', '"c.example.net", "o.example.org", "alt.example.org"]'))
    st = state.fill(net)
    r1 = {**R1, "cdn_path": "y", "origin_host": "o.example.org,alt.example.org"}
    facts = {"s": {"domain": "s.example.net", "https_port": 443, "public_key": state.public_key(st["keys"]["g"]["reality_key"]),
                   "encryption": "E"}, "r1": r1, "r2": R2}
    assert render(net, st, facts, {"r1"})[0]["s"]["parameters"]["pools"] == "a phone"


def test_a_burnt_or_held_relay_claiming_anothers_host_moves_it_in_no_pool():
    net = loads(SPARES)
    st = state.fill(net)
    server = {"domain": "s.example.net", "https_port": 443, "public_key": state.public_key(st["keys"]["g"]["reality_key"]),
              "encryption": "E"}
    # r2 burnt and r3, a spare held back, both name r1's address and CDN host.
    liar = {**R2, "cdn_hosts": ["c.example.net"], "origin_host": "203.0.113.5"}
    facts = {"s": server, "r1": R1, "r2": liar, "r3": {**R3, "entry_host": "203.0.113.5"}, "r4": R4}
    docs, waiting = render(net, st, facts, {"r2", "r3", "r4"})
    assert docs["s"]["parameters"]["pools"] == "a phone 203.0.113.5 c.example.net\nb 203.0.113.5"
    assert "203.0.113.5: more than one relay's facts name it, so no burnt relay or spare moves it in the pools" in waiting
    # Nor does a spare standing in for it carry its own hosts into r1's pools.
    docs, _ = render(net, st, facts, {"r2", "r3"}, None, {"r4": "r2"})
    assert docs["s"]["parameters"]["pools"] == "a phone 203.0.113.5 c.example.net\nb 203.0.113.5"


def test_a_cdn_only_relay_carries_the_flag_and_is_not_judged_until_a_canary_checks_its_cdns():
    net, health = loads(ROSTER), {"r1": {"fails": BURN_AFTER, "at": 1}}
    only = {**R1, "cdn_only": True, "own_site": {"xhttp_path": "p"}}
    facts = {"r1": only, "r2": R2, "c1": canary(R1, 5, False), "c2": canary(R2, 5, True)}
    assert judge(net, facts, health)[0] == set() and "r1" not in health
    # A canary's release that checks CDNs, given none of r1's yet.
    facts["c1"] = {**canary(R1, 6, False), "cdn": {}}
    assert judge(net, facts, health)[0] == set() and "r1" not in health
    assert relay_line(only).endswith(" cdn=c.example.net cdn-only")


def test_a_cdn_only_relay_is_judged_by_its_cdns_alone():
    net, health = loads(ROSTER), {}
    only = {**R1, "cdn_only": True, "cdn_path": "y", "origin_host": "o.example.org/g"}

    def run_cdn(at: int, cdn: dict, c2_up: bool = True):
        # Its own address, which no device gets: REALITY down but split, an
        # address block, a latency. None of it counts.
        c1 = {**canary(R1, at, False), "cdn": cdn, "reality_split": True, "blocked_by": "ip", "latency_ms": {"xhttp": 50}}
        facts = {"r1": only, "r2": R2, "c1": c1, "c2": canary(R2, at, c2_up)}
        burnt, say = judge(net, facts, health)
        return burnt, say, blocked(net, facts, health, burnt)

    # A name r1 no longer gives counts for nothing.
    for at in range(1, BURN_AFTER + 1):
        burnt, say, _ = run_cdn(at, {"c.example.net": False, "o.example.org": False, "gone.example.net": True})
    assert burnt == {"r1"} and any(line.startswith("burnt: relay r1:") for line in say)
    assert health["r1"]["paths"] == {"cdn:c.example.net": BURN_AFTER, "cdn:o.example.org": BURN_AFTER}
    assert not {"cause", "split", "latency"} & set(health["r1"])
    # One CDN through, and it is back; the other, still out, goes off its line alone.
    for at in range(BURN_AFTER + 1, 2 * BURN_AFTER + 1):
        burnt, _, (off, say) = run_cdn(at, {"c.example.net": True, "o.example.org": False})
    assert burnt == set() and off == {"r1": {"cdn:o.example.org"}} and health["r1"]["fails"] == 0
    assert any(line.startswith("blocked: relay r1: cdn:o.example.org got through") for line in say)
    # Every relay at once, a cdn-only one among them, is kept.
    for at in range(2 * BURN_AFTER + 1, 3 * BURN_AFTER + 1):
        burnt, say, _ = run_cdn(at, {"c.example.net": False, "o.example.org": False}, c2_up=False)
    assert burnt == set() and "check the canaries' network" in say[-1]


def test_a_relays_cdn_holds_it_up_and_goes_off_alone():
    net, health = loads(ROSTER), {}

    def run_cdn(at: int, paths: dict, cdn: dict):
        c = lambda relay, p: {"server": relay["site"], "address": relay["entry_host"], "checked_at": at,
                              "internet": True, "paths": p}
        facts = {"r1": {**R1, "cdn_path": "y"}, "r2": R2, "c1": {**c(R1, paths), "cdn": cdn},
                 "c2": c(R2, {"reality": True, "xhttp": True})}
        burnt, _ = judge(net, facts, health)
        return burnt, blocked(net, facts, health, burnt)

    # Its own address blocked, its CDN through: devices keep the CDN links.
    for at in range(1, BURN_AFTER + 1):
        burnt, (off, _) = run_cdn(at, {"reality": False, "xhttp": False}, {"c.example.net": True})
    assert burnt == set() and off == {"r1": {"reality", "xhttp"}}
    health = {}
    for at in range(1, BURN_AFTER + 1):
        burnt, (off, say) = run_cdn(at, {"reality": True, "xhttp": True}, {"c.example.net": False})
    assert burnt == set() and off == {"r1": {"cdn:c.example.net"}}
    assert any(line.startswith("blocked: relay r1: cdn:c.example.net got through for none") for line in say)


def paths_run(net, health, at, r1: dict, r2: dict):
    c = lambda relay, paths: {"server": relay["site"], "address": relay["entry_host"], "checked_at": at,
                              "internet": True, "paths": paths}
    facts = {"r1": R1, "r2": R2, "c1": c(R1, r1), "c2": c(R2, r2)}
    burnt, _ = judge(net, facts, health)
    return facts, blocked(net, facts, health, burnt)


def test_a_path_blocked_on_one_relay_goes_off_its_line_and_comes_back():
    net, health = loads(ROSTER), {}
    for at in range(1, BURN_AFTER + 1):
        facts, (off, say) = paths_run(net, health, at, {"reality": False, "xhttp": True}, {"reality": True, "xhttp": True})
    assert off == {"r1": {"reality"}} and any(line.startswith("blocked: relay r1: reality") for line in say)
    st = state.fill(net)
    facts["s"] = {"domain": "s.example.net", "https_port": 443, "public_key": state.public_key(st["keys"]["g"]["reality_key"]),
                  "encryption": "E"}
    assert render(net, st, facts, set(), off)[0]["s"]["parameters"]["relay_flags"] == "r1 off=reality"
    # One reading through, and the path is back.
    _, (off, _) = paths_run(net, health, BURN_AFTER + 1, {"reality": True, "xhttp": True}, {"reality": True, "xhttp": True})
    assert off == {}


def test_a_path_blocked_on_every_relay_stays_and_every_path_blocked_burns_instead():
    net, health = loads(ROSTER), {}
    for at in range(1, BURN_AFTER + 1):
        _, (off, say) = paths_run(net, health, at, {"reality": False, "xhttp": True}, {"reality": False, "xhttp": True})
    assert off == {} and "check whether the canaries' network blocks reality" in say[0]
    health = {}
    for at in range(1, BURN_AFTER + 1):
        _, (off, _) = paths_run(net, health, at, {"reality": False, "xhttp": False}, {"reality": True, "xhttp": True})
    assert off == {} and health["r1"]["fails"] == BURN_AFTER


def row(age="40m", stale=False, services=5, running=5, problem=""):
    return {"age": age, "stale": stale, "services": services, "running": running, "problem": problem}


def test_a_machines_own_row_says_blocked_or_down():
    assert alive(None) == ("", "")
    assert alive(row())[0] == "blocked"
    assert alive(row(stale=True, age="5h"))[0] == "down"
    assert alive(row(running=3))[0] == "down" and "3 of 5" in alive(row(running=3))[1]
    assert alive(row(services=None, running=None, problem="docker refused"))[0] == "down"
    assert alive(row(services=None, running=None))[0] == "blocked"


def test_a_burnt_relay_running_is_blocked_and_replaced_one_down_is_fixed():
    net = loads(ROSTER)
    for rows, has, lacks in (({"r1": row()}, ["blocked on the way", "replace it"], ["fix it"]),
                             ({"r1": row(running=2)}, ["2 of 5", "fix it first"], ["replace it"]),
                             ({}, ["replace it"], ["own fleet row"])):
        health = {}
        for at in range(1, BURN_AFTER + 1):
            facts = {"r1": R1, "r2": R2, "c1": canary(R1, at, False), "c2": canary(R2, at, True)}
            burnt, say = judge(net, facts, health, rows)
        line = next(x for x in say if x.startswith("burnt: relay r1:"))
        assert burnt == {"r1"} and all(h in line for h in has) and not any(x in line for x in lacks), line


SPARES = ROSTER + """
[[relay]]
name = "r3"
spare = true
[[relay]]
name = "r4"
spare = true
[[canary]]
name = "c4"
watches = "r4"
"""
R3 = {**R1, "entry_host": "203.0.113.7", "site": "three.example.net", "cdn_hosts": [], "name": "r3"}
R4 = {**R1, "entry_host": "203.0.113.8", "site": "four.example.net", "cdn_hosts": ["d.example.net"], "name": "r4"}


def spare_run(net, health, at, r1_up=False, r4_up=True):
    facts = {"r1": R1, "r2": R2, "r3": R3, "r4": R4, "c1": canary(R1, at, r1_up), "c2": canary(R2, at, True),
             "c4": canary(R4, at, r4_up)}
    burnt, _ = judge(net, facts, health)
    return facts, burnt, spares(net, facts, health, burnt)


def test_spares_wait_out_of_sight_then_the_watched_one_stands_in_for_a_burnt_relay():
    net, health = loads(SPARES), {}
    st = state.fill(net)
    server = {"domain": "s.example.net", "https_port": 443, "public_key": state.public_key(st["keys"]["g"]["reality_key"]),
              "encryption": "E"}
    facts, burnt, (held, stands, say) = spare_run(net, health, 1)
    assert burnt == set() and held == {"r3", "r4"} and stands == {} and say == []
    # In relays, so their canaries get through them, but with every path off.
    params = render(net, st, {**facts, "s": server}, burnt | held, None, stands)[0]["s"]["parameters"]
    assert params["relay_flags"].splitlines() == ["r3 off=hysteria2,mkcp,reality,xhttp",
                                                  "r4 off=cdn:d.example.net,hysteria2,mkcp,reality,xhttp"]
    for at in range(2, BURN_AFTER + 1):
        facts, burnt, (held, stands, say) = spare_run(net, health, at)
    # r4, which its canary got through to, before r3, which none watches.
    assert burnt == {"r1"} and stands == {"r4": "r1"} and held == {"r3"}
    assert say[0].startswith("spare: r4 stands in for burnt relay r1") and "check it" not in say[0]
    docs = render(net, st, {**facts, "s": server}, burnt | held, None, stands)[0]
    params = docs["s"]["parameters"]
    assert params["relay_flags"].splitlines() == [f"r1 off={EVERY}", "r3 off=hysteria2,mkcp,reality,xhttp"]
    assert params["pools"] == "a phone 203.0.113.8 d.example.net\nb 203.0.113.8 d.example.net"
    # c4's facts are of a canary before targets, which gets none.
    assert "r4" in docs and "c4" in render(net, st, {**facts, "s": server, "c4": {**facts["c4"], "targets": {}}},
                                           burnt | held, None, stands)[0]
    # r1 back: r4 waits again.
    facts, burnt, (held, stands, say) = spare_run(net, health, BURN_AFTER + 1, r1_up=True)
    assert burnt == set() and stands == {} and held == {"r3", "r4"}


def test_a_burnt_spare_stands_in_for_nothing_and_none_left_is_said():
    net, health = loads(SPARES), {}
    for at in range(1, BURN_AFTER + 1):
        facts, burnt, (held, stands, say) = spare_run(net, health, at, r4_up=False)
    assert burnt == {"r1", "r4"} and stands == {"r3": "r1"} and held == set()
    assert "no canary has got through to it yet" in say[0]
    two = loads(SPARES.replace('name = "r3"\nspare = true\n', 'name = "r3"\n'))
    health = {}
    for at in range(1, BURN_AFTER + 1):
        facts, burnt, (held, stands, say) = spare_run(two, health, at, r4_up=False)
    assert stands == {} and say == ["spare: none left for burnt relay r1 that serves its groups; add a relay with "
                                    "spare = true, or replace r1"]
    # A cdn-only spare never stands in, and never shows either.
    net, health = loads(SPARES), {}
    facts = {"r1": R1, "r2": R2, "r3": {**R3, "cdn_only": True}, "r4": R4}
    assert spares(net, facts, health, set())[0] == {"r3", "r4"}


def test_a_spare_stands_in_for_the_groups_it_serves():
    groups = ('[[group]]\nname = "a"\n[[group]]\nname = "b"\n[[server]]\nname = "sa"\ngroup = "a"\n'
              '[[server]]\nname = "sb"\ngroup = "b"\n[[relay]]\nname = "r1"\n[[relay]]\nname = "ra"\ngroups = ["a"]\n'
              '[[relay]]\nname = "rb"\ngroups = ["b"]\nspare = true\n')
    both = '[[relay]]\nname = "rab"\nspare = true\n'
    warm = {"rb": {"at": 1, "fails": 0}}
    # One that serves every group r1 did goes first, warm or not.
    net = loads(groups + both)
    facts = {r.name: {} for r in net.relay}
    held, stands, say = spares(net, facts, warm, {"r1"})
    assert stands == {"rab": "r1"} and held == {"rb"} and "go without" not in say[0]
    # Short of one, the next best, which says who goes without.
    net = loads(groups)
    facts = {r.name: {} for r in net.relay}
    held, stands, say = spares(net, facts, warm, {"r1"})
    assert stands == {"rb": "r1"} and "; a go without, as rb doesn't serve them" in say[0]
    # None for a relay whose groups no spare serves.
    held, stands, say = spares(net, facts, warm, {"ra"})
    assert stands == {} and held == {"rb"} and say[0].startswith("spare: none left for burnt relay ra that serves its groups")


def test_the_only_relay_burnt_is_kept_and_said_so():
    net = loads(ROSTER.split("[[relay]]")[0] + '[[relay]]\nname = "r1"\n[[canary]]\nname = "c1"\nwatches = "r1"\n')
    health = {}
    for at in range(1, BURN_AFTER + 1):
        burnt, say = judge(net, {"r1": R1, "c1": canary(R1, at, False)}, health)
    assert burnt == set() and say[-1].startswith("burnt: relay r1, the only one: kept, as leaving it out gains devices nothing")
    assert "add a relay or a spare" in say[-1]


def test_a_server_blocked_by_sni_gets_its_hello_split():

    from dotdash_manager.core import keys as state_mod
    from dotdash_manager.core.health import splits
    from dotdash_manager.core.render import render

    net = loads('''
[[group]]
name = "g"
[[server]]
name = "a"
[[canary]]
name = "c1"
watches = "a"
''')
    st = state_mod.fill(net)
    server = {"domain": "a.example.net", "https_port": 443, "encryption": "E",
              "public_key": state_mod.public_key(st["keys"]["g"]["reality_key"])}
    health: dict = {}
    def reading(at, reality, split):
        canary = {"server": "a.example.net", "address": "a.example.net", "checked_at": at,
                  "paths": {"reality": reality, "xhttp": False}, "reality_split": split}
        judge(net, {"a": server, "c1": canary}, health)

    for at in range(1, BURN_AFTER):
        reading(at, False, True)
    assert splits(net, health)[0] == set()  # not yet BURN_AFTER readings
    reading(BURN_AFTER, False, True)
    on, say = splits(net, health)
    assert on == {"a"} and say[0].startswith("split: server a:")
    docs, _ = render(net, st, {"a": server}, split=on)
    assert docs["a"]["parameters"]["hello_split"] == "true"
    st["split"] = sorted(on)

    reading(BURN_AFTER + 1, False, False)  # the split fails too: off
    on, _ = splits(net, health)
    assert on == set()
    docs, _ = render(net, st, {"a": server}, split=on)
    assert docs["a"]["parameters"]["hello_split"] == "false"
    st["split"] = []
    docs, _ = render(net, st, {"a": server}, split=set())
    assert "hello_split" not in docs["a"]["parameters"]  # never said to a server that wasn't split

    reading(BURN_AFTER + 2, True, None)  # REALITY back, a canary from before reality_split
    assert splits(net, health)[0] == set() and "split" not in health["a"]


def test_a_relay_blocked_by_sni_keeps_reality_split_in_devices_configs():

    from dotdash_manager.core import keys as state_mod
    from dotdash_manager.core.health import blocked, splits
    from dotdash_manager.core.render import render

    net = loads('''
[[group]]
name = "g"
[[server]]
name = "a"
[[relay]]
name = "r1"
[[relay]]
name = "r2"
[[canary]]
name = "c1"
watches = "r1"
[[canary]]
name = "c2"
watches = "r2"
''')
    st = state_mod.fill(net)
    server = {"domain": "a.example.net", "https_port": 443, "encryption": "E",
              "public_key": state_mod.public_key(st["keys"]["g"]["reality_key"])}
    relay = {"entry_host": "203.0.113.5", "site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
             "name": "r1", "nonce": "0123456789abcdef"}
    other = {**relay, "entry_host": "203.0.113.6", "site": "www.example.org", "name": "r2"}
    health: dict = {}
    for at in range(1, BURN_AFTER + 1):
        c1 = {"server": "www.example.net", "address": "203.0.113.5", "checked_at": at,
              "paths": {"reality": False, "xhttp": True}, "reality_split": True}
        c2 = {"server": "www.example.org", "address": "203.0.113.6", "checked_at": at,
              "paths": {"reality": True, "xhttp": True}, "reality_split": True}
        judge(net, {"a": server, "r1": relay, "r2": other, "c1": c1, "c2": c2}, health)
    off, _ = blocked(net, {"r1": relay, "r2": other}, health, set())
    on, say = splits(net, health)
    assert off == {"r1": {"reality"}} and on == {"r1"} and say[0].startswith("split: relay r1:")
    docs, _ = render(net, st, {"a": server, "r1": relay, "r2": other}, off=off, split=on)
    assert docs["a"]["parameters"]["relay_flags"] == "r1 off=reality split"
    assert "hello_split" not in docs["a"]["parameters"]
    assert splits(net, health, burnt={"r1"})[0] == set()  # a burnt relay stays out


def test_a_reality_only_relay_through_only_split_is_split_not_burnt():
    from dotdash_manager.core.health import splits

    net = loads(ROSTER)
    health: dict = {}
    for at in range(1, BURN_AFTER + 2):
        c1 = {"server": R1["site"], "address": R1["entry_host"], "checked_at": at, "internet": True,
              "paths": {"reality": False}, "reality_split": True, "blocked_by": "sni"}
        facts = {"r1": R1, "r2": R2, "c1": c1, "c2": canary(R2, at, True)}
        burnt, say = judge(net, facts, health)
    assert burnt == set() and health["r1"]["fails"] == 0 and not any(line.startswith("burnt:") for line in say)
    off, _ = blocked(net, facts, health, burnt)
    on, _ = splits(net, health, burnt)
    assert off == {"r1": {"reality"}} and on == {"r1"}
    # The split failing too: every path blocked, and it burns.
    for at in range(BURN_AFTER + 2, 2 * BURN_AFTER + 2):
        c1 = {**c1, "checked_at": at, "reality_split": False}
        burnt, _ = judge(net, {**facts, "c1": c1, "c2": canary(R2, at, True)}, health)
    assert burnt == {"r1"} and blocked(net, facts, health, burnt)[0] == {}


def test_a_burnt_verdict_says_what_blocks_it():
    net = loads('''
[[group]]
name = "g"
[[server]]
name = "a"
[[relay]]
name = "r1"
[[relay]]
name = "r2"
[[canary]]
name = "c1"
watches = "r1"
[[canary]]
name = "c2"
watches = "r2"
''')
    relay = {"entry_host": "203.0.113.5", "site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E"}
    other = {**relay, "entry_host": "203.0.113.6", "site": "www.example.org"}
    health: dict = {}
    for at in range(1, BURN_AFTER + 1):
        c1 = {"server": "www.example.net", "address": "203.0.113.5", "checked_at": at,
              "paths": {"reality": False}, "blocked_by": "ip"}
        c2 = {"server": "www.example.org", "address": "203.0.113.6", "checked_at": at, "paths": {"reality": True}}
        burnt, say = judge(net, {"r1": relay, "r2": other, "c1": c1, "c2": c2}, health)
    assert burnt == {"r1"} and "its address is blocked" in say[0], say
    assert "cause" not in health["r2"]


def test_a_burst_freeze_is_a_cause_and_takes_reality_alone_off():
    net = loads('''
[[group]]
name = "g"
[[server]]
name = "a"
[[relay]]
name = "r1"
[[canary]]
name = "c1"
watches = "r1"
''')
    relay = {"entry_host": "203.0.113.5", "site": "www.example.net", "public_key": "P", "short_id": "S", "encryption": "E"}
    health: dict = {}
    c1 = {"server": "www.example.net", "address": "203.0.113.5", "checked_at": 1,
          "paths": {"reality": False, "xhttp": True}, "burst": True, "blocked_by": "burst"}
    burnt, _ = judge(net, {"r1": relay, "c1": c1}, health)
    assert burnt == set() and health["r1"]["cause"] == "burst" and health["r1"]["paths"] == {"reality": 1, "xhttp": 0}
    assert "page opens several connections" in CAUSES["burst"]


def test_a_certificate_running_out_is_said_and_one_unknown_is_not():
    from dotdash_manager.core.health import CERT_DAYS, certs

    net = loads(ROSTER)
    server = {"domain": "s.example.net", "https_port": 443, "public_key": "P", "encryption": "E", "cert_days": 3}
    facts = {"s": server, "r1": {**R1, "cert_days": -2}, "r2": {**R2, "cert_days": CERT_DAYS}}
    check = ": renewal is failing, check its ACME (for acme-dns, that it runs and answers)"
    assert certs(net, facts) == [f"certificate: server s: its site's certificate runs out in 3 day(s){check}",
                                 f"certificate: relay r1: its site's certificate ran out 2 day(s) ago{check}"]
    assert certs(net, {"s": {**server, "cert_days": None}, "r1": R1}) == []


TWO = """
[[group]]
name = "a"
[[group]]
name = "b"
[[server]]
name = "a1"
group = "a"
[[server]]
name = "b1"
group = "b"
[[relay]]
name = "r1"
[[relay]]
name = "r2"
[[canary]]
name = "c1"
watches = ["r1", "b1"]
[[canary]]
name = "c2"
watches = "r2"
"""
B1 = {"domain": "b1.example.net", "https_port": 443, "public_key": "K", "encryption": "E"}
LIVE = {"groups": {"a": {"state": "live"}, "b": {"state": "live"}}}


def targets(at: int, **got: dict) -> dict:
    """A canary's facts of 0.24: a reading per target key, of the paths given."""
    of = {"r1": (R1["site"], R1["entry_host"]), "r2": (R2["site"], R2["entry_host"]), "b1": (B1["domain"],) * 2}
    return {"checked_at": at, "internet": True, "direct_ms": 40, "targets": {
        key: dict(zip(("server", "address"), of[key.split("@")[0]]), paths=paths) for key, paths in got.items()}}


def test_a_relay_is_judged_from_every_reading_of_it_in_every_group():
    """One canary checks r1 in a and in b, and b1 in b: r1 burns only when
    every reading of it fails, and one group through while the other fails,
    though the relay says it reaches both, is said, not held against it."""
    from dotdash_manager.core.health import readings

    net, health = loads(TWO), {}
    up, down = {"reality": True, "xhttp": True}, {"reality": False, "xhttp": False}
    facts = lambda at, a, b: {"r1": {**R1, **LIVE}, "r2": {**R2, **LIVE}, "b1": B1,
                              "c1": targets(at, **{"r1@a": a, "r1@b": b, "b1@b": up}), "c2": targets(at, **{"r2@a": up})}
    assert [key for _, key, _ in readings(net, facts(1, up, up))] == ["r1@a", "r1@b", "b1@b", "r2@a"]
    assert readings(net, facts(1, up, up))[0][2]["direct_ms"] == 40, "the canary-wide fields beside each reading"
    for at in range(1, BURN_AFTER + 1):
        burnt, say = judge(net, facts(at, up, down), health)
    assert burnt == set() and health["r1"]["paths"] == {"reality": 0, "xhttp": 0}
    assert ("leg: relay r1: gets its canaries through in a but not in b, though its own facts don't say it reaches no "
            "server there: its leg to those servers is likely down; reported only") in say
    assert health["b1"]["fails"] == 0 and "r2" in health
    for at in range(BURN_AFTER + 1, 2 * BURN_AFTER + 1):
        burnt, say = judge(net, facts(at, down, down), health)
    assert burnt == {"r1"} and not any(line.startswith("leg:") for line in say)


def test_a_reading_through_a_group_the_relay_reaches_no_server_of_says_nothing_of_the_relay():
    """a's server is down, and r1 says so: its canaries' readings through a
    fail and those through b get through. r1 is neither burnt nor loses a
    path for it; what is said names a."""
    net, health = loads(TWO), {}
    r1 = {**R1, "groups": {"a": {"state": "down"}, "b": {"state": "live"}}}
    for at in range(1, BURN_AFTER + 2):
        facts = {"r1": r1, "r2": {**R2, **LIVE}, "b1": B1, "c2": targets(at, **{"r2@a": {"reality": True}}),
                 "c1": targets(at, **{"r1@a": {"reality": False, "xhttp": False}, "r1@b": {"reality": True}})}
        burnt, say = judge(net, facts, health)
        off, _ = blocked(net, facts, health, burnt)
    # xhttp, failing through a alone, is no path of r1's found off.
    assert burnt == set() and health["r1"]["paths"] == {"reality": 0} and off == {}
    assert ("leg: relay r1: reaches no server of a (its own facts say so): its canaries' readings there are not held "
            "against it") in say and not any("through in" in line for line in say)
    # Every reading through a group it reaches no server of: not judged at all.
    facts["c1"] = targets(BURN_AFTER + 2, **{"r1@a": {"reality": False}})
    judge(net, facts, health)
    assert health["r1"]["at"] == BURN_AFTER + 1


def test_a_probes_reading_counts_once_by_its_measured_at_and_one_not_read_not_at_all():
    """From 0.25 a canary's facts give the probe's latest reading of each
    target, measured_at when it began: read before every publish, the same
    reading read again is one, and a target not read yet (measured_at null,
    cleaned away, and paths {}) counts neither way."""
    net, health = loads(ROSTER), {}

    def run_at(at: int, r1: dict):
        facts = {"r1": R1, "r2": R2, "c1": targets(at, **{"r1@g": {}}), "c2": targets(at, **{"r2@g": {"reality": True}})}
        facts["c1"]["targets"]["r1@g"].update(r1)
        return judge(net, facts, health)[0]

    for at in range(100, 100 + 5 * 60, 60):
        run_at(at, {"measured_at": 90, "paths": {"reality": False}})
    assert health["r1"]["fails"] == 1 and health["r1"]["at"] == 90
    for at in range(400, 400 + 5 * 60, 60):
        run_at(at, {"paths": {}})
    assert health["r1"]["fails"] == 1 and health["r1"]["at"] == 90
    for n in range(1, BURN_AFTER):
        burnt = run_at(700 + 60 * n, {"measured_at": 690 + 60 * n, "paths": {"reality": False}})
    assert burnt == {"r1"} and health["r1"]["fails"] == BURN_AFTER


def test_a_cdn_only_relay_keeps_its_record_while_its_canary_has_not_read_it():
    """A canary's probe starts empty, and its facts give each target not read
    until its first round: a burnt cdn-only relay stays burnt meanwhile, where
    a canary that checks none of its CDNs drops it from judging."""
    net, health = loads(ROSTER), {"r1": {"fails": BURN_AFTER, "at": 1}}
    facts = {"r1": {**R1, "cdn_only": True}, "r2": R2, "c1": targets(5, **{"r1@g": {}}),
             "c2": targets(5, **{"r2@g": {"reality": True}})}
    facts["c1"]["targets"]["r1@g"]["cdn"] = {}
    assert judge(net, facts, health)[0] == {"r1"} and health["r1"] == {"fails": BURN_AFTER, "at": 1}


def test_a_canary_from_before_targets_is_one_reading_of_its_first_target_in_its_old_group():
    """Facts of one reading at their top, as before 0.24: of the first machine
    it watches, in the group it was a device of, guarded as any reading."""
    from dotdash_manager.core.health import readings

    net, health = loads(TWO), {}
    old = lambda at, up: {"server": R1["site"], "address": R1["entry_host"], "checked_at": at, "internet": True,
                          "paths": {"reality": up}}
    assert [(c, key) for c, key, _ in readings(net, {"c1": old(1, True)})] == [("c1", "r1@a")]
    for at in range(1, BURN_AFTER + 1):
        burnt, _ = judge(net, {"r1": R1, "r2": R2, "c1": old(at, False)}, health)
    assert burnt == {"r1"}, "a relay whose facts carry no groups can't say, and its readings count"
    health = {}
    for at in range(1, BURN_AFTER + 1):
        burnt, say = judge(net, {"r1": {**R1, "groups": {"a": {"state": "refused"}}}, "r2": R2, "c1": old(at, False)}, health)
    assert burnt == set() and "r1" not in health and any(line.startswith("leg: relay r1: reaches no server of a") for line in say)


POOLED = """
pools = { mobile = ["phone"], home = ["laptop"] }
[[group]]
name = "g"
devices = ["phone", "laptop", "tablet"]
[[server]]
name = "s"
[[relay]]
name = "r1"
[[relay]]
name = "r2"
[[relay]]
name = "r3"
spare = true
[[canary]]
name = "cm"
watches = ["r1", "r2"]
pools = ["mobile"]
[[canary]]
name = "ch"
watches = ["r1", "r2"]
"""
NO_SPARE = POOLED.replace('[[relay]]\nname = "r3"\nspare = true\n', '')


def sees(pools: str, device: str, host: str) -> bool:
    """client-config's sees: a device in a pool gets its pools' hosts and
    those in none; one in no pool gets them all."""
    lines = [line.split()[1:] for line in pools.splitlines()]
    mine = [ms for ms in lines if device in ms]
    return not mine or any(host in ms for ms in mine) or not any(host in ms for ms in lines)


def pooled_run(net, health, at, mobile: dict, home: dict):
    """cm, the mobile pool's canary, and ch, every device's, each reading r1
    and r2 (up or not, by name); then every verdict as apply.verdicts makes
    them, and the server's parameters."""
    from dotdash_manager.core.health import pooled

    st = state.fill(net)
    got = lambda ups: {"checked_at": at, "internet": True, "targets": {
        f"{r}@g": {"server": f["site"], "address": f["entry_host"], "paths": {"reality": ups.get(r, False)}}
        for r, f in (("r1", R1), ("r2", R2))}}
    facts = {"r1": R1, "r2": R2, "r3": R3, "cm": got(mobile), "ch": got(home),
             "s": {"domain": "s.example.net", "https_port": 443, "encryption": "E",
                   "public_key": state.public_key(st["keys"]["g"]["reality_key"])}}
    burnt, said = judge(net, facts, health)
    hidden, more = pooled(net, facts, health, burnt)
    held, stands, most = spares(net, facts, health, burnt, hidden)
    params = render(net, st, facts, burnt | held, None, stands, hidden=hidden)[0]["s"]["parameters"]
    return burnt, hidden, stands, said + more + most, params


def test_a_relay_burnt_for_one_pool_leaves_its_devices_alone():
    net, health = loads(NO_SPARE), {}
    for at in range(1, BURN_AFTER + 1):
        burnt, hidden, stands, say, params = pooled_run(net, health, at, {"r2": True}, {"r1": True, "r2": True})
    assert burnt == set() and hidden == {"r1": ["mobile"]} and stands == {}
    assert health["r1"]["fails"] == 0 and health["r1"]["pools"] == {"mobile": {"fails": BURN_AFTER, "at": BURN_AFTER}}
    assert ("burnt: relay r1, for pool mobile: the canaries speaking for mobile got through none of its paths in 3 "
            "readings; devices in mobile stop getting it, until a canary of mobile gets through again") in say
    # In no pool before, every device got it: now home's and held's hold it, so mobile's alone don't.
    assert params["pools"] == "mobile phone\nhome laptop 203.0.113.5 c.example.net\nheld 203.0.113.5 c.example.net"
    assert not sees(params["pools"], "phone", "203.0.113.5") and sees(params["pools"], "phone", "203.0.113.6")
    assert sees(params["pools"], "laptop", "203.0.113.5") and sees(params["pools"], "tablet", "203.0.113.5")
    # Its paths stay on: the other pools' devices use them.
    assert "relay_flags" not in params
    # Listed in mobile alone before, it leaves mobile, and held keeps it in a pool, so home's devices still don't get it.
    listed = loads(NO_SPARE.replace('mobile = ["phone"]', 'mobile = ["phone", "203.0.113.5"]'))
    *_, params = pooled_run(listed, health, BURN_AFTER + 1, {"r2": True}, {"r1": True, "r2": True})
    assert params["pools"] == "mobile phone\nhome laptop c.example.net\nheld 203.0.113.5 c.example.net"
    assert [sees(params["pools"], d, "203.0.113.5") for d in ("phone", "laptop", "tablet")] == [False, False, True]
    # A canary of mobile through again, and it is back.
    burnt, hidden, _, _, params = pooled_run(net, health, BURN_AFTER + 2, {"r1": True}, {"r1": True})
    assert hidden == {} and health["r1"]["pools"]["mobile"]["fails"] == 0 and params["pools"] == "mobile phone\nhome laptop"


def test_every_relay_a_pool_gets_burnt_for_it_at_once_is_kept():
    net, health = loads(NO_SPARE), {}
    for at in range(1, BURN_AFTER + 1):
        burnt, hidden, _, say, params = pooled_run(net, health, at, {}, {"r1": True, "r2": True})
    assert burnt == set() and hidden == {} and params["pools"] == "mobile phone\nhome laptop"
    assert ("burnt: every relay mobile's devices get (r1, r2), for pool mobile, at once; all kept, check the network "
            "of mobile's canaries") in say
    # The only one its devices get, as of the only relay.
    one = loads(NO_SPARE.replace('mobile = ["phone"]', 'mobile = ["phone", "203.0.113.5"], other = ["203.0.113.6"]'))
    _, hidden, _, say, _ = pooled_run(one, health, BURN_AFTER + 1, {}, {"r1": True, "r2": True})
    assert hidden == {} and any(line.startswith("burnt: relay r1, the only one mobile's devices get, for pool mobile: "
                                                "kept, as leaving it out gains them nothing") for line in say)


def test_a_spare_stands_in_for_a_relay_burnt_for_one_pool_in_that_pool_alone():
    net, health = loads(POOLED), {}
    for at in range(1, BURN_AFTER + 1):
        burnt, hidden, stands, say, params = pooled_run(net, health, at, {"r2": True}, {"r1": True, "r2": True})
    assert hidden == {"r1": ["mobile"]} and stands == {"r3": "r1"}
    assert any(line.startswith("spare: r3 stands in for relay r1, for pool mobile: its devices get r3") for line in say)
    # Its paths on, its host in mobile: listed there, home's devices don't get it, those in no pool do.
    assert "relay_flags" not in params
    assert params["pools"] == ("mobile phone 203.0.113.7\nhome laptop 203.0.113.5 c.example.net\n"
                               "held 203.0.113.5 c.example.net")
    assert [sees(params["pools"], d, "203.0.113.7") for d in ("phone", "laptop", "tablet")] == [True, False, True]


def test_burnt_for_every_canary_wins_over_a_pools_and_canaries_without_pools_judge_as_before():
    net, health = loads(POOLED), {}
    for at in range(1, BURN_AFTER + 1):
        burnt, hidden, stands, say, params = pooled_run(net, health, at, {"r2": True}, {"r2": True})
    assert burnt == {"r1"} and hidden == {} and stands == {"r3": "r1"}
    assert health["r1"]["pools"]["mobile"]["fails"] == BURN_AFTER, "counted all the same"
    assert params["relay_flags"] == f"r1 off={EVERY}"
    assert params["pools"] == "mobile phone\nhome laptop" and not any("for pool" in line for line in say)


def test_a_pool_no_canary_speaks_for_any_more_drops_its_counters():
    net, health = loads(POOLED), {}
    pooled_run(net, health, 1, {"r2": True}, {"r1": True, "r2": True})
    assert "mobile" in health["r1"]["pools"]
    gone = loads(POOLED.replace('pools = { mobile = ["phone"], home = ["laptop"] }', 'pools = { home = ["laptop"] }')
                 .replace('pools = ["mobile"]\n', ''))
    pooled_run(gone, health, 2, {"r2": True}, {"r1": True, "r2": True})
    assert "pools" not in health["r1"] and health["r1"]["fails"] == 0


def test_a_server_mid_update_keeps_its_place_so_no_relay_is_sent_a_document_for_it():
    net = loads(ROSTER)
    row = {"age": "1m0s ago", "stale": False, "services": None, "running": None, "problem": "cannot count its services",
           "published_at": "2026-11-26T10:00:00Z",
           "operation": {"kind": "update", "outcome": "running", "at": "2026-11-26T09:56:00Z"}}
    assert failing(net, {}, {"s": row}) == set(), "4 min into an update"
    assert failing(net, {}, {"s": row}, ceiling=180) == {"s"}, "past the ceiling set"
    assert failing(net, {}, {"s": {**row, "stale": True}}) == {"s"}, "a stale row whatever it was doing"
    failed = {**row, "operation": {**row["operation"], "outcome": "failed"}}
    assert failing(net, {}, {"s": failed}) == {"s"}
    assert failing(net, {"s": {"fails": BURN_AFTER}}, {"s": row}) == {"s"}, "burnt by its canaries all the same"
