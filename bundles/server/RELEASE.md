# dotdash 0.22.0

Update the servers first, before their relays, canaries and the manager: a relay's new Hysteria2 field, a canary's new password and the manager's new keys all need a server of this release. `morzer rollback` back to 0.21.0 works while no relay line in `relays` carries a key in its `hy2=`. It needs morzer 0.18.0, as 0.21.0 did.

- **Every Hysteria2 link changes.** Devices log in there with a password derived from their id under the new `hysteria2_key`, so their Hysteria2 link fails until their subscription refreshes; their other links carry them meanwhile.
- **Several servers without the manager:** once every one is updated, copy `hysteria2_key` and `hysteria2_seed` from one to the others, as `relay_seed` was; until then each server's Hysteria2 links to its siblings are dead.
- **A chain of relays run by hand:** a relay's list now holds only the relays `via=` in `relay_flags` says go through it, so add a `<relay> via=<other>` line for each such relay before updating. The manager sets them from its roster.
- **Clocks:** REALITY now takes a hello only within two minutes of the server's clock, so a device whose clock is further off can't connect. Keep the server's clock in sync (`bootstrap.sh` does); `reality_max_time_diff=0` turns the check off.
- **The relays secret:** this release still reads the `relays` parameter while it holds a line, as 0.21.0 did. The next one won't.

```sh
# a chain run by hand: a "<relay> via=<other>" line for each relay that goes through another
sudo morzer config get relay_flags
sudo morzer update --stage
sudo morzer update --to 0.22.0
# several servers without the manager, once all are on 0.22.0: on the first,
# for each other server (b.example.com here)
for s in hysteria2_key hysteria2_seed; do
  sudo cat /run/dotdash/secrets/$s | ssh b.example.com sudo morzer secret set $s
done
```

### Added

- `bootstrap.sh` keeps the machine's clock in sync: it leaves a running chrony, ntpsec or timesyncd alone, and installs systemd-timesyncd where none runs.

- `bootstrap.sh --volatile-logs` keeps the system journal in memory alone, so a machine powered off keeps none of it, SSH logins' addresses included. The docs also say to come in through a jump host, which keeps your address out of the login records.

- Servers and relays take a `network_mtu` parameter for a host whose uplink carries less than 1500: the Docker networks that cross it take that MTU, so devices' links no longer hang where the cloud drops "fragmentation needed". A change re-creates those networks and their containers.

- Hysteria2 on servers and relays can serve a self-signed certificate of its own, derived from a seed, which devices' links pin (`hysteria2_cert=own`): a key taken from another machine under the same wildcard no longer passes for it. Each server pins its group's too. Hiddify, which takes no pin there, loses that link.

### Changed

- A relay with Hysteria2 carries the key its devices' passwords derive from in its line, after the port, which servers of 0.21 refuse along with the change: update the servers first. A relay's line from before it still works, its devices logging in by their id.

### Security

- Hysteria2 logs each device in with a password derived from its id under a key of its servers', or its relay's, never the VLESS id, so a login read off Hysteria2 opens nothing else. Every Hysteria2 link changes on update: refresh subscriptions. Servers sharing keys by hand copy `hysteria2_key` and `hysteria2_seed` too.

- The Xray image passes a REALITY target's TCP reset on to the client as the target sent it, through the server's gate too, so a connection handed to the site ends as the site ends it. Its Go programs also listen without Multipath TCP by default.

- REALITY on servers and relays takes a hello only within two minutes of the machine's clock (`reality_max_time_diff`, 0 for any): a recorded hello replayed later gets the site, as a stranger does. A device whose clock is off by more can't connect, so keep clocks in sync.

- The site's Caddy on servers and own-site relays listened with Multipath TCP, as Go 1.24+ programs do by default, on its published ports: on a kernel without the October 2026 fix, an IPv4 MPTCP listener can be taken over remotely. It listens with plain TCP now, as Xray already did.

- Relays no longer get devices' names: servers list each device to them by a pseudonym derived from `relay_seed`, so a seized relay holds no name. The servers' new `device-pseudonyms` task and the manager map them back. A relay's Xray restarts once, at its first list after the update, if a device is connected.

- Servers and own-site relays completed TLS under their wildcard for any name under its parent, so one scan with a made-up name found every machine there. Caddy now does so for the domain and `cdn_hosts` alone; Hysteria2 refuses names its certificate doesn't cover, though a wildcard covers the whole parent.

- A seized relay held every other relay's id, with which it could still get in after its line was deleted. A relay's list now holds only the relays that `via=` in `relay_flags` says go through it, which the manager sets from the roster. Add `<relay> via=<other>` for a chain run by hand before its servers update.
