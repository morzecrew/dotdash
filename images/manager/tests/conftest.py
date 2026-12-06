from http.cookiejar import DefaultCookiePolicy

import pytest

from dotdash_manager.app import cleanip, releases


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    """No test reads a real registry: a Releases made without a reader of its
    own finds every channel unread (test_releases reads a fake one)."""
    def fetch(repo, *_, **__):
        raise releases.Failed("offline in tests")

    monkeypatch.setattr(releases, "fetch", fetch)
    monkeypatch.setattr(releases, "list_tags", fetch)
    monkeypatch.setattr(cleanip, "lookup", lambda *_: (_ for _ in ()).throw(cleanip.Failed("offline in tests")))


@pytest.fixture(autouse=True)
def secure_cookies_on_localhost(monkeypatch):
    """Tests reach http://localhost as browsers do, and browsers send Secure
    cookies there; httpx's cookie jar sends them over https alone."""
    monkeypatch.setattr(DefaultCookiePolicy, "return_ok_secure", lambda self, cookie, request: True)
