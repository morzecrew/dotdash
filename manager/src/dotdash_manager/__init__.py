"""dotdash-manager: a dotdash network run from a local service, through morzer's
desired state.

The service keeps the whole network sealed under the operator's passphrase,
renders every machine's document and publishes it with `morzer state publish`.
It never reaches a machine: each pulls its own document. It listens on
http://localhost:8470 only.
"""


class Refused(Exception):
    """Something the operator has to fix first; the message says what."""
