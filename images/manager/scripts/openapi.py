"""Prints the service's OpenAPI schema, from create_app alone: no server, no
data directory kept. The web UI generates its API types from it
(npm run api:types in web/)."""

import json
import sys
import tempfile
from pathlib import Path

from dotdash_manager.api.app import create_app

with tempfile.TemporaryDirectory() as data:
    json.dump(create_app(Path(data)).openapi(), sys.stdout, indent=2)
