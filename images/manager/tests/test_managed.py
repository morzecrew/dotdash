"""Every name a document can carry is one its bundle lets a document manage:
morzer refuses a whole document naming any other, so the machine takes no
change at all."""

from pathlib import Path

from dotdash_manager.core import keys as state
from dotdash_manager.core import rotate
from dotdash_manager.core.render import render
from dotdash_manager.core.roster import loads

BUNDLES = Path(__file__).resolve().parents[3] / "bundles"
ROSTER = """
subscription = true
direct = false
subscription_refresh = 12
desktops = ["laptop"]
cdn_extra = { "edge.example.net" = { uplinkHTTPMethod = "GET" } }
pools = { p = ["phone", "203.0.113.5"] }
[[group]]
name = "a"
devices = ["phone", "laptop"]
[[group]]
name = "b"
devices = ["tablet"]
[[server]]
name = "a"
group = "a"
cdn_hosts = ["cdn.example.net"]
[[server]]
name = "b"
group = "b"
[[relay]]
name = "r1"
link_name = "edge"
standby = true
[[relay]]
name = "r2"
via = ["r1"]
via_link = "xhttp"
server_link = "xhttp-reality"
tunnel_group = "b"
[[relay]]
name = "r3"
groups = ["a"]
[[canary]]
name = "c1"
watches = "a"
[[canary]]
name = "c2"
watches = "r1"
[[client]]
name = "home"
device = "phone"
[cdns.cdn_0000000e]
kind = "site"
of = "r1"
hosts = [{host = "c.example.net"}]
[cdns.cdn_0000000d]
kind = "door"
of = "r1"
hosts = [{host = "o.example.org"}]
edges = ["192.0.2.0/24"]
"""
RELAY = {"entry_host": "203.0.113.5", "site": "r1.example.net", "public_key": "P", "short_id": "S", "encryption": "E",
         "own_site": {"xhttp_path": "x"}, "kcp": {"port": 8447, "header": "dtls", "seed": "K"}, "hysteria2": {"port": 443},
         "cdn_hosts": ["c.example.net"], "cdn_path": "y", "origin_host": "o.example.org", "name": "r1",
         "nonce": "0123456789abcdef"}


def managed(kind: str) -> dict[str, set[str]]:
    """The managed lists of the bundle's manifest, each one flow sequence."""
    block = (BUNDLES / kind / "manifest.yaml").read_text().split("\nmanaged:\n", 1)[1]
    out = {}
    for line in block.splitlines():
        if not line.startswith("  "):
            break
        key, _, names = line.strip().partition(":")
        out[key] = {n.strip() for n in names.strip().strip("[]").split(",") if n.strip()}
    return out


def test_every_name_a_document_carries_is_managed_by_its_bundle():
    net = loads(ROSTER)
    st = {**state.fill(net), "split": ["a"]}
    server = lambda g: {"domain": f"{g}.example.net", "https_port": 443, "public_key": state.public_key(st["keys"][g]["reality_key"]),
                        "encryption": "E", "xhttp_reality_port": 8443, "kcp": {"port": 8447, "header": "dtls", "open": "quic"},
                        "hysteria2_port": 443}
    facts = {"a": server("a"), "b": server("b"), "r1": RELAY, "r2": {**RELAY, "entry_host": "203.0.113.6", "name": "r2"},
             "r3": {**RELAY, "entry_host": "203.0.113.7", "name": "r3"}}
    docs = []
    for phase in "next", "done":
        st["rotation"] = {"phase": phase, "since": 0,
                          "second": {g: {k: st["keys"][g][k] for k in rotate.KEYS} for g in ("a", "b")}}
        # r1 renamed in its links: its name goes to it on a release that
        # manages name (named), and on an older one, nothing it would refuse;
        # likewise the servers' cdn_names, on 0.28 and later (cdn_named), and
        # r1's cdn_hosts and http_origin_from from its CDNs (relay_cdns), and
        # on 0.29 its http_origin_host and cdn_only (relay_fronts).
        docs += [render(net, st, facts, burnt={"r3"}, off={"r1": {"xhttp"}}, split={"a", "r1"})[0],
                 render(net, st, facts, named={"r1"}, cdn_named={s.name for s in net.server}, relay_cdns={"r1"},
                        relay_fronts={"r1"})[0],
                 render(net, st, {})[0]]
    sent = set()
    for rendered in docs:
        for name, doc in rendered.items():
            kind = net.find(name).kind
            for section in "parameters", "secrets":
                sent |= {(kind, section, n) for n in [*doc.get(section, {}), *doc.get("unset", {}).get(section, [])]}
    # Each kind's every section is exercised, so a name added to render shows here.
    assert {(k, s) for k, s, _ in sent} >= {("server", "parameters"), ("server", "secrets"), ("relay", "parameters"),
                                            ("relay", "secrets"), ("canary", "secrets"),
                                            ("client", "secrets")}
    unmanaged = sorted((k, s, n) for k, s, n in sent if n not in managed(k).get(s, set()))
    assert unmanaged == [], f"a machine refuses a document naming these, which its manifest's managed lacks: {unmanaged}"
    # And every name the gateway documents carry is exercised, so dropping one shows here.
    assert {n for k, _, n in sent if k == "relay"} == {"ipv6", "server_link", "via_link", "via_fingerprint", "tunnel_group",
                                                      "servers", "via", "name", "cdn_hosts", "http_origin_from",
                                                      "http_origin_host", "cdn_only"}
    assert {"name", "relays", "relay_flags", "relay_seed", "subscription_refresh", "cdn_names"} <= {
        n for k, _, n in sent if k == "server"}
