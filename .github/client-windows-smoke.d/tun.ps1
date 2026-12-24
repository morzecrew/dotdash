# The tun profile on Windows: with no proxy settings, a program's connection
# and its DNS lookup go through dotdash, and nothing leaves by the uplink
# around it while Xray runs, IPv6 included; direct rules match names and ask
# dns_server; rules name programs, which proxy mode refuses; Xray killed comes
# back with its TUN; and the profile can be set and unset, each account
# starting on what the other wrote. The kill switch is on beside it, and
# killswitch.ps1's to check. The rig is rig.ps1's.
. "$PSScriptRoot\rig.ps1"

Start-Rig
'http://127.0.0.1:8088/sub' | morzer secret set subscription_url
morzer apply
Wait-For 60 'in proxy mode, the probe port goes through the stand-in' {
  (Get-Plain -With '-x', 'socks5h://127.0.0.1:7891') -like '204 *' -and (Get-ServerLog) -match 'tcp:cp\.cloudflare\.com:443' }
if (-not (Test-Path $cache)) { throw "no cached links in $cache" }

# A rule for a program would match nothing here, as Xray's virtual account
# can't open other accounts' programs: refused, whatever its place.
foreach ($param in 'block_rules', 'proxy_rules', 'direct_rules') {
  foreach ($line in 'PROCESS-NAME,curl.exe', 'process-path,C:\Windows\System32\curl.exe', 'AND,((DOMAIN,a.example),(PROCESS-NAME,curl.exe))') {
    Assert-Refused $param $line 'app rules need the tun profile on Windows: '
  }
}
'ok: in proxy mode, a rule for a program is refused, and changes nothing'

# Global IPv6, which a hosted runner has not.
New-NetIPAddress -InterfaceAlias $uplink -IPAddress 2001:db8::10 -PrefixLength 64 | Out-Null
Start-Sleep 3 # its duplicate address detection

# The oracle sees what leaves directly: without the TUN, the probes do.
$seen = Get-Traffic { Send-Probes; $script:v6 = Get-IPv6Result; Resolve-DnsName example.com -Server $uplinkDns -DnsOnly | Out-Null }
foreach ($to in "$sink.80", "$sink.443", "$sink.53", "$uplinkDns.53") {
  if (-not ($seen -like "* > $to")) { throw "without the TUN, the capture shows no packet to ${to}: $($seen -join '; ')" }
}
if ($v6 -eq 'AccessDenied') { throw 'without the TUN, IPv6 is dropped' }
"ok: without the TUN, the probes leave by $uplink, and IPv6 to it ends in $v6"

# From here on the runner is behind the TUN.
Start-Watchdog 600
Stop-Subscription
morzer config set diagnostics=on
$from = (Get-ClientLog).Length
morzer config set installation.profile=tun
$svc = Get-CimInstance Win32_Service -Filter "Name = '$service'"
if ($svc.StartName -ne 'LocalSystem') { throw "under tun, xray runs as $($svc.StartName)" }
if ((Get-ClientLog $from) -notmatch 'starting on the copy in XRAY_SUBSCRIPTION_CACHE') { throw 'LocalSystem did not start on the links its virtual account cached' }
Start-Subscription
'ok: under tun, xray runs as LocalSystem, on the links its virtual account cached'

Wait-For 30 'the adapter dotdash is up' { (Get-NetAdapter dotdash -ErrorAction Ignore).Status -eq 'Up' }
$address = (Get-NetIPAddress -InterfaceAlias dotdash -AddressFamily IPv4).IPAddress
$dns = (Get-DnsClientServerAddress -InterfaceAlias dotdash -AddressFamily IPv4).ServerAddresses
if ("$address $dns" -ne '198.19.0.1 198.19.0.2') { throw "the adapter has address $address and DNS server $dns" }
$name = "tun-$(Get-Random).example.com"
Wait-For 30 "Windows' lookups get fake addresses" { (Resolve-DnsName $name -Type A -ErrorAction Ignore).IPAddress -like '198.18.*' }
if (Resolve-DnsName $name -Type AAAA -ErrorAction Ignore | Where-Object Type -EQ AAAA) { throw 'an AAAA question got an address' }

