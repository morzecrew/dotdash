"""CleanIP's word on the servers' exits (app.cleanip): its answer read, its
refusals said, and new addresses only within the quota. Nothing here reaches
api.cleanip.io."""

import asyncio

import httpx
import pytest

from dotdash_manager.app import cleanip
# The real one: conftest's offline fixture stands in for it everywhere else.
from dotdash_manager.app.cleanip import NEW, Failed, IpCheck, Ips, lookup

# The simple English answer for 8.8.8.8, as CleanIP's docs give it.
ANSWER = {
    "ok": True, "ip": "8.8.8.8", "ip_version": "IPv4",
    "location": {"country": "United States", "country_code": "US", "region": "California", "city": "Mountain View"},
    "asn": {"number": 15169, "name": "Google LLC", "type": "hosting", "type_label": "Hosting"},
    "ip_type": {"origin": "dns", "origin_label": "Public DNS", "usage": "datacenter", "usage_label": "Datacenter IP"},
    "score": {"value": 71, "grade": "B"},
    "risk": {"proxy": False, "vpn": False, "tor": None, "abuse_reports": 187},
}


def read(status: int, body, headers=None):
    def answer(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-api-key"] == "cip_" + "k" * 16 and request.url.path == "/api/v2/8.8.8.8"
        return httpx.Response(status, json=body, headers=headers or {})

    return lookup("8.8.8.8", "cip_" + "k" * 16, 1, transport=httpx.MockTransport(answer))


def test_an_answer_reads_as_its_score_type_network_and_flags():
    check, left = read(200, ANSWER, {"X-IP-Quota-Remaining": "17"})
    assert left == 17
    assert check == IpCheck(ip="8.8.8.8", at=1, score=71, grade="B", usage="datacenter", usage_label="Datacenter IP",
                            origin="dns", origin_label="Public DNS", country_code="US", asn=15169, as_name="Google LLC",
                            as_type_label="Hosting", proxy=False, vpn=False, tor=None)


@pytest.mark.parametrize(("status", "code", "quota", "key"), [
    (401, "invalid_api_key", False, True), (403, "api_key_disabled", False, True),
    (429, "ip_quota_daily", True, False), (400, None, False, False)])
def test_a_refusal_is_said_by_its_code(status, code, quota, key):
    with pytest.raises(Failed) as e:
        read(status, {"ok": False, "error": "no", **({"code": code} if code else {})})
    assert (e.value.quota, e.value.key) == (quota, key) and (code or f"HTTP {status}") in str(e.value)


def test_not_an_address_is_never_asked():
    with pytest.raises(ValueError):
        lookup("8.8.8.8/../me", "cip_" + "k" * 16, 1)


def test_new_addresses_wait_for_the_quota_and_known_ones_are_read_again_free():
    now, asked, answers = [1_800_000_000.0], [], {}

    def fake(ip, key, at):
        asked.append(ip)
        if isinstance(answers.get(ip), Exception):
            raise answers[ip]
        return IpCheck(ip=ip, at=at, score=90), answers.get(ip, 5)

    ips = Ips(read=fake, clock=lambda: now[0])
    key = "cip_" + "k" * 16
    exits = [f"192.0.2.{i}" for i in range(NEW + 3)]
    asyncio.run(ips.refresh(exits, key))
    assert asked == exits[:NEW], "no more than NEW new addresses a day"
    assert ips.view(key).state == "ok" and ips.view(key).remaining == 5 and ips.view(None).state == "off"

    asked.clear()
    now[0] += cleanip.EVERY
    answers["192.0.2.0"] = Failed("api.cleanip.io refused it: ip_quota_daily", quota=True)
    asyncio.run(ips.refresh(exits, key))
    assert asked == ["192.0.2.0"] and ips.remaining == 0
    assert ips.checks["192.0.2.0"].score == 90, "the last good word kept"

    asked.clear()
    answers.clear()
    now[0] += cleanip.DAY
    asyncio.run(ips.refresh(exits, key))
    assert asked == exits, "a day on, the rest within the quota"

    asked.clear()
    now[0] += cleanip.EVERY
    answers["192.0.2.0"] = Failed("api.cleanip.io refused it: invalid_api_key", key=True)
    asyncio.run(ips.refresh(exits, key))
    asyncio.run(ips.refresh(exits, key))
    assert asked == ["192.0.2.0"], "a refused key asks nothing more until another is set"
    assert ips.view(key).why == "api.cleanip.io refused it: invalid_api_key"


def test_the_key_is_kept_never_shown_and_dropped(tmp_path):
    from test_api import signed_up, started

    key = "cip_" + "k" * 24
    with started(tmp_path) as c:
        signed_up(c)
        assert c.get("/api/cleanip").json() == {"key": False, "state": "off", "why": None, "read_at": None,
                                                "remaining": None, "checked": 0}
        assert c.put("/api/cleanip", json={"key": "cip_x/../y"}).status_code == 422
        assert c.put("/api/cleanip", json={"key": key}).json()["key"] is True
        assert key not in c.get("/api/cleanip").text
        assert c.app.state.vault.network.settings.cleanip_key == key
        assert c.put("/api/cleanip", json={"key": ""}).json()["state"] == "off"
        assert c.app.state.vault.network.settings.cleanip_key is None
