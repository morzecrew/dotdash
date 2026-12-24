# On Windows

On Windows, dotdash-client runs natively as a Windows service, with no Docker.
As on Linux, a proxy port takes the same [rules](rules.md), and under the
`tun` profile a TUN sends every connection of the PC through dotdash, behind
a [kill switch](#the-kill-switch), and rules can [name a
program](rules.md#rules-for-a-program) too.

!!! warning "Before removing it"
    Under `tun`, turn the kill switch off [before removing
    dotdash-client](#stop-and-remove). Its block outlives a reboot and the
    client itself.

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

1. [Add a device on the server](../../get-started/client.md#install) and print its URL.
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
While BitLocker is off, `doctor` warns about `secrets.disk-encryption`, or fails
it on morzer 0.28; everything else works as usual.

## What runs

Two Windows services, which `Get-Service Morzer.*` lists:

- **`Morzer.<installation>.killswitch`** starts with Windows, as LocalSystem.
  It holds the [kill switch](#the-kill-switch) under `tun`, and takes it out
  otherwise.
- **`Morzer.<installation>.xray`** starts once the kill switch answers. As a
  proxy port, it runs Xray under its own virtual account, which has no
  password and may write only its own log folder. Under `tun` it runs as
  LocalSystem, which has the whole PC: making a network adapter, its routes
  and its filters takes that.

The Linux client's `gateway`, `dns_listen`, `inbound_ports` and
[`openflux`](openflux.md) aren't on Windows.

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
- **No other program's IPv6 leaves the PC**, but to link-local addresses on the
  LAN. The adapter takes IPv4 only. Names get no IPv6 address, so apps use
  IPv4, and Windows blocks the rest. Xray's own links may use IPv6.

When Xray stops, the adapter and its routes go with it, and the
[kill switch](#the-kill-switch) holds everything back until it returns.

## The kill switch

Under `tun`: filters in the Windows Filtering Platform, the layer Windows
Firewall is built on. They let through:

- the adapter `dotdash` and the loopback;
- the `xray.exe` dotdash runs;
- what [`bypass`](#a-mesh-vpn) names;
- DNS to `100.100.100.100`, a [mesh VPN](#a-mesh-vpn)'s resolver;
- DHCP and the LAN: the private ranges, link-local and multicast. Windows
  Firewall still decides what the LAN may reach on this PC.

Everything else is dropped, in both directions, DNS to any other server
included, your router's too. So nothing leaves around dotdash:

- while Xray restarts, on a new subscription or after a crash;
- during an update of dotdash-client;
- after `morzer stop`;
- when Windows starts, from before any program runs until Xray is up;
- over a connection that was open before you set the profile.

`doctor` checks it as `killswitch-windows`, and `morzer logs killswitch` says
what it did. To turn it off and on:

```powershell
morzer config set killswitch=off    # traffic leaves directly while Xray is down
morzer config set killswitch=on
```

When Xray can't start, so no `apply` finishes, take the filters out until
Windows, or the service, next starts:

```powershell
morzer task run killswitch-off --output
morzer restart killswitch                  # puts them back
```

### Virtual machines, WSL and a hotspot

WSL2, and a virtual machine on the Default Switch, a NAT or an internal switch,
go through dotdash while Xray runs, and nowhere while it doesn't. There's
nothing to set. Only their IPv4 gets through, as only that enters the TUN.

They stop as fast as this PC's own programs: in 260 kills and crashes of Xray on
a Windows 11 virtual machine, with WSL2 or a machine on the Default Switch
sending all along, not one packet left around dotdash (0 ms). The tests fail
above 10 ms. The one exception is something killing Xray and the kill switch in
the same instant: 1 of 25 such kills let WSL2 send for 80 ms.

These are different:

- **WSL2's `mirrored` network mode** gets nowhere, with Xray up too: as Xray
  starts, Windows would send its traffic around dotdash for up to half a second.
  Use WSL2's default mode, or `networkingMode=virtioproxy` under `[wsl2]` in
  `%UserProfile%\.wslconfig`, then run `wsl --shutdown`.
- **A hotspot, or Internet Connection Sharing:** leave it off. While Windows
  shares this PC's connection, nothing gets out through dotdash, from this PC
  either.
- **A Windows container** reaches your network and no further, unless it runs
  with Hyper-V isolation.
- **DNS to your router** from WSL2 or a virtual machine leaves around dotdash
  while Xray runs, where this PC's own is blocked. By default they ask this PC,
  which asks dotdash: don't give them a resolver of your own network.
- **A network this PC has a route of its own to**, such as another VPN's: what
  WSL2 or a virtual machine sends there goes there, around dotdash.

!!! warning "What the kill switch can't hold"
    - **A virtual machine on an external virtual switch.** It has a place of
      its own on your network, and never goes through dotdash.
    - **A program with a network driver of its own**, such as a packet
      injector.
    - **A virtual switch whose adapter you gave a MAC address by hand**, and a
      hotspot turned on while the kill switch's service is stopped.

## A mesh VPN

Tailscale works beside dotdash-client under `tun` once `bypass` lets it out.
Without that, the kill switch drops it, as it goes out by the Ethernet or
Wi-Fi connection itself.

```powershell
morzer config set bypass=tailscale
morzer doctor
```

- **Tailscale's own traffic leaves directly**, with Xray up or down: that of
  `tailscaled.exe`, where Tailscale's installer puts it. Its control server,
  relays and peers see the PC's own address. Its own names, under
  `tailscale.com` and `tailscale.io`, get real addresses from `dns_server`.
- **The tailnet is reachable** from any app, `100.64.0.0/10` and
  `fd7a:115c:a1e0::/48`, and Tailscale answers names under `ts.net`.
- **Everything else goes through dotdash**, and stops while Xray is down.

Another program that goes out by the network connection itself is let out by
its full path, one entry a line:

```powershell
morzer config set 'bypass=app:C:\Program Files\Example\example.exe'
```

- While Xray runs, only a program that picks the network connection itself
  goes around dotdash, and by IPv4 alone. The rest of what it sends goes
  through dotdash as any app's does.
- Its DNS doesn't: names it looks up get fake addresses, which lead through
  dotdash.
- **A wrong entry is refused**, a program that isn't there among them.
  Uninstall a program that `bypass` names, and nothing at all goes around
  dotdash until you take its line out: `doctor` says so.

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

`morzer stop` stops the services and `morzer start` brings them back. While
they are stopped, apps set to the proxy can't get out until you turn the proxy
setting off. Under `tun` nothing gets out but to the LAN, after a reboot too:
to use the PC without dotdash, set `installation.profile` back first.

To remove dotdash-client:

1. Turn Windows' proxy setting off, and remove the firewall rule if you
   added one:

    ```powershell
    Remove-NetFirewallRule -DisplayName 'dotdash-client proxy'
    ```

2. Take the kill switch out:

    ```powershell
    morzer task run killswitch-off --output
    ```

3. Remove the installation. `morzer status` shows its id:

    ```powershell
    morzer installation remove --force --purge --confirm <installation id>
    ```

`--purge` removes the data and the logs too. Keep it: Xray's log folder also
holds the config it last ran on, secrets included, and without `--purge` it
stays on the disk. If you used `tun`, Wintun's driver stays in Windows' driver
store, unused.

### Removed first, and cut off

If you removed dotdash-client with the kill switch still in, the PC reaches
nothing but its LAN, and the program that takes it out is gone. In PowerShell
as administrator, with no network needed:

```powershell
Add-Type -Namespace Wfp -Name Api -MemberDefinition @'
[DllImport("fwpuclnt.dll")] public static extern uint FwpmEngineOpen0(IntPtr s, uint a, IntPtr i, IntPtr n, out IntPtr e);
[DllImport("fwpuclnt.dll")] public static extern uint FwpmFilterDeleteByKey0(IntPtr e, ref Guid k);
[DllImport("fwpuclnt.dll")] public static extern uint FwpmSubLayerDeleteByKey0(IntPtr e, ref Guid k);
[DllImport("fwpuclnt.dll")] public static extern uint FwpmProviderDeleteByKey0(IntPtr e, ref Guid k);
'@
$e = [IntPtr]::Zero
$null = [Wfp.Api]::FwpmEngineOpen0(0, 10, 0, 0, [ref]$e)
function Get-Key($n) { [guid]('b4f12f2c-{0:x4}-4e77-a00b-bde370e4a4cb' -f $n) }
256..511 | ForEach-Object { $k = Get-Key $_; $null = [Wfp.Api]::FwpmFilterDeleteByKey0($e, [ref]$k) }
$k = Get-Key 1; $null = [Wfp.Api]::FwpmSubLayerDeleteByKey0($e, [ref]$k)
$k = Get-Key 0; '{0:x}' -f [Wfp.Api]::FwpmProviderDeleteByKey0($e, [ref]$k)   # 0, or 80320005 when none was there
```

Everything works again at once; if it doesn't, restart the PC. To get the text
to the PC, use a USB stick, or read this page on a phone.

## Troubleshooting

- **`apply` refuses a busy port:** another proxy app holds 7890. Set
  `morzer config set port=7894`; dotdash-client keeps 7891, 7892, 7893
  and 7895 for itself.
- **`init` or `doctor` fails `secrets.disk-encryption`:** BitLocker is off,
  or has no key protector. Run the three commands in
  [What Windows needs](#what-windows-needs), or go on
  [without BitLocker](#without-bitlocker).
- **Nothing gets out through the port:** `morzer logs xray` shows what Xray
  and its subscription said. `morzer task run links --output` lists each link
  and its last probe.
- **Under `tun`, nothing gets out:** `morzer logs xray` says what Xray can't
  reach. `morzer config unset installation.profile` takes the adapter and the
  kill switch away, once no rule names a program. If Mobile Hotspot or Internet
  Connection Sharing is on, turn it off: Windows then sends Xray's own
  connections into the adapter, and `morzer logs xray` says
  `forwarding is on`.
- **Under `tun`, `.lan` names don't resolve:** set `dns_server` to your router
  ([above](#the-whole-pc)).
- **An antivirus quarantines `xray.exe`:** it isn't code-signed, which some
  antivirus software flags. Allow `xray.exe`, `xray-entrypoint.exe` and
  `killswitch.exe` under
  `%ProgramData%\morzer\opt\<installation>\images`, then `morzer apply`.
  `wintun.dll` beside them is Wintun's own, signed by WireGuard LLC.
- **The clock drifts:** under `tun`, this prints errors rather than how far off
  the clock is:

    ```powershell
    w32tm /stripchart /computer:time.windows.com /samples:3 /dataonly
    ```

    The client asks [well-known time servers](tun.md#the-clock) directly. On
    release 0.42 or earlier, or for another time server, add it to
    `direct_rules` yourself, with `morzer config edit direct_rules`. These two
    are the ones Windows offers, the first by default:

    ```text
    AND,((DOMAIN-SUFFIX,time.windows.com),(DST-PORT,123))
    AND,((DOMAIN-SUFFIX,time.nist.gov),(DST-PORT,123))
    ```

    Then run `w32tm /resync`. `w32tm /query /peers` says which server this PC
    asks. If the first command still prints errors, your own network blocks port
    123. Take the lines out once you update: they come before the client's own
    rules, which [let less out](tun.md#the-clock).

- **The time zone:** `morzer task run location --output` compares this PC's time
  zone with the exit's, and prints the `Set-TimeZone` command that would
  match it.
