"""Where a path's time goes: one canary's reading of one path through a
target, split by the legs it crossed, from what each machine reports.

latency_ms is one round trip through the whole path, on a connection the
canary kept open (0.29 and later); first_ms its first fetch, on a new one,
about three round trips: the tunnel's setup, the site's TLS and the request,
so setup is first less two round trips. Through a relay the round trip is the
canary's way to the relay (hop), the relay's leg to the server that carried
it and the server's upstreams line to the site (its gate's probe, on a new
connection: plain HTTP from 0.29, one round trip); straight to a server there
is no leg. The canary's hop_ms, its TCP connect to the target's own address,
measures the hop where it reports it. The leg is always what the hop and the
line leave: the relay's own figure for it (GroupLink.ms, fetch here) is its
device list fetched on a new connection, several round trips, so never a
part. Without the hop, the hop is the way to the server through the relay,
what the line leaves. A figure missing, or not comparable, is never guessed:
the round trip stays whole, and why says what is missing; so too where the
measured parts, read minutes apart, add up to more than it (apart). Every latency path enters at the target's address: a CDN's
reading has no latency, so its edge never stands in for the hop here."""

from typing import Literal

from pydantic import BaseModel

How = Literal["measured", "derived"]
# Why a round trip is not split: no server known to have carried it, a server
# before 0.29 (its upstream delay over HTTPS, two round trips), one whose facts
# carry no upstream line, its line down, or a canary before 0.29 (its
# latency_ms the first fetch, first_ms absent), or its measured parts adding
# up to more than it (apart).
Why = Literal["no_server", "server_old", "no_line", "line_down", "canary_old", "apart"]
# What stands out: setup at least SETUP round trips, or one part at least half the round trip.
Stands = Literal["setup", "upstream", "entry", "leg"]
SETUP = 3


class Part(BaseModel):
    ms: int
    how: How = "measured"


class Breakdown(BaseModel):
    latency: int
    first: int | None = None
    direct: int | None = None
    setup: int | None = None
    # The server that carried it: through a relay, the group's server the
    # relay reports it picks (reported), the group's only one (only), else its
    # fastest live leg (assumed); straight to a server, that one.
    server: str | None = None
    carried: Literal["reported", "only", "assumed"] | None = None
    # That server's upstreams line, by its tag (upstream-0, upstream-b1),
    # sure where its only line or its upstream_mode's pick, else assumed by
    # failover, the default; None under balance, any line per connection,
    # its upstream then their mean, range their lowest and highest.
    line: str | None = None
    line_sure: bool = True
    line_range: tuple[int, int] | None = None
    https: bool = False
    # The relay's own time to that server, its device list fetched through
    # the leg on a new connection (the figure on its line in Topology).
    fetch: int | None = None
    # To the entry, the relay's leg (None straight to a server), the line's
    # delay: each measured or derived; None where missing. Through a relay
    # whose leg is missing, hop is the way to the server, through the relay.
    hop: Part | None = None
    leg: Part | None = None
    upstream: Part | None = None
    why: list[Why] = []
    stands: list[Stands] = []


def _ms(v) -> int | None:
    return v if type(v) is int and v >= 0 else None


def _dict(v) -> dict:
    return v if isinstance(v, dict) else {}


def carried(state: dict, servers: dict[str, dict]) -> tuple[str | None, str | None, int | None]:
    """The server a relay's group state (its facts' groups[group]) carries
    to, of servers (name: facts), how that is known, and the relay's leg to
    it: picked where the relay reports it, the group's only server, else the
    fastest of those it reports live (or reports at all)."""
    by_host = {f["domain"]: n for n, f in servers.items() if isinstance(f.get("domain"), str)}
    ms = {h: v for h, v in _dict(state.get("ms")).items() if _ms(v) is not None}
    told = _dict(state.get("servers"))
    reported = [h for h in told if h in by_host]
    live = [h for h in reported if told[h] is True] or reported
    if state.get("picked") in by_host:
        host, how = state["picked"], "reported"
    elif len(by_host) == 1:
        host, how = next(iter(by_host)), "only"
    elif live:
        host, how = min(live, key=lambda h: ms.get(h, 1 << 30)), "assumed"
    else:
        return None, None, None
    return by_host[host], how, ms.get(host)


