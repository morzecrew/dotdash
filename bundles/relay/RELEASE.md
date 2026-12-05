# dotdash-relay 0.28.0

Update the manager first: it carries morzer 0.22.0, and a machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read. Nothing needs doing before updating from 0.27, and `morzer rollback` back to 0.27.0 works: it keeps its values, and refuses a document setting `name`, `cdn_hosts` or `http_origin_from` until the manager reads its row at 0.27. It needs morzer 0.18.0 or later, as 0.27 did.

- **Its SNI names and door's edge addresses come from the manager** once it reads the relay at 0.28: Publish sets `cdn_hosts` to its HTTPS CDNs' hosts and `http_origin_from` to its door CDNs' Edge addresses, where one has them. The manager's upgrade made a CDN of every host the relay reported, so its first document keeps what it had.
- **Change them in the manager:** on the relay, `config set` of either needs `--force` and lasts until the next document, and a host added there alone leaves its SNI names at the next Publish. Checks warns of one; **Make it a CDN** on the CDNs page keeps it.
- **Caddy checks both first:** a word that is no host name in `cdn_hosts`, or no address, range, `any` or `none` in `http_origin_from`, stops it with a message naming the value, and `config apply` undoes the change.
- **A rename reaches its links:** in the manager, **Rename** with **Also in its devices' links** sends the relay its new name with its servers' new id for it, in one Publish. Before 0.28 it refused that document whole and lost its devices.
- **Its facts carry its CDN path** whenever it has a site of its own, before any CDN is set, and under `http-origin` its door's port and the addresses it answers, for the manager's CDN pages and checklist.

```sh
sudo morzer update --stage
sudo morzer update --to 0.28.0
```

### Added

- A relay's facts carry its CDN path whenever it has a site of its own, before any CDN is set, and with the `http-origin` door its port and the addresses it answers, for the manager to show what a CDN's form needs.

### Changed

- The manager's image and `bootstrap.sh` carry morzer 0.22.0. A machine that ran morzer 0.22 publishes fleet rows a manager on morzer 0.21 can't read, and that manager won't publish to it, so update the manager before any machine.

- A relay of 0.28 takes its SNI names and its door's edge addresses from the manager: `cdn_hosts` from its HTTPS CDNs' hosts, `http_origin_from` from its door CDNs' Edge addresses. On the relay, `config set` of either needs `--force`, and a host added there alone leaves at the next Publish: make it a CDN first.

### Fixed

- A relay's Caddy refuses to start on a `cdn_hosts` or `http_origin_from` word it can't use, saying so, and `config apply` undoes the change. Before, a stray word or line reached its configuration.

- A relay renamed in its devices' links no longer loses its devices: since 0.26 it refused that document whole while its servers took the new name. Only a relay of 0.28 or later gets the name. An older one, one cut off included, gets its document again under its old name, and the manager says to update it.
