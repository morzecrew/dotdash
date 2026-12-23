# Throwaway: what Windows gives Xray for a program. Not for merging.
. "$PSScriptRoot\rig.ps1"
$PSNativeCommandUseErrorActionPreference = $false
$cs = @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Img {
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint a, bool i, int p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool QueryFullProcessImageNameW(IntPtr h, int f, StringBuilder b, ref int s);
  public static string Of(int pid) {
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return "OPEN-FAILED " + Marshal.GetLastWin32Error();
    var b = new StringBuilder(32768); int s = b.Capacity;
    bool ok = QueryFullProcessImageNameW(h, 0, b, ref s); int e = Marshal.GetLastWin32Error(); CloseHandle(h);
    return ok ? b.ToString() : "QUERY-FAILED " + e;
  }
}
'@
Add-Type $cs
$cs | Set-Content C:\img.cs
(Get-CimInstance Win32_OperatingSystem).Caption

'=== A: the path by how a program was started'
$dir = 'C:\Exp Tools\Sub Dir'
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item C:\Windows\System32\PING.EXE "$dir\Ping Me.exe"
Get-ChildItem C:\Windows\System32\ping.exe, C:\Windows\System32\curl.exe | ForEach-Object FullName
cmd /c 'for %I in ("C:\Exp Tools\Sub Dir\Ping Me.exe") do @echo short %~sI'
$short = (cmd /c 'for %I in ("C:\Exp Tools\Sub Dir\Ping Me.exe") do @echo %~sI')
cmd /c mklink /J C:\ExpLink 'C:\Exp Tools' | Out-Null
cmd /c mklink "C:\explink.exe" "$dir\Ping Me.exe" | Out-Null
subst X: 'C:\Exp Tools'
foreach ($p in "$dir\Ping Me.exe", 'c:\exp tools\SUB DIR\ping me.EXE', $short, 'C:\ExpLink\Sub Dir\Ping Me.exe', 'C:\explink.exe', 'X:\Sub Dir\Ping Me.exe', '\\?\C:\exp tools\sub dir\ping me.exe', '\\localhost\C$\Exp Tools\Sub Dir\Ping Me.exe', 'C:\WINDOWS\SYSTEM32\PiNg.ExE') {
  $i = [Diagnostics.ProcessStartInfo]::new($p, '-n 6 127.0.0.1'); $i.UseShellExecute = $false; $i.RedirectStandardOutput = $true
  try { $q = [Diagnostics.Process]::Start($i) } catch { "start $p : $($_.Exception.Message)"; continue }
  Start-Sleep -Milliseconds 700
  "started as   $p"
  "  Xray's     $([Img]::Of($q.Id))"
  "  Get-Process $((Get-Process -Id $q.Id).Path)"
  "  WMI        $((Get-CimInstance Win32_Process -Filter "ProcessId = $($q.Id)").ExecutablePath)"
  Stop-Process -Id $q.Id -Force -ErrorAction Ignore
}
"PING from PATH, as cmd finds it:"
$q = Start-Process cmd '/c PING -n 6 127.0.0.1' -WindowStyle Hidden -PassThru; Start-Sleep 1
Get-Process ping -ErrorAction Ignore | ForEach-Object { "  $([Img]::Of($_.Id)) | $($_.Path) | $($_.ProcessName)" }

