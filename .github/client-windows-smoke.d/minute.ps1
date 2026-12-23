# Throwaway: an app on the proxy port while the TUN comes up.
. "$PSScriptRoot\rig.ps1"
$PSNativeCommandUseErrorActionPreference = $false
Start-Rig
'http://127.0.0.1:8088/sub' | morzer secret set subscription_url
morzer config unset listen
morzer config set diagnostics=on
Start-Watchdog 900
morzer config set installation.profile=tun
morzer config set 'block_rules=PROCESS-NAME,curl.exe'
Wait-For 90 'a first match' { (Get-Answer curl.exe cp.cloudflare.com) -eq 'none block-1' }
$rig = 'C:\rigcurl.exe'; Copy-Item C:\Windows\System32\curl.exe $rig
foreach ($busy in $false, $true) { foreach ($k in 1..4) {
  $job = if ($busy) { Start-Process pwsh '-NoProfile', '-Command', "`$e=(Get-Date).AddSeconds(8); while((Get-Date) -lt `$e){ & $rig -s -o NUL --max-time 2 -x http://127.0.0.1:7890 http://www.gstatic.com/generate_204; Start-Sleep -Milliseconds 100 }" -WindowStyle Hidden -PassThru }
  $f = (Get-ClientLog).Length
  Restart-Service $service
  Wait-For 60 'the TUN is up' { (Get-NetIPAddress -InterfaceAlias dotdash -AddressFamily IPv4 -ErrorAction Ignore).IPAddress -eq '198.19.0.1' }
  $t0 = Get-Date; $first = ''
  do { $r = Get-Answer curl.exe cp.cloudflare.com; if (-not $first) { $first = $r }; $s = [int]((Get-Date) - $t0).TotalSeconds; if ($r -ne 'none block-1') { Start-Sleep 1 } } while ($r -ne 'none block-1' -and $s -lt 90)
  $l = (Get-ClientLog $f) -split "`n"
  "proxy port busy=$busy, start ${k}: block-1 after $s s (first answer: $first)"
  $l | Where-Object { $_ -match 'dotdash up|listening tcp on 127.0.0.1:7890|\[proxy -> ' } | Select-Object -First 3 | ForEach-Object { "    $($_.Trim().Substring(0, [Math]::Min(140, $_.Trim().Length)))" }
  if ($job) { Stop-Process -Id $job.Id -Force -ErrorAction Ignore }
} }
morzer config unset block_rules
morzer config unset installation.profile
