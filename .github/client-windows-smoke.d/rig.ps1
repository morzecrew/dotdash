# What a real PC has and a hosted Windows runner does not: a dotdash server
# and a subscription to its link, natively on the runner's loopback, as the
# Mac's rig has them (.github/client-mac-smoke.d/pre-apply/10-server.sh); and
# a way to see what leaves by the runner's own interface, the uplink.
# Dot-sourced by the checks beside it.
#
# The stand-in is the xray.exe of the payload morzer unpacked for the client.
# Its link is plain VLESS on loopback: the links' own transports are the Linux
# client's tests' to check. Its way out is bound to the uplink, outside the
# client's TUN, which would loop it back, and it asks 8.8.8.8 itself, as the
# TUN's answers are fake. What it is asked to reach is in server-access.log.
# It drops the sink, 198.51.100.10, an address with no route but the default:
# so a packet to it on the uplink left around dotdash.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$work = "$env:RUNNER_TEMP\client-windows-rig"
$sink = '198.51.100.10'
$sink6 = '2001:db8::20'
$uplink = (Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Where-Object InterfaceAlias -NE dotdash |
  Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1).InterfaceAlias
$uplinkDns = (Get-DnsClientServerAddress -InterfaceAlias $uplink -AddressFamily IPv4).ServerAddresses[0]
$service = (Get-Service 'Morzer.*.xray').Name
$logs = "$env:ProgramData\morzer\var\lib\$($service.Split('.')[1])\logs\xray"
$cache = "$logs\data\subscription_url.json"

function Wait-For([int]$Seconds, [string]$What, [scriptblock]$Test) {
  $end = (Get-Date).AddSeconds($Seconds)
  while (-not (& $Test)) {
    if ((Get-Date) -gt $end) { throw "after $Seconds s, still not: $What" }
    Start-Sleep -Milliseconds 500
  }
}

# The client's log, from a position in it that (Get-ClientLog).Length gave.
# Joined, as Get-Content -Raw gives a file that grows as it is read in two pieces.
function Get-ClientLog([int]$From = 0) { (-join (Get-Content "$logs\xray.log" -Raw)).Substring($From) }
function Get-ServerLog { if (Test-Path "$work\server-access.log") { -join (Get-Content "$work\server-access.log" -Raw) } else { '' } }

# The client's own Xray and its entrypoint, not the stand-in, which is the
# same xray.exe.
function Get-ClientProcess {
  $entrypoint = Get-CimInstance Win32_Process -Filter "Name = 'xray-entrypoint.exe'"
  $entrypoint
  if ($entrypoint) { Get-CimInstance Win32_Process -Filter "Name = 'xray.exe' AND ParentProcessId = $($entrypoint.ProcessId)" }
}

function Start-Rig {
  New-Item -ItemType Directory -Force "$work\www" | Out-Null
  $xray = (Get-Item "$env:ProgramData\morzer\opt\*\images\xray\*\xray.exe").FullName
  $id = [guid]::NewGuid().ToString()
  @{
    log = @{ loglevel = 'warning'; access = "$work\server-access.log" }
    dns = @{ servers = @('8.8.8.8') }
    inbounds = @(@{ listen = '127.0.0.1'; port = 9443; protocol = 'vless'
        settings = @{ clients = @(@{ id = $id }); decryption = 'none' } })
    outbounds = @(
      @{ tag = 'out'; protocol = 'freedom'; streamSettings = @{ sockopt = @{ interface = $uplink; domainStrategy = 'ForceIPv4' } } }
      @{ tag = 'local'; protocol = 'freedom'; settings = @{ finalRules = @(@{ action = 'allow'; ip = @('127.0.0.0/8') }) } }
      @{ tag = 'sink'; protocol = 'freedom'; settings = @{ firewall = @(@{ action = 'block'; delay = 0; logLevel = 'none' }) } })
    routing = @{ rules = @(@{ ip = @('127.0.0.0/8'); outboundTag = 'local' }, @{ ip = @($sink); outboundTag = 'sink' }) }
  } | ConvertTo-Json -Depth 9 | Set-Content "$work\server.json"
  @{ outbounds = @(@{ tag = 'dotdash-1-standin'; protocol = 'vless'
        settings = @{ address = '127.0.0.1'; port = 9443; id = $id; encryption = 'none' }
        streamSettings = @{ network = 'raw' } }) } | ConvertTo-Json -Depth 9 | Set-Content "$work\www\sub"
  Start-Process $xray 'run', '-c', "$work\server.json" -WindowStyle Hidden `
    -RedirectStandardOutput "$work\server.log" -RedirectStandardError "$work\server.err"
  Start-Subscription
  Wait-For 20 'the stand-in server listens' { Get-NetTCPConnection -State Listen -LocalPort 9443 -ErrorAction Ignore }
}

function Start-Subscription {
  Start-Process python '-I', '-m', 'http.server', '8088', '--bind', '127.0.0.1', '--directory', "$work\www" -WindowStyle Hidden `
    -RedirectStandardOutput "$work\sub.log" -RedirectStandardError "$work\sub.err"
  Wait-For 20 'the subscription is served' { Get-NetTCPConnection -State Listen -LocalPort 8088 -ErrorAction Ignore }
}
function Stop-Subscription {
  Get-NetTCPConnection -State Listen -LocalPort 8088 | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
}

