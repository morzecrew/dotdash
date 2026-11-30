# dotdash-canary 0.22.0

Released with dotdash 0.22.0. Update a canary after the server or relay it watches. Nothing needs doing first unless it runs the `hysteria2` profile, and `morzer rollback` back to 0.21.0 works. It needs morzer 0.17.0 or later, as 0.21.0 did.

- **With the `hysteria2` profile,** it logs in with a new secret, `dotdash_hysteria2_auth`, which it can't take before it updates, and without which it fails its health check. So take the profile off for the update, set the secret, and put the profile back. The manager sets the secret on a canary it follows.

```sh
# with the hysteria2 profile: the base files for the update
sudo morzer config unset installation.profile
sudo morzer update --stage
sudo morzer update --to 0.22.0
# the password canary-config prints on the server, or for a relay,
# the part of its hysteria2:// link through the relay before the @
sudo morzer secret set dotdash_hysteria2_auth
sudo morzer config set installation.profile=hysteria2
```

### Changed

- Breaking for a canary with the `hysteria2` profile: it logs in with a new secret, `dotdash_hysteria2_auth`, the password `canary-config` prints for it, no longer with `dotdash_id`, which servers and relays of 0.22 refuse there. Without it the canary fails its health check, so take the profile off for the update.
