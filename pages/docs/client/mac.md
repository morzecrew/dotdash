# On a Mac

dotdash-client runs on a Mac with Apple silicon and Docker Desktop, as a
proxy port: apps on the Mac that are set to use it go through dotdash, with
the [rules](rules.md) as on Linux. Nothing routes the rest of the Mac. The
[`tun` profile](tun.md), and the LAN gateway with it, is Linux-only, and a
Mac refuses it.

## What the Mac needs

- **Apple silicon.** Intel Macs are not supported.
- **Docker Desktop**, with two settings:
    - Advanced: allow the default Docker socket, which morzer reaches the
      engine through;
    - Resources, File sharing: add `/opt`, where morzer unpacks releases.

    And, under General, start it when you sign in: the proxy runs only while
    Docker Desktop does.
- **FileVault on**, in System Settings, Privacy & Security. Secrets are on
  disk on a Mac, and morzer's `init` refuses without it.
- **morzer 0.18.0 or later and `sops`, for root, in `/usr/local/bin`.** Not
  from Homebrew: root runs a tool only from a directory only root can
  change. [Installing morzer on a Mac](https://morzecrew.github.io/morzer/latest/get-started/installation/#on-a-mac)
  has the commands for both:

    ```sh
    brew install zstd     # install.sh unpacks with it
    curl -fsSL https://morzecrew.github.io/morzer/install.sh \
      | sudo sh -s -- --dir /usr/local/bin
    ```

## Install

As on Linux: [add a device on the server](index.md#install) and print its
URL, then on the Mac:

```sh
morzer secret recipients generate-recovery-key ~/client-recovery.key   # keep it off the Mac
sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/client:stable \
  --recovery-recipient age1…
sudo morzer secret set subscription_url    # the URLs, one a line
sudo morzer apply
sudo morzer doctor
```

Then check the port as on Linux, step 3 of [Install](index.md#install). It
is on the Mac's own `127.0.0.1:7890`. Another proxy app already on 7890 makes
`apply` refuse the busy port: give dotdash another, such as
`sudo morzer config set port=7891`.

`doctor` warns about two things on every Mac, and both are expected:

- `secrets.ephemeral-storage`: a Mac has no memory-backed filesystem, so
  secrets are on disk, where FileVault covers them;
- `secrets.owner`: the client's secrets name the user that reads them, which
  a Mac doesn't enforce. Each is mounted into the one container that reads
  it.

It fails `secrets.disk-encryption` while FileVault is off, and
`runtime.file-sharing` while `/opt` isn't shared.

## What runs on a Mac

| | On a Mac |
| --- | --- |
| **Proxy port**, the default | yes, on the Mac's `127.0.0.1`, or [shared with the LAN](network.md) |
| [`openflux`](openflux.md) profile | yes |
| [`tun`](tun.md) profile | no: refused |
| [`gateway=true`](tun.md#a-gateway-for-the-lan) | no: it needs `tun`, and its check fails and says so |

`dns_listen`, `dns_server` and `inbound_ports` belong to `tun`, and do nothing
on a Mac.

To share the port, as [Share the proxy port](network.md) says, find the
Mac's address with `ipconfig getifaddr en0` (Wi-Fi). With the macOS firewall
on, allow Docker's incoming connections when it asks.

The `killswitch` container runs on a Mac too. It takes `tun`'s rules out
when that profile is left; on a Mac, where `tun` never runs, it finds none
and idles, in Docker Desktop's VM, not on the Mac.

## Point the Mac at the port

**For the whole Mac**, every app that follows the system's proxy settings,
as browsers and most apps do: System Settings, Network, your network, such
as Wi-Fi, Details, Proxies. Turn on **Web proxy (HTTP)** and **Secure web
proxy (HTTPS)**, each with server `127.0.0.1` and port `7890`, and keep the
default bypass list. The port answers both. Or in Terminal:

```sh
networksetup -listallnetworkservices                 # Wi-Fi, Ethernet, …
sudo networksetup -setwebproxy Wi-Fi 127.0.0.1 7890
sudo networksetup -setsecurewebproxy Wi-Fi 127.0.0.1 7890
# and off again
sudo networksetup -setwebproxystate Wi-Fi off
sudo networksetup -setsecurewebproxystate Wi-Fi off
```

The setting is per network: a Mac on Wi-Fi and Ethernet needs it on each.

**For one app**, in its own proxy settings: SOCKS5 or HTTP, `127.0.0.1`,
port `7890`. Terminal tools read variables:

```sh
export http_proxy=http://127.0.0.1:7890 https_proxy=http://127.0.0.1:7890
export all_proxy=socks5h://127.0.0.1:7890
```

No PAC file is needed: Xray already sends what the
[direct rules](rules.md) name around dotdash, so one proxy for everything is
enough.

## What is weaker than on Linux

- **Only apps set to the proxy go through dotdash.** Apps that ignore the
  proxy settings, and most calls, reach the internet directly, and no kill
  switch holds them back while dotdash is out of reach.
- **Nothing runs before a login.** With FileVault on, Docker Desktop starts
  when its user signs in, and the proxy with it. Until then, apps set to the
  proxy reach nothing.
- **Secrets are on disk**, readable by root and the user who runs Docker
  Desktop. FileVault keeps them from a Mac that is off.

morzer's [Platforms](https://morzecrew.github.io/morzer/latest/explanation/platforms/)
names each way a Mac is a weaker host, and why.