def line(f: dict) -> tuple[str | None, bool, tuple[int, int] | None, int | None] | None:
    """The upstreams line a server's facts say carries its IPv4 traffic, by
    its gate's upstream_mode (gate.json.tmpl) and the observatory: whether
    that is sure, the range under balance, and its delay (None while down);
    None without a line. Facts that don't say the mode get failover's pick,
    the default, assumed."""
    # ponytail: IPv4 lines alone; ipv6=separate's ipv6-* lines carry what the
    # canary fetches over IPv6, which no reading tells.
    ups = {t: u for t, u in _dict(f.get("upstreams")).items() if t.startswith("upstream-") and isinstance(u, dict)}
    if not ups:
        return None
    delay = {t: u["delay_ms"] for t, u in ups.items() if u.get("alive") is True and _ms(u.get("delay_ms")) is not None}
    mode = f.get("upstream_mode")
    if len(ups) == 1:
        tag, sure = next(iter(ups)), True
    elif mode == "balance" and delay:
        return None, False, (min(delay.values()), max(delay.values())), round(sum(delay.values()) / len(delay))
    elif mode == "fastest":
        tag, sure = min(delay, key=delay.__getitem__, default="upstream-0"), True
    else:
        backups = {t: d for t, d in delay.items() if t != "upstream-0"}
        tag = "upstream-0" if "upstream-0" in delay or not backups else min(backups, key=backups.__getitem__)
        sure = mode == "failover"
    return tag, sure, None, delay.get(tag)


def split(reading: dict, path: str, servers: dict[str, tuple[dict, bool]], relay: dict | None = None) -> Breakdown:
    """One reading (a canary's of a target, health.readings) of path, which
    must carry its latency, split: servers, the target's group's by name with
    their facts and whether they time their lines over plain HTTP (0.29 and
    later); relay, a relay target's state for the group (its facts'
    groups[group], {} where they lack it), None straight to a server."""
    latency = reading["latency_ms"][path]
    first = _ms(_dict(reading.get("first_ms")).get(path))
    b = Breakdown(latency=latency, first=first, direct=_ms(reading.get("direct_ms")),
                  setup=None if first is None else max(0, first - 2 * latency))
    why: list[Why] = []
    if relay is None:
        b.server = next(iter(servers), None)
    else:
        b.server, b.carried, b.fetch = carried(relay, {n: f for n, (f, _) in servers.items()})
    if b.server is None:
        why.append("no_server")
    else:
        f, plain = servers[b.server]
        b.https = not plain
        why += [] if plain else ["server_old"]
        got = line(f)
        if got is None:
            why.append("no_line")
        else:
            b.line, b.line_sure, b.line_range, up = got
            if up is None:
                why.append("line_down")
            else:
                b.upstream = Part(ms=up)
    if first is None:
        why.append("canary_old")
    if (hop := _ms(reading.get("hop_ms"))) is not None:
        b.hop = Part(ms=hop)
    b.why = why
    if b.setup is not None and b.setup >= SETUP * latency:
        b.stands.append("setup")
    if why:
        return b
    up = b.upstream.ms
    if (b.hop.ms if b.hop else 0) + up > latency:
        # Read minutes apart, the measured parts add up to more than the round
        # trip: nothing is left to derive, so it stays whole.
        b.why = ["apart"]
        return b
    if b.hop is None:
        b.hop = Part(ms=latency - up, how="derived")
    elif relay is not None:
        b.leg = Part(ms=latency - b.hop.ms - up, how="derived")
    for k, p in (("upstream", b.upstream), ("entry", b.hop), ("leg", b.leg)):
        if p and p.ms * 2 >= latency:
            b.stands.append(k)
            break
    return b
