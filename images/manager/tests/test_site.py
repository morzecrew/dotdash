"""A server's or relay's site as its facts say it: the bundled page, a cover
app of dotdash-utils', or the operator's own."""

from dotdash_manager.app.views import site


def test_a_site_serves_the_bundled_page_a_cover_app_or_your_own():
    assert site({"cover": "pages"}).serves == "pages"
    face = site({"cover": "http://vaultwarden:8080"})
    assert (face.serves, face.app) == ("app", "vaultwarden")
    assert site({"cover": "http://uptime-kuma:3001"}).app == "uptime-kuma"
    own = site({"cover": "http://host.docker.internal:8080"})
    assert (own.serves, own.app) == ("own", None)
    assert site({"cover": "http://cover-app:8080"}).serves == "own"
    # A release before cover in its facts says nothing of it.
    assert site({}) is None and site({"cover": 7}) is None