Clear-Content "$work\server-access.log"
$plain = ''
Wait-For 60 'a plain request is answered' { ($script:plain = Get-Plain) -like '204 *' }
if ($plain -notlike '204 198.18.*') { throw "a plain request went to $plain, not to a fake address" }
Wait-For 5 'the plain request is in the stand-in''s log' { (Get-ServerLog) -match 'tcp:cp\.cloudflare\.com:443' }
"ok: a plain request, to $($plain.Split()[1]), and its name go through the stand-in server"

# Nothing around it: to an address, to a resolver of the program's own
# choosing, to the uplink's own resolver, nor by IPv6.
$seen = Get-Traffic {
  Send-Probes
  $script:v6 = Get-IPv6Result
  # The capture works under the TUN: the stand-in's own question shows.
  Get-Plain https://www.example.com/ | Out-Null
  $script:around = Resolve-DnsName example.com -Type A -Server $uplinkDns -DnsOnly -QuickTimeout -ErrorAction Ignore
}
if (-not ($seen -like '* > 8.8.8.8.53')) { throw "the capture misses the stand-in's own DNS: $($seen -join '; ')" }
$left = $seen | Where-Object { $_ -notlike '198.19.0.*' -and ($_ -like "* > $sink.*" -or $_ -like "* > $uplinkDns.53") }
if ($left) { throw "left by $uplink around dotdash: $($left -join '; ')" }
if ($around.IPAddress) { throw "$uplink's own resolver, $uplinkDns, answered a program: $($around.IPAddress)" }
if ($v6 -ne 'AccessDenied') { throw "IPv6 by $uplink was not dropped: $v6" }
foreach ($to in 'tcp', 'udp') {
  if ((Get-ServerLog) -notmatch "${to}:198\.51\.100\.10:443") { throw "the stand-in got no $to for the sink: $(Get-ServerLog)" }
}
"ok: under tun, the probes reach the stand-in, and nothing leaves by $uplink around it, by IPv4, DNS or IPv6"
Get-NetConnectionProfile | Format-Table Name, InterfaceAlias, IPv4Connectivity, IPv6Connectivity

# A direct rule matches the name behind the fake address, whose real one
# dns_server gives.
Clear-Content "$work\server-access.log"
morzer config set 'direct_rules=DOMAIN-SUFFIX,cloudflare.com' dns_server=9.9.9.9
$seen = Get-Traffic { Wait-For 60 'a request a direct rule matches is answered' { ($script:plain = Get-Plain) -like '204 *' } }
if ($plain -notlike '204 198.18.*') { throw "a request a direct rule matches went to $plain" }
if ((Get-ServerLog) -match 'cloudflare') { throw 'a request a direct rule matches went through the stand-in' }
if (-not ($seen -like '* > 9.9.9.9.53')) { throw "a direct rule's name was not asked of dns_server: $($seen -join '; ')" }
if ($seen | Where-Object { $_ -notlike '198.19.0.*' -and $_ -like "* > $uplinkDns.53" }) { throw "a direct rule's name was asked of ${uplinkDns}: $($seen -join '; ')" }
morzer config unset direct_rules dns_server
'ok: a direct rule matches a name under fake DNS, and dns_server resolves it'

