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
    assert net.clients_of("b") == [("tv", "tv@b"), ("canary-c", "canary-c")], "a canary is a device of its relay's first group with a server"
    net = loads(HEAD + '[[group]]\nname = "a"\n[[group]]\nname = "b"\n[[server]]\nname = "s"\ngroup = "b"\n'
                '[[relay]]\nname = "r1"\n[[canary]]\nname = "c"\nwatches = "r1"\n')
    assert net.group_of(net.canary[0]) == "b"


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
