# On a Mac

On a Mac, dotdash-client runs as a proxy port, with the same
[rules](rules.md) as on Linux. Only apps set to use it go through dotdash.

## What the Mac needs

- **Apple silicon.** Intel Macs are not supported.
- **Docker Desktop**, set to:
    - allow the default Docker socket (Advanced);
    - share `/opt` (Resources, File sharing);
    - start when you sign in (General). The proxy runs only while Docker
      Desktop does.
- **FileVault on.** `init` refuses without it.
- **morzer 0.18.0 or later and `sops` in `/usr/local/bin`.** Not from
  Homebrew: root runs tools only from a directory only root can change. See
  [Installing morzer on a Mac](https://morzecrew.github.io/morzer/latest/get-started/installation/#on-a-mac):

    ```sh
    brew install zstd     # install.sh unpacks with it
    curl -fsSL https://morzecrew.github.io/morzer/install.sh \
      | sudo sh -s -- --dir /usr/local/bin
    ```

## Install

1. [Add a device on the server](../../get-started/client.md) and print its URL.
2. On the Mac:

    ```sh
    morzer secret recipients generate-recovery-key ~/client-recovery.key   # keep it off the Mac
    sudo morzer init --release oci://ghcr.io/morzecrew/dotdash/client:stable \
      --recovery-recipient age1…
    sudo morzer secret set subscription_url    # the URLs, one a line
    sudo morzer apply
    sudo morzer doctor
    ```

3. Check the port on `127.0.0.1:7890`, as in step 3 of
   [Install](../../get-started/client.md#install).

`doctor` warns about `secrets.ephemeral-storage` and `secrets.owner` on every
Mac. Both are expected.

## What runs on a Mac

| | On a Mac |
| --- | --- |
| **Proxy port**, the default | yes, on `127.0.0.1`, or [shared with the LAN](network.md) |
| [`openflux`](openflux.md) profile | yes |
| [`tun`](tun.md) profile | no: refused |
| [`gateway=true`](tun.md#a-gateway-for-the-lan) | no: it needs `tun` |

`dns_listen`, `dns_server` and `inbound_ports` do nothing on a Mac. The
`killswitch` container runs but idles.

To [share the port](network.md), find the Mac's address with
`ipconfig getifaddr en0` (Wi-Fi). If the macOS firewall asks, allow Docker's
incoming connections.

## Point the Mac at the port

**For the whole Mac:**

1. Open System Settings, Network, your network, Details, Proxies.
2. Turn on **Web proxy (HTTP)** and **Secure web proxy (HTTPS)**, both
   `127.0.0.1` port `7890`.
3. Keep the default bypass list.

Or in Terminal:

```sh
networksetup -listallnetworkservices                 # Wi-Fi, Ethernet, …
sudo networksetup -setwebproxy Wi-Fi 127.0.0.1 7890
sudo networksetup -setsecurewebproxy Wi-Fi 127.0.0.1 7890
# and off again
sudo networksetup -setwebproxystate Wi-Fi off
sudo networksetup -setsecurewebproxystate Wi-Fi off
```

Set it on each network the Mac uses, such as Wi-Fi and Ethernet.

**For one app**, set its proxy to SOCKS5 or HTTP, `127.0.0.1`, port `7890`.
Terminal tools read variables:

```sh
export http_proxy=http://127.0.0.1:7890 https_proxy=http://127.0.0.1:7890
export all_proxy=socks5h://127.0.0.1:7890
```

No PAC file is needed. Xray already sends the [direct rules](rules.md) around
dotdash.

## What is weaker than on Linux

- **Only apps set to the proxy go through dotdash.** There is no kill
  switch.
- **Nothing runs before a login**, as Docker Desktop starts at sign-in.
- **Secrets are on disk**, readable by root and the Docker Desktop user.

More in morzer's [Platforms](https://morzecrew.github.io/morzer/latest/explanation/platforms/).

## Troubleshooting

- **`apply` refuses a busy port:** another proxy app holds 7890. Set
  `sudo morzer config set port=7891`.
- **`doctor` fails `secrets.disk-encryption`:** turn FileVault on.
- **`doctor` fails `runtime.file-sharing`:** share `/opt` in Docker Desktop.
