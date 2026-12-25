# On a Mac

On a Mac, dotdash-client runs natively under launchd, with no Docker. As on
Linux, a proxy port takes the same [rules](rules.md), here
[for a program](rules.md#rules-for-a-program) too, and under the `tun` profile
a TUN sends every connection of the Mac through dotdash, with a kill switch
that stops anything leaving around it.

## What the Mac needs

- **Apple silicon.** Intel Macs are not supported.
- **FileVault on.** `init` refuses without it, unless you
  [allow an unencrypted disk](#without-filevault).
- **morzer 0.28.0 or later and `sops` in `/usr/local/bin`.** Not from
  Homebrew: root runs tools only from a directory only root can change. See
  [Installing morzer on a Mac](https://morzecrew.github.io/morzer/latest/get-started/installation/#on-a-mac):

    ```sh
    brew install zstd     # install.sh unpacks with it
    curl -fsSL https://morzecrew.github.io/morzer/install.sh \
      | sudo sh -s -- --dir /usr/local/bin
    ```

- **Under `tun`, no other VPN or TUN app running.** Two of them fight over
  the routes and the resolver. A mesh VPN can stay: see
  [A mesh VPN](#a-mesh-vpn).

## From Docker Desktop

Earlier releases ran dotdash-client on a Mac in Docker Desktop, as a proxy
port alone. That installation can't take a release that runs natively:
`morzer update` refuses it, since its runtime is Compose, which such a release
runs on Linux alone. Remove it, then install as below:

```sh
sudo morzer installation remove --force --confirm <installation id>   # sudo morzer status shows it
```

## Install

1. [Add a device on the server](../../get-started/client.md#install) and print its URL.
2. On the Mac:

    ```sh
    morzer secret recipients generate-recovery-key ~/client-recovery.key   # keep it off the Mac
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/client:stable \
      --recovery-recipient age1…
    sudo morzer secret set subscription_url    # the URLs, one a line
    sudo morzer apply
    sudo morzer doctor
    ```

3. For every connection of the Mac, not just the proxy port's:

    ```sh
    sudo morzer config set installation.profile=tun
    sudo morzer config unset installation.profile     # back to the proxy port alone
    ```

4. Check the way out: `curl -sI https://www.example.com` answers, and under
   `tun`, `scutil --dns | head` lists `169.254.10.1` as resolver #1.

`doctor` warns about `secrets.ephemeral-storage` on every Mac. It is
expected.

### Without FileVault

To run on a disk that isn't encrypted, add `--allow-unencrypted-disk` to
`morzer init`. On a Mac that already has dotdash-client:

```sh
sudo morzer config set secrets.allow_unencrypted_disk=true
```

Anyone who gets hold of the disk can then read every secret on it, the
subscription URL included. If that happens, remove the device on the server.
While FileVault is off, `doctor` warns about `secrets.disk-encryption`, or fails
it on morzer 0.28; everything else works as usual.

## What runs

Two launchd services, as root:

- **The kill switch**, loaded at boot before anything else. It holds its
  rules under `tun`, and takes them out otherwise.
- **Xray**, started once the secrets are rendered. Under `tun`, its TUN,
  `utun99`, takes every IPv4 connection of the Mac. While it runs, the Mac's
  resolver is the TUN: names get fake addresses, and the server resolves
  them. Xray's own lookups, of dotdash's servers and of what
  [direct rules](rules.md) send around it, go straight to `dns_server`.

After a sleep of 30 seconds or more, Xray restarts as soon as the Mac is back
on a network: its connections died meanwhile, and it would go on using them
for up to a minute. Apps' open connections through dotdash, SSH included, are
cut. The Xray log says `the Mac slept for`.

IPv6 does not go through dotdash. AAAA lookups get no answer, so apps use
IPv4, and the kill switch drops the rest.

## The kill switch

Under `tun`: pf rules in the anchor `com.apple/dotdash-client`, which
macOS's own `/etc/pf.conf` evaluates. Out of the Mac they let through:

- the TUN and the loopback;
- Xray's own connections, by its group `_dotdash`;
- what [`bypass`](#a-mesh-vpn) names, by group, and with `tailscale` the
  tailnet;
- DNS to `100.100.100.100`, a [mesh VPN](#a-mesh-vpn)'s resolver;
- DHCP and the LAN: the private ranges, link-local and multicast.

Everything else is dropped, DNS to any other server included. So while Xray
restarts, on a new subscription, a wake or a crash, nothing leaves around
dotdash. `doctor` checks the rules are in place.

To turn it off and on:

```sh
sudo morzer config set killswitch=off    # traffic leaves directly while Xray is down
sudo morzer config set killswitch=on
```

## A mesh VPN

Tailscale works beside dotdash-client under `tun`, with the kill switch on,
when its open-source daemon, `tailscaled`, runs in a group of its own that
`bypass` lets out. The Tailscale app can't be told apart that way: with it,
turn the kill switch off (below).

### Tailscale with the kill switch on

1. Quit the Tailscale app and remove it: the open-source `tailscaled`
   replaces it, and the two can't run side by side.
2. Install `tailscaled`, and a group for it:

    ```sh
    brew install tailscale
    sudo dseditgroup -o create _tailscale
    ```

3. Install it as a launchd daemon, in that group:

    ```sh
    sudo "$(brew --prefix)/bin/tailscaled" install-system-daemon
    plist=/Library/LaunchDaemons/com.tailscale.tailscaled.plist
    sudo launchctl bootout system "$plist"
    sudo /usr/libexec/PlistBuddy -c 'Add :GroupName string _tailscale' "$plist"
    sudo launchctl bootstrap system "$plist"
    ```

4. Let it out:

    ```sh
    printf 'tailscale\n' | sudo morzer config set --set-file bypass=-
    ```

5. Log in, and check:

    ```sh
    sudo tailscale up
    sudo morzer doctor
    ```

Then:

- **Tailscale's own traffic leaves directly**, to its control server, relays
  and peers, with Xray up or down. Its own names, under `tailscale.com` and
  `tailscale.io`, get real addresses so it can reach them.
- **The tailnet is reachable** from any app: `100.64.0.0/10` and
  `fd7a:115c:a1e0::/48` pass the kill switch, and names under `ts.net` go to
  Tailscale's resolver.
- **Everything else goes through dotdash**, and stops while Xray is down.

`brew upgrade tailscale` breaks nothing: the daemon runs its own copy,
`/usr/local/bin/tailscaled`, and keeps running the old version. To move it to
the new one, copy it over and restart it; the plist, and its group, stay:

```sh
sudo install -m 0755 "$(brew --prefix)/bin/tailscaled" /usr/local/bin/tailscaled
sudo launchctl kickstart -k system/com.tailscale.tailscaled
```

Don't run `install-system-daemon` again: it writes the plist without the
group, so the kill switch drops Tailscale, and `doctor` says so.

What it reveals: Tailscale's control server, relays and peers see the Mac's
own address, and its network sees Tailscale's traffic.

Another daemon that binds its sockets to the network interface itself goes
out the same way: run it in a group of its own and name the group,
`group:<name>`. A group every user is in, such as `staff`, is refused.

### The app, with the kill switch off

A mesh VPN app that answers DNS at `100.100.100.100`, for names under
`ts.net`, runs beside dotdash-client under `tun` with the kill switch off:

```sh
sudo morzer config set killswitch=off
```

- **With the kill switch on, the app can't connect.** Its own connections, to
  its coordination server, its relays and its peers, go out the network
  interface around the TUN, so the kill switch drops them.
- **With it off, the app works**, and its traffic leaves the Mac directly, not
  through dotdash. Everything else still goes through the TUN.
- **dotdash's resolver comes first**, even beside the VPN's own resolver for
  every name, so apps' lookups go through dotdash.
- **Names under `ts.net` go to the VPN's resolver**, through the VPN's own
  interface.

If the VPN was up while dotdash-client installed or started, and nothing
resolves, quit the VPN, run `sudo morzer restart`, then open it again.

## The proxy port

`127.0.0.1:7890`, SOCKS5 and HTTP, for apps that want a proxy anyway. To
[share it with the LAN](network.md):

```sh
sudo morzer config set listen=0.0.0.0
sudo morzer task run proxy-config --output -- "$(ipconfig getifaddr en0)"
```

If the macOS firewall asks, allow Xray's incoming connections.

The Linux client's `gateway`, `dns_listen`, `inbound_ports` and
[`openflux`](openflux.md) are not on a Mac.

## Stop and remove

`sudo morzer stop` stops Xray and leaves the kill switch's rules, as on Linux:
the Mac reaches the LAN and nothing else. A reboot clears them, and a stopped
installation doesn't load them again. `sudo morzer start` brings both back.

To remove dotdash-client, take the rules out first:

```sh
sudo morzer task run killswitch-off
sudo morzer installation remove --force --confirm <installation id>   # sudo morzer status shows it
```

Removed without that, the Mac stays cut off until a reboot, or until:

```sh
sudo pfctl -a com.apple/dotdash-client -F all
```

## Troubleshooting

- **The clock drifts:** under `tun`, `sntp time.apple.com` times out rather
  than printing how far off the clock is. The client asks
  [well-known time servers](tun.md#the-clock) directly. On release 0.42 or
  earlier, or for another time server, add it to `direct_rules` yourself, with
  `sudo morzer config edit direct_rules`:

    ```text
    AND,((DOMAIN-SUFFIX,time.apple.com),(DST-PORT,123))
    AND,((DOMAIN-SUFFIX,time.euro.apple.com),(DST-PORT,123))
    ```

    `sudo systemsetup -getnetworktimeserver` says which server this Mac asks. If
    `sntp` still times out, your own network blocks port 123. Take the lines out
    once you update: they come before the client's own rules, which
    [let less out](tun.md#the-clock).

- **`apply` refuses a busy port:** another proxy app holds 7890. Set
  `sudo morzer config set port=7893`; Xray keeps 7891 and 7892 for itself.
- **`init` or `doctor` fails `secrets.disk-encryption`:** turn FileVault on,
  or go on [without it](#without-filevault).
- **`doctor` fails `killswitch`:** run `sudo morzer start`, or check
  `sudo pfctl -a com.apple/dotdash-client -s rules`.
- **`doctor` fails `through-dotdash` with "apps' lookups don't reach
  dotdash":** `scutil --dns` shows another resolver first, such as another
  VPN's. Quit it, then `sudo morzer restart`.
