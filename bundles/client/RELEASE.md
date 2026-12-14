# dotdash-client 0.37.0

**Run `sudo morzer self-update` first: this release needs morzer 0.26.0**, and an older morzer refuses it and keeps 0.36.

**Domain rules now match what an app sends the proxy port by address**, as an app that looks names up itself does over SOCKS5: the port reads the name from the traffic for the rules alone, and IP rules still match the address.

**Nothing is logged about where the device goes, by default.** `diagnostics=on` logs each connection and the rule that took it, such as `direct-2`, `direct_rules`' second line; turn it off when done.

Security:

- **`subscription_url` takes `http` only to a loopback or private IP address.** A client with another `http` URL doesn't start until it is `https`.
- **A subscription with an outbound dotdash never serves is refused**, such as one sending traffic straight out; the client keeps the links it has.
- **On Linux under `tun`, only Xray's own connections leave by the network interface**, so a program that binds its sockets to it no longer gets around dotdash. With the kill switch on, ZeroTier reaches the LAN alone, and NetworkManager may report limited connectivity.
- **`subscription_pin`** checks the server's signature, once your servers sign.

Also new: `link` pins one link, and the `links` and `location` tasks show the links and the exits.

`morzer rollback` back to 0.36 works once `link`, `diagnostics`, `subscription_pin`, `location_url` and `location_info_url` are unset.

```sh
sudo morzer self-update
sudo morzer update --stage
sudo morzer update --to 0.37.0
```

Every change is in the [changelog](https://morzecrew.github.io/dotdash/latest/reference/changelog/).