# While the TUN is up, the runner's own new connections go through it and the
# stand-in, and with it down the kill switch drops them: were one to break, no
# log would reach GitHub. So after a while, whatever else happens, the client's
# services are stopped and the kill switch's filters taken out.
function Start-Watchdog([int]$Seconds) {
  $killswitch = (Get-Item "$env:ProgramData\morzer\opt\*\images\xray\*\killswitch.exe").FullName
  Start-Process pwsh '-NoProfile', '-Command', "Start-Sleep $Seconds; Stop-Service '$service', '$($service -replace '\.xray$', '.killswitch')' -Force; Get-Process xray-entrypoint, xray -ErrorAction Ignore | Stop-Process -Force; & '$killswitch' off" -WindowStyle Hidden
}

# A request by a program that knows of no proxy: "<status> <address it went to>".
function Get-Plain([string]$Url = 'https://cp.cloudflare.com/generate_204', [string[]]$With = @()) {
  $PSNativeCommandUseErrorActionPreference = $false
  curl.exe --ssl-no-revoke -s -o NUL -w '%{http_code} %{remote_ip}' --max-time 15 @With $Url
}

# To the sink, from plain sockets: TCP to 80 and 443, UDP to 443, and a DNS
# question to 53. A TCP connection that opens sends a few bytes, as Xray asks
# the server for nothing before it has some.
function Send-Probes {
  $question = [byte[]](0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 4, 115, 105, 110, 107, 4, 116, 101, 115, 116, 0, 0, 1, 0, 1)
  foreach ($port in 80, 443) {
    $tcp = [Net.Sockets.TcpClient]::new()
    try { if ($tcp.ConnectAsync($sink, $port).Wait(1500)) { $tcp.GetStream().Write($question); Start-Sleep 1 } } catch { Write-Verbose "$_" }
    $tcp.Dispose()
  }
  $udp = [Net.Sockets.UdpClient]::new()
  foreach ($port in 443, 53) { try { $null = $udp.Send($question, $question.Length, $sink, $port) } catch { Write-Verbose "$_" } }
  $udp.Dispose()
}

# How a TCP connection to an IPv6 address on the uplink's link ends:
# AccessDenied when a filter drops it, TimedOut when it left and nothing
# answered, as nothing is there.
function Get-IPv6Result {
  $socket = [Net.Sockets.Socket]::new('InterNetworkV6', 'Stream', 'Tcp')
  try {
    if ($socket.ConnectAsync($sink6, 80).Wait(3000)) { 'Connected' } else { 'TimedOut' }
  } catch { "$($_.Exception.InnerException.InnerException.SocketErrorCode)" } finally { $socket.Dispose() }
}

# What the runner's interfaces carried while the block ran, one
# "<source> > <destination>" a packet, each with its port: only packets to or
# from the sink, or to or from port 53. A packet that entered the TUN is seen
# there too, from the TUN's own address.
function Get-Traffic([scriptblock]$While) {
  pktmon filter remove | Out-Null
  pktmon filter add sink -i $sink | Out-Null
  pktmon filter add dns -p 53 | Out-Null
  Remove-Item "$work\traffic.*" -ErrorAction Ignore
  pktmon start --capture --comp nics --pkt-size 0 --file-name "$work\traffic.etl" | Out-Null
  try { & $While; Start-Sleep 1 } finally { pktmon stop | Out-Null }
  pktmon etl2txt "$work\traffic.etl" --out "$work\traffic.txt" | Out-Null
  Select-String -Path "$work\traffic.txt" -Pattern '(\d+\.\d+\.\d+\.\d+\.\d+) > (\d+\.\d+\.\d+\.\d+\.\d+):' |
    ForEach-Object { "$($_.Matches[0].Groups[1]) > $($_.Matches[0].Groups[2])" } | Sort-Object -Unique
}

# One plain HTTP request by a program, and the rule Xray's log has for it, with
# diagnostics=on: "<204 or none> <ruleTag>". pwsh is this process, and any
# other program a curl.
function Get-Answer([string]$Program, [string]$Name) {
  $PSNativeCommandUseErrorActionPreference = $false
  $from = (Get-ClientLog).Length
  $url = "http://$Name/generate_204"
  $got = if ($Program -eq 'pwsh') { try { (Invoke-WebRequest $url -DisableKeepAlive -TimeoutSec 15).StatusCode } catch { 'none' } }
  else { & $Program -s -o NUL -w '%{http_code}' --max-time 15 $url }
  $hit = [regex]::Matches((Get-ClientLog $from), "Hit route rule: \[([^\]]+)\] so taking detour \[[^\]]+\] for \[tcp:$([regex]::Escape($Name)):80\]")
  "$($got -eq 204 ? 204 : 'none') $($hit.Count ? $hit[-1].Groups[1].Value : 'by no rule')"
}

# Past the minute Xray keeps the PC's addresses for, in which it may find no
# program yet.
function Assert-Answer([string]$Program, [string]$Name, [string]$Want) {
  try { Wait-For 90 "$Program to $Name gets $Want" { ($script:answer = Get-Answer $Program $Name) -eq $Want } }
  catch { throw "$_ but $answer" }
}

# A rule that is refused, by a message that ends in its line, and changes
# nothing.
function Assert-Refused([string]$Parameter, [string]$Line, [string]$Message) {
  $PSNativeCommandUseErrorActionPreference = $false
  $was = (morzer config get $Parameter) -join "`n"
  $said = (morzer config set "$Parameter=$Line" 2>&1) -join "`n"
  if ($LASTEXITCODE -eq 0) { throw "$Parameter took $Line" }
  if (-not $said.Contains("$Message$Line")) { throw "the refusal of $Line does not say ""$Message"" and the line: $said" }
  if (((morzer config get $Parameter) -join "`n") -ne $was) { throw "the refused $Line changed $Parameter" }
}