# Rules for programs: curl.exe is the one they name, and this PowerShell, whose
# folder is none of theirs, the control. "rig curl.exe" is a program at a path
# with spaces.
$rigCurl = 'C:\Program Files\Rig Tools\rig curl.exe'
New-Item -ItemType Directory (Split-Path $rigCurl) | Out-Null
Copy-Item C:\Windows\System32\curl.exe $rigCurl
morzer config set 'block_rules=PROCESS-NAME,curl.exe'
Assert-Answer curl.exe cp.cloudflare.com 'none block-1'
Assert-Answer $rigCurl cp.cloudflare.com '204 default'
Assert-Answer pwsh cp.cloudflare.com '204 default'
morzer config set "block_rules=PROCESS-PATH,C:\Windows\System32\curl.exe`nAND,((PROCESS-PATH,$rigCurl),(DOMAIN-SUFFIX,gstatic.com))"
Assert-Answer curl.exe cp.cloudflare.com 'none block-1'
Assert-Answer $rigCurl www.gstatic.com 'none block-2'
Assert-Answer $rigCurl cp.cloudflare.com '204 default'
Assert-Answer pwsh www.gstatic.com '204 default'
morzer config unset block_rules
# A folder, with forward slashes and its drive in lower case, sent directly:
# asked again once it matches, the stand-in sees nothing of it.
$folder = 'PROCESS-PATH,c:/Program Files/Rig Tools/'
morzer config set "direct_rules=$folder"
Assert-Answer $rigCurl www.gstatic.com '204 direct-1'
Clear-Content "$work\server-access.log"
Assert-Answer $rigCurl www.gstatic.com '204 direct-1'
if ((Get-ServerLog) -match 'tcp:www\.gstatic\.com:80') { throw 'a program a direct rule names went through the stand-in' }
Assert-Answer curl.exe www.gstatic.com '204 default'
Assert-Answer pwsh www.gstatic.com '204 default'
if ((Get-ServerLog) -notmatch 'tcp:www\.gstatic\.com:80') { throw 'programs no rule names did not go through the stand-in' }
'ok: under tun, rules by name, path, folder and AND take curl, and leave PowerShell to dotdash'
# While one is set, the profile stays.
$PSNativeCommandUseErrorActionPreference = $false
$said = (morzer config unset installation.profile 2>&1) -join "`n"
$PSNativeCommandUseErrorActionPreference = $true
if (-not $said.Contains("app rules need the tun profile on Windows: $folder")) { throw "leaving tun with a rule for a program says: $said" }
if ((morzer config get installation.profile) -ne 'tun') { throw 'the refused change of profile was kept' }
Assert-Answer $rigCurl www.gstatic.com '204 direct-1'
morzer config unset direct_rules
$takes = 'PROCESS-PATH takes a full path, such as C:/Tools/curl.exe, or a folder ending in /: '
Assert-Refused block_rules 'PROCESS-NAME,C:\Windows\System32\curl.exe' "PROCESS-NAME takes a program's file name, such as firefox; PROCESS-PATH takes its path: "
Assert-Refused block_rules 'PROCESS-PATH,self/' $takes
Assert-Refused block_rules 'PROCESS-PATH,C:\Program Files\Rig Tools' $takes
Assert-Refused block_rules 'PROCESS-PATH,C:/Windows/System32/curl' $takes
Assert-Refused block_rules 'PROCESS-PATH,C:\\Windows\\System32\\curl.exe' $takes
Assert-Refused block_rules 'AND,((PROCESS-PATH,Rig Tools\rig curl.exe),(DOMAIN,a.example))' $takes
Assert-Refused block_rules 'AND,((PROCESS-NAME,curl.exe),(PROCESS-PATH,C:\Windows\))' 'an AND rule holds at most one domain, one IP, one port and one app condition, as one Xray rule does: '
'ok: a rule for a program that could not match is refused, and so is leaving tun while one is set'

# A time request to a known time server goes directly, one to any other name
# through dotdash. By the log: the runner's network may drop port 123.
# Past the minute a balancer may take to name a link after a start.
# A socket each, as Xray sends all of one's packets by the first one's rule.
foreach ($way in @('time.windows.com', '[time-time.windows.com] so taking detour [time-time.windows.com]'), @('www.example.com', '[default] so taking detour [dotdash-')) {
  $line = [regex]::Escape($way[1]) + "[^\r\n]*" + [regex]::Escape("for [udp:$($way[0]):123]")
  Wait-For 90 "a time request to $($way[0]) goes by $($way[1])" {
    $from = (Get-ClientLog).Length
    $udp = [Net.Sockets.UdpClient]::new()
    $null = $udp.Send([byte[]](@(0x23) + @(0) * 47), 48, $way[0], 123)
    $udp.Dispose()
    Start-Sleep 1
    (Get-ClientLog $from) -match $line
  }
}
'ok: under tun, time requests to known time servers go directly'

