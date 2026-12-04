import pytest

from dotdash_manager.app import releases


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    """No test reads a real registry: a Releases made without a reader of its
    own finds every channel unread (test_releases reads a fake one)."""
    def fetch(repo, seen, **_):
        raise releases.Failed("offline in tests")

    monkeypatch.setattr(releases, "fetch", fetch)
