# dotdash-relay 0.22.0

Released with dotdash 0.22.0. Update a relay after its servers: with Hysteria2 its line carries a key that servers of 0.21 refuse, and the change with it. `morzer rollback` stays refused, as before: restore the pre-update backup instead. It needs morzer 0.18.0, as 0.21.0 did.

- **With Hysteria2, put its new line on its servers.** The relay now takes only passwords derived under its own `hysteria2_key`, which its line from `relay-entry` carries after the port. Until that line replaces the old one in the servers' `relays` secret, devices' Hysteria2 links through it fail. The manager does it from the relay's facts.
- **Its Xray restarts once,** at the first list its servers send after updating, if a device is connected: they list devices by pseudonym now.
- **Clocks:** REALITY now takes a hello only within two minutes of the relay's clock. Keep it in sync (`bootstrap.sh` does); `reality_max_time_diff=0` turns the check off.

```sh
sudo morzer update --stage
sudo morzer update --to 0.22.0
# with hysteria2: the line for the servers' relays secret
sudo morzer task run relay-entry --output
```

### Added

- Servers and relays take a `network_mtu` parameter for a host whose uplink carries less than 1500: the Docker networks that cross it take that MTU, so devices' links no longer hang where the cloud drops "fragmentation needed". A change re-creates those networks and their containers.

- Hysteria2 on servers and relays can serve a self-signed certificate of its own, derived from a seed, which devices' links pin (`hysteria2_cert=own`): a key taken from another machine under the same wildcard no longer passes for it. Each server pins its group's too. Hiddify, which takes no pin there, loses that link.

### Changed

- A relay with Hysteria2 carries the key its devices' passwords derive from in its line, after the port, which servers of 0.21 refuse along with the change: update the servers first. A relay's line from before it still works, its devices logging in by their id.

- A relay's Xray logs at the `log_level` parameter's level, `error` unless set, as a server's does; it was fixed at `warning`, which writes more to the relay's disk.

### Security

- Hysteria2 logs each device in with a password derived from its id under a key of its servers', or its relay's, never the VLESS id, so a login read off Hysteria2 opens nothing else. Every Hysteria2 link changes on update: refresh subscriptions. Servers sharing keys by hand copy `hysteria2_key` and `hysteria2_seed` too.

- The Xray image passes a REALITY target's TCP reset on to the client as the target sent it, through the server's gate too, so a connection handed to the site ends as the site ends it. Its Go programs also listen without Multipath TCP by default.

- REALITY on servers and relays takes a hello only within two minutes of the machine's clock (`reality_max_time_diff`, 0 for any): a recorded hello replayed later gets the site, as a stranger does. A device whose clock is off by more can't connect, so keep clocks in sync.

- The site's Caddy on servers and own-site relays listened with Multipath TCP, as Go 1.24+ programs do by default, on its published ports: on a kernel without the October 2026 fix, an IPv4 MPTCP listener can be taken over remotely. It listens with plain TCP now, as Xray already did.

- Relays no longer get devices' names: servers list each device to them by a pseudonym derived from `relay_seed`, so a seized relay holds no name. The servers' new `device-pseudonyms` task and the manager map them back. A relay's Xray restarts once, at its first list after the update, if a device is connected.

- Servers and own-site relays completed TLS under their wildcard for any name under its parent, so one scan with a made-up name found every machine there. Caddy now does so for the domain and `cdn_hosts` alone; Hysteria2 refuses names its certificate doesn't cover, though a wildcard covers the whole parent.

- A seized relay held every other relay's id, with which it could still get in after its line was deleted. A relay's list now holds only the relays that `via=` in `relay_flags` says go through it, which the manager sets from the roster. Add `<relay> via=<other>` for a chain run by hand before its servers update.
