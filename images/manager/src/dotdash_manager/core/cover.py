"""A dotdash-utils cover app installed from the manager (roster.App): what
its first `morzer init` sets, made afresh for each install so no two sites
look alike, and the address its host's site then serves.

Its parameters and secrets go into the install script alone (core.join):
the apps manage no name, so no document carries them, and the manager keeps
none. A password nobody needs to read (its dashboard is not what visitors
reach) is never shown, and is gone once the script ran.
"""

import secrets

import bcrypt

# Each app's address on its host's edge network, as its bundle's network
# parameter says: what the host's cover names.
URLS = {"vaultwarden": "http://vaultwarden:8080", "uptime-kuma": "http://uptime-kuma:3001",
        "beszel": "http://beszel:8090", "registry": "http://registry:5000", "gotify": "http://gotify:8080",
        "cyberchef": "http://cyberchef:8080", "memos": "http://memos:5230",
        "dufs": "http://dufs:5000"}
# The Docker network of the site in front, by its host's kind.
NETWORKS = {"server": "dotdash_edge", "relay": "dotdash-relay_edge"}
# Those that name the site's domain: the host's, never typed.
DOMAIN = ("vaultwarden", "uptime-kuma", "beszel")

_FIRST = ("Atlas", "Bright", "Cedar", "Harbor", "Juniper", "Lumen", "Northwind", "Orbit", "Pioneer", "Quarry",
          "Redwood", "Summit", "Tidal", "Vertex", "Willow")
_SECOND = ("Cloud", "Digital", "Labs", "Networks", "Platform", "Services", "Systems", "Works")
_MAILBOX = ("admin", "infra", "it", "monitor", "ops", "sysadmin")
_TEAMS = ("core", "data", "infra", "platform", "web")
_SERVICES = ("api", "auth", "billing", "gateway", "search", "web", "worker")


def install(product: str, host_kind: str, domain: str | None) -> dict:
    """The parameters and secrets of product's install on a server or relay
    whose site serves domain: a document's shape, for core.join.script."""
    pick, password = secrets.choice, secrets.token_urlsafe(18)
    params = {"network": NETWORKS[host_kind], **({"domain": domain} if product in DOMAIN else {})}
    if product == "uptime-kuma":
        return {"parameters": params | {"name": f"{pick(_FIRST)} {pick(_SECOND)} Status"},
                "secrets": {"admin_password": password}}
    if product == "beszel":
        return {"parameters": params | {"email": f"{pick(_MAILBOX)}@{domain}"},
                "secrets": {"password_env": f"USER_PASSWORD={password}"}}
    if product == "registry":
        version = ".".join(str(secrets.randbelow(n)) for n in (4, 20, 12))
        user = f"{pick(_TEAMS)}-{pick(_SERVICES)}"
        return {"parameters": params | {"image": f"{pick(_TEAMS)}/{pick(_SERVICES)}:{version}"},
                "secrets": {"htpasswd": f"{user}:{bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()}"}}
    if product in ("gotify", "memos"):
        return {"parameters": params, "secrets": {"admin_password": password}}
    if product == "dufs":
        # Its whole configuration file, which holds its one login, read-only.
        return {"parameters": params,
                "secrets": {"config": f'auth:\n  - "{pick(_TEAMS)}-{pick(_SERVICES)}:{password}@/:ro"\n'}}
    return {"parameters": params}
