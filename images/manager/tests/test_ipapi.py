"""ipapi.is's word on an exit (app.ipapi): its answer read, its refusals
said, the key in a POST body, kept and never shown."""

import json

import httpx
import pytest

from dotdash_manager.app.cleanip import Failed
from dotdash_manager.app.ipapi import IpapiCheck, lookup

KEY = "k" * 20
# The answer ipapi.is's site shows, its address and names made up.
ANSWER = {
    "ip": "198.51.100.7", "rir": "ARIN", "hostname": "vps7.example.com", "is_bogon": False, "is_mobile": False,
    "is_crawler": False, "is_datacenter": True, "is_tor": False, "is_proxy": False, "is_vpn": True,
    "is_abuser": False, "vpn": {"service": "Example VPN", "type": "exit"},
    "datacenter": {"datacenter": "Example DC", "network": "198.51.100.0 - 198.51.100.255"},
    "company": {"name": "Example Hosting", "abuser_score": "0.0117 (Elevated)", "type": "hosting"},
    "asn": {"asn": 64511, "abuser_score": "0.0029 (Low)", "type": "hosting", "org": "Example Hosting Inc"},
    "location": {"country_code": "ZZ"},
}


def read(status: int, body):
    def answer(request: httpx.Request) -> httpx.Response:
        assert request.method == "POST" and KEY not in str(request.url), "the key never in a URL"
        assert json.loads(request.content) == {"q": "198.51.100.7", "key": KEY, "v": 1}
        return httpx.Response(status, json=body)

    return lookup("198.51.100.7", KEY, 1, transport=httpx.MockTransport(answer))


def test_an_answer_reads_as_what_it_detects_who_owns_it_and_their_abuse():
    check, left = read(200, ANSWER)
    assert left is None
    assert check == IpapiCheck(ip="198.51.100.7", at=1, hostname="vps7.example.com", datacenter=True,
                               datacenter_name="Example DC", vpn=True, vpn_service="Example VPN", proxy=False,
                               tor=False, abuser=False, mobile=False, crawler=False, company="Example Hosting",
                               company_type="hosting", abuser_score=0.0117, abuser_level="Elevated",
                               country_code="ZZ", asn=64511, as_name="Example Hosting Inc")
    bare, _ = read(200, {"ip": "198.51.100.7", "company": {"abuser_score": "lots"}, "vpn": "x", "asn": {"asn": "1"}})
    assert (bare.vpn_service, bare.abuser_score, bare.datacenter, bare.asn) == (None, None, None, None), \
        "malformed is left out"


@pytest.mark.parametrize(("status", "code", "quota", "key"), [
    (403, "ERR_FORBIDDEN_INVALID_API_KEY", False, True), (429, "ERR_QUOTA_EXCEEDED", True, False),
    (400, "ERR_INVALID_IP_OR_ASN", False, False)])
def test_a_refusal_is_said_by_its_code(status, code, quota, key):
    with pytest.raises(Failed) as e:
        read(status, {"error": "no", "error_code": code})
    assert (str(e.value), e.value.quota, e.value.key) == (f"api.ipapi.is refused it: {code}", quota, key)


def test_the_key_is_kept_never_shown_and_dropped(tmp_path):
    from test_api import signed_up, started

    with started(tmp_path) as c:
        signed_up(c)
        assert c.get("/api/ipapi").json()["state"] == "off"
        assert c.put("/api/ipapi", json={"key": "a/../b"}).status_code == 422
        assert c.put("/api/ipapi", json={"key": KEY}).json()["key"] is True
        assert KEY not in c.get("/api/ipapi").text
        assert c.app.state.vault.network.settings.ipapi_key == KEY
        assert c.put("/api/ipapi", json={"key": ""}).json()["state"] == "off"
        assert c.app.state.vault.network.settings.ipapi_key is None
