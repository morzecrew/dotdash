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

import httpx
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
    didn't take it. Through the manager's proxy where it has one (the
    environment's HTTPS_PROXY, api.app.outbound)."""
    try:
        r = httpx.post(f"{h.server_url.rstrip('/')}/update", timeout=TIMEOUT,
                       json={"subdomain": h.subdomain, "txt": secrets.token_urlsafe(32)},
                       headers={"X-Api-User": h.username, "X-Api-Key": h.password})
    except httpx.HTTPError as e:
        raise Refused(f"acme-dns did not answer: {type(e).__name__}") from None
    if r.status_code >= 400:
        raise Refused(f"acme-dns refused the update: {r.status_code} {r.reason_phrase}")
    return f"{h.fulldomain} changed"