'=== B: what each account can open'
$b = @'
Add-Type (Get-Content C:\img.cs -Raw)
$out = "as $([Security.Principal.WindowsIdentity]::GetCurrent().Name)`n"
$all = Get-Process | Where-Object Id -GT 4
$bad = $all | ForEach-Object { $r = [Img]::Of($_.Id); if ($r -match 'FAILED') { "  $($_.ProcessName) $($_.Id): $r" } }
$out += "$($all.Count) processes, $(@($bad).Count) not readable`n" + (@($bad) -join "`n")
$out += "`nDefender: " + ((Get-Process MsMpEng, lsass, csrss -ErrorAction Ignore | ForEach-Object { "$($_.ProcessName) = $([Img]::Of($_.Id))" }) -join '; ')
$out | Set-Content "C:\img-$env:USERNAME-$PID.txt"
'@
New-Item -ItemType Directory -Force C:\ExpOut | Out-Null
icacls C:\ExpOut /grant 'Everyone:(OI)(CI)F' | Out-Null
$b = $b -replace 'C:\\img-', 'C:\ExpOut\img-'
$b | Set-Content C:\b.ps1
function Invoke-As([string]$Account, [string]$Exe, [string]$Arguments, [string]$Password) {
  $a = New-ScheduledTaskAction -Execute $Exe -Argument $Arguments
  $n = "exp-$([guid]::NewGuid())"
  if ($Password) { Register-ScheduledTask $n -Action $a -User $Account -Password $Password | Out-Null }
  else { Register-ScheduledTask $n -Action $a -Principal (New-ScheduledTaskPrincipal -UserId $Account -LogonType ServiceAccount) | Out-Null }
  Start-ScheduledTask $n
  $end = (Get-Date).AddSeconds(60)
  do { Start-Sleep 1 } while ((Get-ScheduledTask $n).State -eq 'Running' -and (Get-Date) -lt $end)
  "  task as ${Account}: $((Get-ScheduledTaskInfo $n).LastTaskResult)"
}
foreach ($a in 'NT AUTHORITY\SYSTEM', 'NT AUTHORITY\LOCAL SERVICE', 'NT AUTHORITY\NETWORK SERVICE') {
  Invoke-As $a powershell.exe '-NoProfile -ExecutionPolicy Bypass -File C:\b.ps1' }
Get-Content C:\ExpOut\img-*.txt

