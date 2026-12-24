# The kill switch on Windows, as the bundle runs it: with the tun profile on
# and Xray down nothing leaves the PC but to the LAN, killswitch and bypass do
# what they say with Xray up and down, and killswitch-off, killswitch=off and
# leaving the profile each leave nothing behind in Windows. What its filters
# hold in every state is the image's own test (platform-images,
# images/xray/smoke-killswitch.ps1). The rig is rig.ps1's, whose stand-in is
# the xray.exe the kill switch lets out.
. "$PSScriptRoot\rig.ps1"

# LAN addresses that nobody has, each given a MAC so that a packet to it
# leaves: link-local, which the kill switch lets through, and a private one,
# which it does not, as on a Mac.
$near6 = 'fe80::20'
$ula = 'fd00:db8::20'

function Wait-Status([string]$Like) { Wait-For 30 "the kill switch answers $Like" { (Get-Status) -like $Like } }
function Get-Status {
  $PSNativeCommandUseErrorActionPreference = $false
  (curl.exe -s -w '%{http_code}' --max-time 5 http://127.0.0.1:7895/) -join ' '
}
# dotdash's objects in the Windows Filtering Platform, and its filters for the
# next boot.
function Get-Objects {
  netsh wfp show state file="$work\state.xml" | Out-Null
  netsh wfp show boottimepolicy file="$work\boot.xml" | Out-Null
  $state = Get-Content "$work\state.xml" -Raw
  [pscustomobject]@{
    Any = [regex]::Matches($state, 'b4f12f2c-').Count
    Boottime = [regex]::Matches($state, '(?s)<filterKey>\{b4f12f2c-[^<]*</filterKey>.{0,300}?<flags numItems="\d+">[^/]*?FWPM_FILTER_FLAG_BOOTTIME').Count
    AtBoot = [regex]::Matches((Get-Content "$work\boot.xml" -Raw), '<valueName>\{b4f12f2c-').Count
  }
}
function Assert-In([string]$When) {
  $n = Get-Objects
  if (-not $n.AtBoot -or $n.AtBoot -ne $n.Boottime) { throw "$When, the kill switch's objects in Windows are $n" }
}
function Assert-Gone([string]$When) {
  $n = Get-Objects
  if ($n.Any -or $n.AtBoot) { throw "$When, some of the kill switch's objects are left in Windows: $n" }
}
# What a program's own connections and lookups send by the uplink.
function Get-Around([scriptblock]$While = { Send-Probes; $null = Resolve-DnsName example.com -Type A -Server $uplinkDns -DnsOnly -QuickTimeout -ErrorAction Ignore }) {
  @(Get-Traffic $While) | Where-Object { $_ -notlike '198.19.0.*' -and ($_ -like "* > $sink.*" -or $_ -like "* > $uplinkDns.53") }
}
function Assert-Held([string]$When) {
  $left = Get-Around
  if ($left) { throw "$When, left by ${uplink}: $($left -join '; ')" }
  $v6 = Get-IPv6Result
  if ($v6 -ne 'AccessDenied') { throw "$When, IPv6 by $uplink was not dropped: $v6" }
}
# Each a LAN's IPv6 address, and how a connection to it ends: TimedOut when it
# left, as nobody answers.
function Get-LanIPv6 {
  $index = (Get-NetAdapter $uplink).ifIndex
  foreach ($to in "$near6%$index", $ula) {
    $socket = [Net.Sockets.Socket]::new('InterNetworkV6', 'Stream', 'Tcp')
    try { if ($socket.ConnectAsync([Net.IPAddress]$to, 80).Wait(3000)) { 'Connected' } else { 'TimedOut' } }
    catch { "$($_.Exception.InnerException.InnerException.SocketErrorCode)" } finally { $socket.Dispose() }
  }
}
# A program that goes by the uplink itself, as a mesh VPN's daemon does.
function Get-Bound([string]$Program, [string]$Url = 'http://1.1.1.1/') {
  $PSNativeCommandUseErrorActionPreference = $false
  & $Program --interface $uplinkAddress -s -o NUL -w '%{http_code}' --max-time 6 $Url
}
# Whether a program's connection to a global IPv6 address leaves.
function Get-ProgramIPv6([string]$Program) {
  $PSNativeCommandUseErrorActionPreference = $false
  & $Program -g -s -o NUL --connect-timeout 3 "http://[$sink6]/"
  @{ 7 = 'dropped'; 28 = 'sent' }[$LASTEXITCODE]
}
function Stop-Xray {
  Stop-Service $service -Force
  Wait-For 15 'the TUN is gone' { -not (Get-NetAdapter dotdash -ErrorAction Ignore) }
}
function Start-Client {
  Start-Service $service
  Wait-For 60 'a plain request goes through the TUN' { (Get-Plain) -like '204 198.18.*' }
}

# The one tun.ps1 started went with its step.
Start-Rig
Restart-Service $service
Wait-For 90 'in proxy mode, the probe port goes through the stand-in' { (Get-Plain -With '-x', 'socks5h://127.0.0.1:7891') -like '204 *' }

$killswitch = $service -replace '\.xray$', '.killswitch'
$uplinkAddress = (Get-NetIPAddress -InterfaceAlias $uplink -AddressFamily IPv4).IPAddress
$around = "$work\around.exe"
Copy-Item (Get-Command curl.exe).Source $around -Force
Start-Watchdog 900
# WSL2, which gets out by a NAT of Windows', past what tells programs apart.
curl.exe -fsSLo "$work\alpine.tgz" https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-minirootfs-3.22.0-x86_64.tar.gz
wsl.exe --import killswitch-smoke "$work\wsl" "$work\alpine.tgz" --version 2 | Out-Null
function Test-Guest {
  $PSNativeCommandUseErrorActionPreference = $false
  wsl.exe -d killswitch-smoke wget -q -T 4 -O /dev/null http://example.com/ 2>&1 | Out-Null
  $LASTEXITCODE -eq 0
}

New-NetIPAddress -InterfaceAlias $uplink -IPAddress 2001:db8::10 -PrefixLength 64 | Out-Null
New-NetIPAddress -InterfaceAlias $uplink -IPAddress fd00:db8::10 -PrefixLength 64 | Out-Null
foreach ($to in $sink6, $near6, $ula) { New-NetNeighbor -InterfaceAlias $uplink -IPAddress $to -LinkLayerAddress 02-00-00-00-00-01 -State Permanent | Out-Null }
Start-Sleep 3 # duplicate address detection

# Off the profile: the service runs, with nothing in Windows.
$svc = Get-CimInstance Win32_Service -Filter "Name = '$killswitch'"
if ($svc.StartName -ne 'LocalSystem' -or $svc.StartMode -ne 'Auto' -or $svc.State -ne 'Running') { throw "the killswitch service is $($svc.State), $($svc.StartMode), as $($svc.StartName)" }
Assert-Gone 'off the profile'

morzer config set installation.profile=tun
Wait-Status 'ok* 200'
Wait-For 60 'under tun, a plain request goes through' { (Get-Plain) -like '204 198.18.*' }
Assert-In 'under tun, for this boot and the next'
$lan = Get-LanIPv6
if ("$lan" -ne 'TimedOut AccessDenied' -or (Get-IPv6Result) -ne 'AccessDenied') { throw "with Xray up, IPv6 to a link-local and a private address ends in $lan, and to a global one in $(Get-IPv6Result)" }
Stop-Xray
Assert-Held 'with Xray stopped'
if ((Get-Plain -With '--max-time', '5') -notlike '000 *') { throw 'with Xray stopped, a plain request is answered' }
$lan = Get-LanIPv6
if ("$lan" -ne 'TimedOut AccessDenied') { throw "with Xray stopped, IPv6 to a link-local and a private address ends in $lan" }
'ok: with Xray stopped, nothing leaves by the uplink but to the LAN, IPv6 included'

# WSL2 goes through dotdash by name, its lookups too, and nowhere without it,
# with nothing around it as Xray is stopped and started.
if (Test-Guest) { throw 'with Xray stopped, WSL2 gets out' }
Start-Client
Wait-For 20 'WSL2 gets out through dotdash' { Test-Guest }
$sender = Start-Process -PassThru -WindowStyle Hidden wsl.exe '-d', 'killswitch-smoke', '-e', 'sh', '-c', "`"while :; do echo x; usleep 200; done | timeout 120 nc -u $sink 447`""
$seen = Get-Traffic { foreach ($i in 1..3) { Start-Sleep 2; Stop-Xray; Start-Client }; Start-Sleep 2; $null = Test-Guest }
$sender | Stop-Process -Force
if (-not ($seen -like "198.19.0.1.* > $sink.447")) { throw 'WSL2 sent nothing into the TUN' }
$left = $seen -like "$uplinkAddress.* > $sink.447"
if ($left) { throw "WSL2 sent by $uplink as Xray was stopped and started: $($left -join '; ')" }
if (-not (Select-String -Quiet -Path "$logs\..\killswitch\killswitch*" -Pattern 'Xray is to stop: guests are held')) { throw 'Xray was stopped with no word to the kill switch' }
Stop-Service $killswitch -Force
if (Test-Guest) { throw 'with the kill switch stopped and Xray up, WSL2 gets out' }
Start-Service $killswitch
Wait-Status 'ok* 200'
Wait-For 20 'WSL2 gets out through dotdash again' { Test-Guest }
Stop-Xray
wsl.exe --shutdown
'ok: WSL2 goes through dotdash while Xray and the kill switch run, and nowhere else'

# A wrong bypass is refused and undone; morzer waits as long as the check may
# fail before it says so.
$PSNativeCommandUseErrorActionPreference = $false
morzer config set 'bypass=mark:0x80000'
if ($LASTEXITCODE -eq 0) { throw 'config set takes a bypass that is not an entry on Windows' }
morzer config set "bypass=app:$work\gone.exe"
if ($LASTEXITCODE -eq 0) { throw 'config set takes a bypass whose program is not there' }
$PSNativeCommandUseErrorActionPreference = $true
Wait-Status 'ok* 200'
'ok: config set refuses a wrong bypass'

# app: the program it names, by the uplink, and no other, with Xray up and
# down; no DNS of its own.
morzer config set "bypass=app:$around"
Start-Client
foreach ($state in 'up', 'down') {
  if ($state -eq 'down') { Stop-Xray }
  if ((Get-Bound $around) -ne '301') { throw "with Xray $state, the program bypass names cannot go by $uplink" }
  if ((Get-Bound curl.exe) -ne '000') { throw "with Xray $state, bypass lets another program go by $uplink" }
  $seen = Get-Traffic { Get-Bound $around "http://${uplinkDns}:53/" }
  if ($seen -like "$uplinkAddress.* > $uplinkDns.53") { throw "with Xray $state, the program bypass names sends DNS by $uplink" }
  $v6 = Get-ProgramIPv6 $around
  if ($v6 -ne @{ up = 'dropped'; down = 'sent' }[$state]) { throw "with Xray $state, the IPv6 of the program bypass names is $v6" }
}
Assert-Held "with bypass and Xray down"
"ok: bypass's app: lets that program go by the uplink, with Xray up and down, but for its DNS, and its IPv6 while Xray is up"

# tailscale: a stand-in for its daemon, where it is installed, and for its
# network, whose addresses here lead out by the uplink. Its resolver answers
# Windows' own lookups for ts.net.
$tailscale = New-Item -ItemType Directory "$env:ProgramFiles\Tailscale"
Copy-Item $around "$tailscale\tailscaled.exe"
New-NetRoute -InterfaceAlias $uplink -DestinationPrefix 100.64.0.0/10 -NextHop (Get-NetRoute -InterfaceAlias $uplink -DestinationPrefix 0.0.0.0/0).NextHop | Out-Null
morzer config set bypass=tailscale
Start-Client
foreach ($state in 'up', 'down') {
  if ($state -eq 'down') { Stop-Xray }
  if ((Get-Bound "$tailscale\tailscaled.exe") -ne '301') { throw "with Xray $state, bypass's tailscale does not let tailscaled.exe out" }
  $seen = Get-Traffic { foreach ($to in '100.100.100.100', '100.64.0.1') { $null = Resolve-DnsName a.ts.net -Type A -Server $to -DnsOnly -QuickTimeout -ErrorAction Ignore } }
  if (-not ($seen -like "$uplinkAddress.* > 100.100.100.100.53")) { throw "with Xray $state, Windows' lookup does not reach 100.100.100.100: $($seen -join '; ')" }
  if ($seen -like '* > 100.64.0.1.53') { throw "with Xray $state, DNS goes to another address of the tailnet" }
}
Assert-Held "with bypass's tailscale and Xray down"
morzer config unset bypass
Remove-NetRoute -InterfaceAlias $uplink -DestinationPrefix 100.64.0.0/10 -Confirm:$false
Remove-Item -Recurse -Force $tailscale
"ok: bypass's tailscale lets tailscaled.exe out, and names under ts.net to 100.100.100.100, with Xray up and down"

# killswitch-off: nothing left, until the client is restarted.
Stop-Xray
morzer task run killswitch-off --output
Assert-Gone 'after killswitch-off'
if (-not (Get-Around)) { throw 'after killswitch-off, the probes still do not leave' }
Start-Client # the TUN's coming and going puts nothing back
Assert-Gone 'after killswitch-off and a start of Xray'
Wait-Status '* 503'
morzer restart killswitch
Wait-Status 'ok* 200'
Assert-In 'after morzer restart killswitch'
'ok: killswitch-off leaves nothing in Windows, and morzer restart killswitch puts it back'

# morzer stop leaves it, as on Linux and a Mac.
morzer stop
Assert-Held 'after morzer stop'
morzer start
Wait-For 60 'after morzer start, a plain request goes through' { (Get-Plain) -like '204 198.18.*' }
'ok: after morzer stop, nothing leaves until morzer start'

# killswitch=off: with Xray up, IPv6 is still Xray's to hold, but the LAN's;
# with it down, everything leaves.
morzer config set killswitch=off
Wait-Status 'ok* 200'
Assert-Gone 'with killswitch=off'
$lan = Get-LanIPv6
if ("$lan" -ne 'TimedOut TimedOut' -or (Get-IPv6Result) -ne 'AccessDenied') { throw "with killswitch=off and Xray up, IPv6 to a link-local and a private address ends in $lan, and to a global one in $(Get-IPv6Result)" }
Stop-Xray
if (-not (Get-Around)) { throw 'with killswitch=off and Xray down, the probes do not leave' }
morzer config unset killswitch
Wait-Status 'ok* 200'
Assert-Held 'with killswitch back on and Xray down'
'ok: killswitch=off takes it out of Windows, and on puts it back'

# Removed before killswitch-off, the filters stay, and the guide's PowerShell
# takes them out: here with the service stopped, as if it were gone.
Stop-Service $killswitch -Force
Assert-Held 'with both services stopped'
$guide = Get-Content "$PSScriptRoot\..\..\pages\docs\guides\client\windows.md" -Raw
$way = [regex]::Match($guide, '(?s)```powershell\r?\n(\s*Add-Type.*?)```').Groups[1].Value
if (-not $way) { throw 'the guide has no way out' }
$way -replace '(?m)^    ', '' | Set-Content "$work\way-out.ps1"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$work\way-out.ps1"
Assert-Gone "after the guide's way out"
if (-not (Get-Around)) { throw "after the guide's way out, the probes do not leave" }
"ok: with no killswitch.exe to run, the guide's PowerShell takes the filters out"

Start-Service $killswitch
Wait-Status 'ok* 200'
Start-Client
morzer config unset installation.profile
Wait-Status 'ok* 200'
Assert-Gone 'off the profile again'
Wait-For 30 'off the profile, a plain request goes out directly' { (Get-Plain) -match '^204 (?!198\.18\.)' }
'ok: leaving the tun profile takes the kill switch out of Windows'
foreach ($to in '2001:db8::10', 'fd00:db8::10') { Remove-NetIPAddress -InterfaceAlias $uplink -IPAddress $to -Confirm:$false }
