# On Windows

On Windows, dotdash-client runs natively as a Windows service, with no Docker.
As on Linux, a proxy port takes the same [rules](rules.md), and under the
`tun` profile a TUN sends every connection of the PC through dotdash, and
rules can [name a program](rules.md#rules-for-a-program) too.

!!! warning "No kill switch yet"
    Under `tun`, while Xray is down, every app goes out directly: from when
    Windows starts until Xray does, for some seconds while it restarts, and
    after `morzer stop`.

## What Windows needs

- **Windows 10 1809 or later, or Windows 11, on amd64.** Arm isn't supported.
- **BitLocker on** for `C:`. `init` refuses without it, unless you
  [allow an unencrypted disk](#without-bitlocker). Windows Home and Pro
  encrypt `C:` during setup but leave it with no key protector, which counts
  as off. In PowerShell as administrator:

    ```powershell
    Enable-BitLocker -MountPoint C: -TpmProtector
    Add-BitLockerKeyProtector -MountPoint C: -RecoveryPasswordProtector   # keep the recovery password off this PC
    Resume-BitLocker -MountPoint C:
    ```

- **morzer 0.28.0 or later, and `sops.exe` beside `morzer.exe`.** See
  [Installing morzer on Windows](https://morzecrew.github.io/morzer/latest/get-started/installation/#on-windows).
  `-RequireSignature` needs `minisign` on `PATH`:

    ```powershell
    irm https://morzecrew.github.io/morzer/install.ps1 -OutFile install.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Version 0.28.0 -RequireSignature

    $sops = '3.13.3'
    $base = "https://github.com/getsops/sops/releases/download/v$sops"
    irm "$base/sops-v$sops.amd64.exe" -OutFile sops.exe
    irm "$base/sops-v$sops.checksums.txt" -OutFile sops.checksums.txt
    $want = ((Select-String -Path sops.checksums.txt -Pattern " sops-v$sops.amd64.exe$").Line -split ' ')[0]
    if ((Get-FileHash sops.exe).Hash -ne $want) { throw 'sops.exe does not match its checksum' }
    Move-Item sops.exe "$env:ProgramFiles\morzer\sops.exe"
    ```

- **Under `tun`, no other VPN or TUN app running.** Two of them fight over
  the routes and the DNS.

Run every `morzer` command below in PowerShell opened with **Run as
administrator**. Open a new one after installing morzer, so it finds
`morzer.exe` on `PATH`.

## Install

1. [Add a device on the server](../../get-started/client.md) and print its URL.
2. On the PC:

    ```powershell
    morzer secret recipients generate-recovery-key $HOME\client-recovery.key   # keep it off this PC
    morzer init --release oci://ghcr.io/morzecrew/dotdash/client:stable `
      --recovery-recipient age1…
    morzer secret set subscription_url    # the URLs, one a line
    morzer apply
    morzer doctor
    ```

3. For every connection of the PC, not just the proxy port's:

    ```powershell
    morzer config set installation.profile=tun
    morzer config unset installation.profile     # back to the proxy port alone
    ```

4. Check the way out:

    ```powershell
    curl.exe -x socks5h://127.0.0.1:7890 -sI https://www.example.com   # through the proxy port
    curl.exe -sI https://www.example.com                               # under tun, with no proxy
    Resolve-DnsName www.example.com                                    # under tun, an address in 198.18.0.0/16
    ```

`doctor` warns about `secrets.ephemeral-storage` and `secrets.owner` on every
Windows PC. Both are expected: Windows keeps the rendered secrets on disk,
which is why morzer asks for BitLocker.

### Without BitLocker

To run on a disk that isn't encrypted, add `--allow-unencrypted-disk` to
`morzer init`. On a PC that already has dotdash-client:

```powershell
morzer config set secrets.allow_unencrypted_disk=true
```

Anyone who gets hold of the disk can then read every secret on it, the
subscription URL included. If that happens, remove the device on the server.
`doctor` keeps failing `secrets.disk-encryption` while BitLocker is off;
everything else works as usual.

## What runs

One Windows service, `Morzer.<installation>.xray`, which `Get-Service
Morzer.*` lists. As a proxy port, it runs Xray under its own virtual account,
which has no password and may write only its own log folder. Under `tun` it
runs as LocalSystem, which has the whole PC: making a network adapter, its
routes and its filters takes that.

The Linux client's `gateway`, `dns_listen`, `inbound_ports` and
[`openflux`](openflux.md) aren't on Windows. `killswitch` and `bypass` aren't
yet: setting them changes nothing here.

## The whole PC

Under `tun`, Xray makes a network adapter, `dotdash`, that takes every IPv4
connection of the PC but those to its own networks, such as the LAN's
printers and shares. While Xray runs:

- **DNS goes through dotdash.** Windows asks the adapter's DNS server,
  `198.19.0.2`. Names get fake addresses, and the server resolves them. A
  program that asks another server gets the same answers, and a question to
  one on the LAN, such as your router, is blocked.
- **`dns_server` (`1.1.1.1`) answers directly** for what
  [direct rules](rules.md) send around dotdash, and for `.lan`, `.local` and
  `.home.arpa` names. For the LAN's own names, set it to your router:

    ```powershell
    morzer config set dns_server=192.168.1.1
    ```

- **dotdash's servers are looked up with the PC's own DNS servers**, those of
  its Ethernet or Wi-Fi connection, not with `dns_server`. Where those don't
  resolve them, change them in Windows' settings.
- **IPv6 doesn't leave the PC.** The adapter takes IPv4 only. Names get no IPv6
  address, so apps use IPv4, and Windows blocks the rest, IPv6 on the LAN
  included.

When Xray stops, the adapter, its routes and the blocks go with it, and
[traffic leaves directly](#on-windows).

A program that binds its connections to the Ethernet or Wi-Fi connection
itself goes around the adapter, as a mesh VPN such as Tailscale does.

## The proxy port

`127.0.0.1:7890`, SOCKS5 and HTTP. dotdash-client doesn't change Windows'
proxy settings, so set it yourself.

Under `tun` no app needs it.

**For apps that follow Windows' proxy setting**, such as Edge and Chrome:

1. Open **Settings**, then **Network & internet**, then **Proxy**.
2. Under **Manual proxy setup**, next to **Use a proxy server**, select
   **Set up**. On Windows 10 the fields are on the page itself.
3. Turn on **Use a proxy server**, and set **Proxy IP address** to
   `127.0.0.1` and **Port** to `7890`.
4. Tick **Don't use the proxy server for local (intranet) addresses**, then
   **Save**.

To stop, turn **Use a proxy server** off on the same page.

**For one app**, give it the proxy in its own settings, such as Firefox's
**Network Settings**, or for a command line in one PowerShell window:

```powershell
$env:HTTPS_PROXY = 'http://127.0.0.1:7890'
$env:HTTP_PROXY  = 'http://127.0.0.1:7890'
```

### Share it with the LAN

As on Linux ([Share the proxy port](network.md)), the port then asks for the
user `dotdash` and the `proxy_password` secret:

```powershell
morzer config set listen=0.0.0.0
New-NetFirewallRule -DisplayName 'dotdash-client proxy' -Direction Inbound -Protocol TCP -LocalPort 7890 -Profile Private -Action Allow
morzer task run proxy-config --output '--' 192.0.2.10   # this PC's LAN address
```

The firewall rule lets devices on a private network in. Quote `'--'`, so
that PowerShell passes it on to morzer.

## Stop and remove

`morzer stop` stops the service and `morzer start` brings it back. While it is
stopped, apps set to the proxy can't get out until you turn the proxy setting
off, and under `tun` every other app goes out directly.

To remove dotdash-client:

1. Turn Windows' proxy setting off, and remove the firewall rule if you
   added one:

    ```powershell
    Remove-NetFirewallRule -DisplayName 'dotdash-client proxy'
    ```

2. Remove the installation. `morzer status` shows its id:

    ```powershell
    morzer installation remove --force --purge --confirm <installation id>
    ```

`--purge` removes the data and the logs too. Keep it: Xray's log folder also
holds the config it last ran on, secrets included, and without `--purge` it
stays on the disk. If you used `tun`, Wintun's driver stays in Windows' driver
store, unused.

## Troubleshooting

- **`apply` refuses a busy port:** another proxy app holds 7890. Set
  `morzer config set port=7894`; Xray keeps 7891, 7892 and 7893 for itself.
- **`init` or `doctor` fails `secrets.disk-encryption`:** BitLocker is off,
  or has no key protector. Run the three commands in
  [What Windows needs](#what-windows-needs), or go on
  [without BitLocker](#without-bitlocker).
- **Nothing gets out through the port:** `morzer logs xray` shows what Xray
  and its subscription said. `morzer task run links --output` lists each link
  and its last probe.
- **Under `tun`, nothing gets out:** `morzer config unset installation.profile`
  takes the adapter away, once no rule names a program. If Mobile Hotspot or Internet Connection Sharing is
  on, turn it off: Windows then sends Xray's own connections into the adapter,
  and `morzer logs xray` says `forwarding is on`.
- **Under `tun`, `.lan` names don't resolve:** set `dns_server` to your router
  ([above](#the-whole-pc)).
- **An antivirus quarantines `xray.exe`:** it isn't code-signed, which some
  antivirus software flags. Allow `xray.exe` and `xray-entrypoint.exe` under
  `%ProgramData%\morzer\opt\<installation>\images`, then `morzer apply`.
  `wintun.dll` beside them is Wintun's own, signed by WireGuard LLC.
- **The clock:** `morzer task run location --output` compares this PC's time
  zone with the exit's, and prints the `Set-TimeZone` command that would
  match it.