'=== C: rules'
Start-Rig
'http://127.0.0.1:8088/sub' | morzer secret set subscription_url
morzer apply
Wait-For 60 'in proxy mode, the probe port goes through the stand-in' { (Get-Plain -With '-x', 'socks5h://127.0.0.1:7891') -like '204 *' }
$mycurl = 'C:\Exp Tools\My Curl.exe'
Copy-Item C:\Windows\System32\curl.exe $mycurl
$n = 0; $rules = @()
$cases = @(
  'PROCESS-NAME,curl.exe', 'PROCESS-NAME,curl', 'PROCESS-NAME,CURL.EXE', 'PROCESS-NAME,Curl',
  'PROCESS-PATH,C:\Windows\System32\curl.exe', 'PROCESS-PATH,C:/Windows/System32/curl.exe', 'PROCESS-PATH,c:/Windows/System32/curl.exe',
  'PROCESS-PATH,C:\WINDOWS\system32\curl.exe', 'PROCESS-PATH,C:\Windows\System32\', 'PROCESS-PATH,C:/Windows/', 'PROCESS-PATH,C:/')
foreach ($c in $cases) { $n++; $rules += "AND,(($c),(DOMAIN,h$n.example.com))" }
$rules += 'AND,((PROCESS-PATH,C:\Exp Tools\My Curl.exe),(DOMAIN,mine.example.com))'
$rules += 'AND,((PROCESS-NAME,My Curl.exe),(DOMAIN,minename.example.com))'
$rules += 'AND,((PROCESS-PATH,C:\Exp Tools\),(DOMAIN-SUFFIX,acct.example.com))'
$rules += 'AND,((PROCESS-NAME,pwsh),(IP-CIDR,198.51.100.0/24))'
$rules | Set-Content "$work\rules.txt"
$rules
function Get-Route([string]$To, [int]$From) {
  $l = (Get-ClientLog $From) -split "`n" | Where-Object { $_ -match 'Hit route rule|default route for' -and $_.Contains($To) } | Select-Object -Last 1
  if ($l -match 'Hit route rule: \[([^\]]+)\] so taking detour \[([^\]]+)\]') { "$($Matches[1]) -> $($Matches[2])" } else { "none: $l" }
}
morzer config set diagnostics=on
morzer config set --set-file "block_rules=$work\rules.txt"
'--- proxy mode, its refusal taken out'
$from = (Get-ClientLog).Length
foreach ($i in 1, 5, 9) { curl.exe -s -o NUL --max-time 5 -x http://127.0.0.1:7890 "http://h$i.example.com/"; Start-Sleep 1; "h$i $($cases[$i-1]): $(Get-Route "tcp:h$i.example.com:80" $from)" }
(Get-ClientLog $from) -split "`n" -match 'process' | Select-Object -Last 4

'--- under tun'
Start-Watchdog 900
$from = (Get-ClientLog).Length
morzer config set installation.profile=tun
$t0 = Get-Date
function Test-H([int]$i, [string]$exe = 'curl.exe') { $f = (Get-ClientLog).Length; & $exe -s -o NUL --max-time 3 "http://h$i.example.com/"; Start-Sleep -Milliseconds 300; Get-Route "tcp:h$i.example.com:80" $f }
do { $r = Test-H 1; "  $([int]((Get-Date) - $t0).TotalSeconds) s: $r" } while ($r -notlike 'block-*' -and ((Get-Date) - $t0).TotalSeconds -lt 100)
for ($i = 1; $i -le $cases.Count; $i++) { "h$i $($cases[$i-1]): $(Test-H $i)" }
$f = (Get-ClientLog).Length
& $mycurl -s -o NUL --max-time 3 http://mine.example.com/
& $mycurl -s -o NUL --max-time 3 http://minename.example.com/
& 'c:\exp tools\MY CURL.exe' -s -o NUL --max-time 3 http://mine.example.com:81/
Send-Probes
Start-Sleep 1
"mine: $(Get-Route 'tcp:mine.example.com:80' $f)"
"mine by name: $(Get-Route 'tcp:minename.example.com:80' $f)"
"mine started by another spelling: $(Get-Route 'tcp:mine.example.com:81' $f)"
foreach ($to in 'tcp:198.51.100.10:80', 'udp:198.51.100.10:443') { "pwsh to ${to}: $(Get-Route $to $f)" }
'--- programs of other accounts'
$pw = "Xx1!$([guid]::NewGuid())"
net user expuser $pw /add | Out-Null
net localgroup administrators expuser /add | Out-Null
foreach ($a in 'NT AUTHORITY\SYSTEM', 'NT AUTHORITY\LOCAL SERVICE', 'NT AUTHORITY\NETWORK SERVICE') {
  $h = "$($a.Split('\')[1].Replace(' ', '').ToLower()).acct.example.com"
  Invoke-As $a $mycurl "-s -o NUL --max-time 5 http://$h/"
  "${a}: $(Get-Route "tcp:${h}:80" $f)" }
Invoke-As "$env:COMPUTERNAME\expuser" $mycurl '-s -o NUL --max-time 5 http://user.acct.example.com/' $pw
"another user: $(Get-Route 'tcp:user.acct.example.com:80' $f)"
(Get-ClientLog $from) -split "`n" -match 'local process name' | Group-Object { $_ -replace '^\S+ \S+ ' } | ForEach-Object { "$($_.Count) x $($_.Name)" }

'--- finding the path, as the guide would'
Start-Process curl.exe '-s', '-o', 'NUL', '--limit-rate', '1k', '--max-time', '8', 'https://www.example.com/' -WindowStyle Hidden
Start-Sleep 2
Get-NetTCPConnection -State Established | Select-Object RemoteAddress, RemotePort, OwningProcess, @{n = 'Path'; e = { (Get-Process -Id $_.OwningProcess).Path } } | Format-Table -AutoSize | Out-String -Width 200

'=== D: how long after a start rules match nothing'
foreach ($k in 1..7) {
  $f = (Get-ClientLog).Length
  Restart-Service $service
  Wait-For 60 'the TUN is up' { (Get-NetRoute -InterfaceAlias dotdash -DestinationPrefix 0.0.0.0/0 -ErrorAction Ignore) -and (Get-NetIPAddress -InterfaceAlias dotdash -AddressFamily IPv4 -ErrorAction Ignore).IPAddress -eq '198.19.0.1' }
  $t0 = Get-Date; $tries = 0
  do { $tries++; $r = Test-H 1; $s = [int]((Get-Date) - $t0).TotalSeconds } while ($r -notlike 'block-*' -and $s -lt 80)
  "start ${k}: first match after $s s, $tries tries: $r"
  (Get-ClientLog $f) -split "`n" | Where-Object { $_ -match 'dotdash (created|up)|\[sub -> |sub-entrypoint|listening|Unables|blocked outside' } | Select-Object -First 8 | ForEach-Object { "    $_" }
}
morzer config unset installation.profile
'done'
