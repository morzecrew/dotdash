# dotdash-manager

Runs a dotdash network from a local service: server groups with their own
keys, devices and exits, and the relays that carry each device to its group.
The service is being rebuilt. For now it sets up, locks and unlocks the store
where it keeps the network sealed under your passphrase, signs you in with a
passkey, or a TOTP code and the passphrase, and while unlocked reads every
machine's facts, judges its canaries' findings, publishes what they change and
renews the documents nearing their expiry. Server groups, devices, pools and
the shared settings are edited in a draft, which Apply previews and Publish
sends. Snapshots of the store are kept locally and in the bucket, each with a
recovery kit for the age recipient you set up before the first publish.

```sh
uv run --locked pytest                          # the tests
uv run dotdash-manager serve --data ./data      # then browse to http://localhost:8470
```

On its first start, the service prints a one-time setup code to its log. It
listens on 127.0.0.1 only, and answers requests for `localhost:8470` only.
