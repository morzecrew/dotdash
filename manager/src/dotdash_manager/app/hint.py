"""The sync hint: a name in an acme-dns zone whose TXT the manager changes
after every publish that sent a document, so machines that read it
(morzer's sync.hint, 0.21 and later) fetch within a minute, and otherwise
leave the bucket alone but for an hourly safety listing.

The registration is acme-dns's own, made by dotdash-utils' `register --hint`,
so the manager needs no DNS provider of any kind: one POST to acme-dns's
/update. Its value is random each time (acme-dns takes exactly 43 base64url
characters, which token_urlsafe(32) is) and says nothing: a machine compares
the whole set of strings with the one it saw last, and verifies documents as
always, so a forged or stale hint costs one listing at most. acme-dns keeps
the two latest values, so each update changes the set.
"""

import json
import secrets
import urllib.error
import urllib.request

from pydantic import ValidationError

from .. import Refused
from .aggregate import Hint

TIMEOUT = 10


def parse(text: str) -> Hint:
    """The JSON `register --hint` prints, as one Hint; Refused saying why not."""
    try:
        value = json.loads(text)
    except json.JSONDecodeError:
        raise Refused("Not JSON: paste the line register --hint printed") from None
    if not isinstance(value, dict):
        raise Refused("Not a registration: paste the line register --hint printed")
    try:
        return Hint(**{k: value.get(k) for k in Hint.model_fields})
    except (TypeError, ValidationError) as e:
        names = sorted({str(err["loc"][0]) for err in e.errors()}) if isinstance(e, ValidationError) else []
        raise Refused(f"Not a registration register --hint printed: {', '.join(names) or 'a field'} is missing or "
                      "malformed") from None


def update(h: Hint) -> str:
    """A new random value for the hint's TXT; Refused saying why acme-dns
    didn't take it. Through HTTPS_PROXY where the environment names one."""
    body = json.dumps({"subdomain": h.subdomain, "txt": secrets.token_urlsafe(32)}).encode()
    request = urllib.request.Request(f"{h.server_url.rstrip('/')}/update", data=body, method="POST",
                                     headers={"X-Api-User": h.username, "X-Api-Key": h.password,
                                              "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as r:  # noqa: S310: the URL's scheme is validated
            r.read(4096)
    except urllib.error.HTTPError as e:
        raise Refused(f"acme-dns refused the update: {e.code} {e.reason}") from None
    except (urllib.error.URLError, OSError) as e:
        raise Refused(f"acme-dns did not answer: {getattr(e, 'reason', e)}") from None
    return f"{h.fulldomain} changed"
