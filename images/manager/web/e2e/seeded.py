"""dotdash-manager serve for the browser smoke's Publish: setup seals the
network the API tests publish (tests/test_apply.py: a server, two relays and
a canary, an authority, a recovery recipient) in place of an empty one, and a
fake morzer reads their facts and takes what Publish sends. Before phase 4
nothing in the API sets up an authority or machines, so the real service has
nothing to publish. A test's launcher: never the service.

Usage: seeded.py <data> <port> <web>
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))

import uvicorn  # noqa: E402
from dotdash_manager.adapters.morzer import Authority  # noqa: E402
from dotdash_manager.api.app import HOST, create_app  # noqa: E402
from dotdash_manager.app.releases import ReleaseInfo  # noqa: E402
from test_apply import network  # noqa: E402
from test_observe import Fake, facts  # noqa: E402

data, port, web = Path(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
data.mkdir(mode=0o700, parents=True, exist_ok=True)
seed = network()
seed.authority = Authority(target=(data / "bucket").as_uri(), key="k", identity="i")

app = create_app(data, port, web)
vault, setup = app.state.vault, app.state.vault.setup


async def seeded(code, passphrase, keyring, net=None):
    await setup(code, passphrase, keyring, net or seed)


vault.setup = seeded
app.state.observer.morzer = Fake(facts(seed))
# Each channel's newest, as the registry would answer: nothing leaves for ghcr.io.
app.state.releases.read = lambda repo, seen: ReleaseInfo(version="0.27.0", released_at=1796292000, rollback_safe=True,
                                                         unattended=True)
print(f"Set up with this one-time code: {vault.code}", file=sys.stderr, flush=True)
uvicorn.run(app, host=HOST, port=port)