# Killed, as in a crash: its TUN goes with it, and SCM starts it again after
# 5 s.
Get-ClientProcess | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Wait-For 4 'with Xray killed, the adapter is gone' { -not (Get-NetAdapter dotdash -ErrorAction Ignore) }
Wait-For 60 'with Xray killed, SCM brings the TUN back' { (Get-NetAdapter dotdash -ErrorAction Ignore).Status -eq 'Up' }
Wait-For 60 'a plain request goes through the TUN again' { (Get-Plain) -like '204 198.18.*' }
'ok: with Xray killed, its TUN goes with it, and comes back'

# No links, as on a fresh install whose subscription doesn't answer: nothing
# goes out. Once it answers, the entrypoint gets it through the sub port,
# directly from Xray's own socket.
Stop-Subscription
Remove-Item $cache
$from = (Get-ClientLog).Length
Restart-Service $service
Wait-For 30 'with no links, the TUN is up' { (Get-NetAdapter dotdash -ErrorAction Ignore).Status -eq 'Up' -and (Get-NetRoute -InterfaceAlias dotdash -DestinationPrefix 0.0.0.0/0 -ErrorAction Ignore) }
$seen = Get-Traffic { Send-Probes; $script:plain = Get-Plain -With '--max-time', '5' }
if ($plain -notlike '000 *') { throw "with no links, a plain request got $plain" }
$left = $seen | Where-Object { $_ -notlike '198.19.0.*' -and $_ -like "* > $sink.*" }
if ($left) { throw "with no links, left by ${uplink}: $($left -join '; ')" }
Start-Subscription
Wait-For 60 'with no links, a plain request goes through once the subscription is back' { (Get-Plain) -like '204 198.18.*' }
if ((Get-ClientLog $from) -notmatch 'accepted tcp:127\.0\.0\.1:8088 \[sub -> direct\]') { throw 'the subscription was not fetched through the sub port, directly' }
'ok: with no links, nothing goes out, and the subscription comes through the sub port'

# Off the profile: the virtual account starts on the links LocalSystem
# cached, and may write over them.
Stop-Subscription
$from = (Get-ClientLog).Length
morzer config unset installation.profile
$svc = Get-CimInstance Win32_Service -Filter "Name = '$service'"
if ($svc.StartName -ne "NT SERVICE\$service" -or $svc.State -ne 'Running') { throw "off the profile, xray is $($svc.State) as $($svc.StartName)" }
if (Get-NetAdapter dotdash -ErrorAction Ignore) { throw 'the adapter outlived the profile' }
if ((Get-ClientLog $from) -notmatch 'starting on the copy in XRAY_SUBSCRIPTION_CACHE') { throw 'the virtual account did not start on the links LocalSystem cached' }
(Get-Content "$work\www\sub" -Raw) -replace 'dotdash-1-standin', 'dotdash-1-renamed' | Set-Content "$work\www\sub"
Start-Subscription
Wait-For 90 'the virtual account wrote the new links to the cache' { (Get-Content $cache -Raw) -match 'dotdash-1-renamed' }
Wait-For 30 'off the profile, a plain request goes out directly' { (Get-Plain) -match '^204 (?!198\.18\.)' }
if ((Resolve-DnsName example.com -Type A).IPAddress -like '198.18.*') { throw "off the profile, Windows' lookups are still fake" }
Wait-For 60 'off the profile, the probe port goes through dotdash' { (Get-Plain -With '-x', 'socks5h://127.0.0.1:7891') -like '204 *' }
morzer config unset diagnostics
'ok: off the profile, the virtual account runs Xray on what LocalSystem left, and the TUN, its routes and its DNS are gone'
Remove-NetIPAddress -InterfaceAlias $uplink -IPAddress 2001:db8::10 -Confirm:$false

'What the entrypoint said of the subscription:'
(Get-ClientLog) -split "`n" -match 'subscription: '
