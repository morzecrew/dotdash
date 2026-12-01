import pytest

from dotdash_manager import Refused
from dotdash_manager.core.roster import loads

HEAD = ''


G = '[[group]]\nname = "g"\n'


def test_a_minimal_roster_loads():
    net = loads(HEAD + G + 'devices = ["phone"]\n[[server]]\nname = "a"\nid = "inst_A"\nkey = "RWa"\n')
    assert [m.name for m in net.machines] == ["a"] and net.server[0].joined and net.direct is None
    assert net.group_of(net.server[0]) == "g" and net.devices == ["phone@g"]
    assert net.clients_of("g") == [("phone", "phone@g")]


def test_groups_their_servers_and_the_relays_serving_them():
    net = loads(HEAD + '[[group]]\nname = "a"\ndevices = ["phone"]\n[[group]]\nname = "b"\ndevices = ["tv"]\n'
                '[[server]]\nname = "s"\ngroup = "b"\n[[relay]]\nname = "r1"\n[[relay]]\nname = "r2"\ngroups = ["b"]\n'
                '[[canary]]\nname = "c"\nwatches = "r2"\n')
    assert net.group_of("tv@b") == "b" and [s.name for s in net.servers_of("b")] == ["s"] and net.servers_of("a") == []
    assert net.groups_of(net.find("r1")) == ["a", "b"] and net.groups_of(net.find("r2")) == ["b"]
    assert net.clients_of("b") == [("tv", "tv@b"), ("canary-c", "canary-c@b")], "a canary is a device of its relay's group"
    net = loads(HEAD + '[[group]]\nname = "a"\n[[group]]\nname = "b"\n[[server]]\nname = "s"\ngroup = "b"\n'
                '[[relay]]\nname = "r1"\n[[canary]]\nname = "c"\nwatches = "r1"\n')
    assert net.targets_of(net.canary[0]) == [("r1", "b")], "not in a group with no server, which would carry it nowhere"
    assert net.clients_of("a") == []


def test_a_canary_checks_each_server_in_its_group_and_each_relay_in_every_group_it_serves_with_a_server():
    """Watching a list, or a bare name as before 0.24; a device of each group
    it checks a machine in, by an id of its own there."""
    roster = ('[[group]]\nname = "a"\n[[group]]\nname = "b"\n[[group]]\nname = "c"\n[[server]]\nname = "a1"\ngroup = "a"\n'
              '[[server]]\nname = "b1"\ngroup = "b"\n[[relay]]\nname = "r1"\n[[relay]]\nname = "r2"\ngroups = ["b"]\n'
              '[[canary]]\nname = "k"\n')
    net = loads(roster + 'watches = ["r1", "b1", "r2"]\n')
    assert net.canary[0].watches == ["r1", "b1", "r2"]
    assert net.targets_of(net.canary[0]) == [("r1", "a"), ("r1", "b"), ("b1", "b"), ("r2", "b")]
    assert net.clients_of("a") == [("canary-k", "canary-k@a")] and net.clients_of("c") == []
    assert net.clients_of("b") == [("canary-k", "canary-k@b")], "once in its group's vless_clients, however many it checks there"
    assert loads(roster + 'watches = "b1"\n').canary[0].watches == ["b1"]
    with pytest.raises(Refused, match="watches 'k', which is no server or relay here"):
        loads(roster + 'watches = ["r1", "k"]\n')
    with pytest.raises(Refused, match="watches r1 twice"):
        loads(roster + 'watches = ["r1", "b1", "r1"]\n')
    with pytest.raises(Refused, match="watches"):
        loads(roster + 'watches = []\n')


def test_a_relays_tunnel_group_is_a_list_and_one_name_from_before_is_one_of_them():
    two = '[[group]]\nname = "a"\n[[group]]\nname = "b"\n[[relay]]\nname = "r"\n'
    assert loads(HEAD + two + 'tunnel_group = ["b", "a"]').relay[0].tunnel_group == ["b", "a"]
    assert loads(HEAD + two + 'tunnel_group = "b"').relay[0].tunnel_group == ["b"]
    assert loads(HEAD + two + 'tunnel_group = ""').relay[0].tunnel_group is None


def test_two_groups_may_each_have_a_device_of_one_name():
    """Each is its own device, <name>@<group>; a bare name stands for the one
    group holding it, as rosters before 0.23 wrote it."""
    net = loads('subscription = true\ndesktops = ["phone@h", "tv"]\npools = { p = ["phone@g", "tv", "r.example.net"] }\n'
                '[[group]]\nname = "g"\ndevices = ["phone", "tv"]\n[[group]]\nname = "h"\ndevices = ["phone"]\n'
                '[[client]]\nname = "home"\ndevice = "phone@h"\n')
    assert net.devices == ["phone@g", "tv@g", "phone@h"] and net.desktops == ["phone@h", "tv@g"]
    assert net.pools == {"p": ["phone@g", "tv@g", "r.example.net"]} and net.group_of(net.client[0].device) == "h"


@pytest.mark.parametrize(
    "bad",
    [
        'direct = "no"',  # not coerced to false
        'subscription = "yes"',
        'ipv6 = "maybe"',
        G + 'devices = ["relay-x"]',
        G + 'devices = ["phone", "phone"]',
        # A name two groups hold: which one's?
        'subscription = true\n' + G + 'devices = ["phone"]\n[[group]]\nname = "h"\ndevices = ["phone"]\n'
        '[[client]]\nname = "home"\ndevice = "phone"',
        G + 'devices = ["phone"]\ndesktops = ["phone@h"]',
        G + 'devices = ["phone"]\npools = { a = ["phone@g@h"] }',
        G + '[[group]]\nname = "g"',
        '[[group]]\nname = "a-b"',  # a dash would read as a tag prefix on a relay
        '[[group]]\nname = "1a"',
        G + '[[canary]]\nname = "c"\nwatches = "nobody"',
        # Speaking for a pool there isn't, or for held, the manager's own.
        G + '[[relay]]\nname = "r"\n[[canary]]\nname = "c"\nwatches = "r"\npools = ["mobile"]',
        'pools = { held = ["phone"] }\n' + G + 'devices = ["phone"]\n[[relay]]\nname = "r"\n'
        '[[canary]]\nname = "c"\nwatches = "r"\npools = ["held"]',
        G + '[[server]]\nname = "Big"',
        G + '[[server]]\nname = "a"\n[[relay]]\nname = "a"',
        G + '[[server]]\nname = "a"\nid = "nope"',
        G + '[[server]]\nname = "a"\ncdn_host = ["x"]',  # a mistyped field
        G + 'devices = ["phone"]\n[[client]]\nname = "home"\ndevice = "phone"',  # no subscription
        'pools = { a = ["laptop", "a b"] }',
        G + '[[server]]\nname = "a"\nid = "inst_A"\n[[relay]]\nname = "r1"\nid = "inst_A"',  # one installation, two machines
        '[[server]]\nname = "a"',  # no group to be in
        G + '[[group]]\nname = "h"\n[[server]]\nname = "a"',  # two: which?
        G + '[[server]]\nname = "a"\ngroup = "h"',
        '[[relay]]\nname = "r"',  # nothing to serve
        G + '[[relay]]\nname = "r"\ngroups = []',
        G + '[[relay]]\nname = "r"\ngroups = ["h"]',
        G + '[[relay]]\nname = "r"\ntunnel_group = "h"',
        G + '[[relay]]\nname = "r"\ntunnel_group = ["g", "h"]',
        G + '[[relay]]\nname = "r"\ntunnel_group = ["g", "g"]',
        G + '[[relay]]\nname = "r"\nserver_link = "xhttp"',
        G + '[[relay]]\nname = "abcdefghijklmnopqrstuvwxy"',  # past the relay's 24
        G + '[[relay]]\nname = "r"\noff = ["quic"]',  # no path relay_flags' off= takes
        G + '[[relay]]\nname = "r"\noff = ["cdn:"]',
        G + '[[relay]]\nname = "r"\nipv6 = "maybe"',
        G + '[[relay]]\nname = "x"\nvia = ["nobody"]',
        G + '[[relay]]\nname = "x"\nvia = ["x"]',
        G + '[[relay]]\nname = "x"\nvia = ["y"]\n[[relay]]\nname = "y"\nvia = ["z"]\n[[relay]]\nname = "z"\nvia = ["x"]',
        # x carries g's devices through y, which doesn't serve g.
        G + '[[group]]\nname = "h"\n[[relay]]\nname = "x"\nvia = ["y"]\n[[relay]]\nname = "y"\ngroups = ["h"]',
        "not toml",
    ],
)
def test_refused(bad):
    with pytest.raises(Refused):
        loads(HEAD + bad)


def test_the_refusal_says_where():
    with pytest.raises(Refused, match=r"server\.0\.name: not 1 to 32 lowercase letters"):
        loads(HEAD + G + '[[server]]\nname = "Big"', "net.toml")
