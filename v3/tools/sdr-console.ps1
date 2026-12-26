# sdr-console.ps1 - the command sdr-console for Windows 10 / 11 (Windows PowerShell 5.1). Started by sdr-console.bat.
# The Mac version is sdr-console.sh; keep the commands and the menu the same.
# The server is sdr-server.py. It runs without a window, only for this computer, and is found through .run\server.json.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$App = Split-Path -Parent $PSScriptRoot
$Run = Join-Path $App '.run'
$StateFile = Join-Path $Run 'server.json'
$ServerLog = Join-Path $Run 'server.log'
$EventLog = Join-Path $Run 'console.log'
$LogFlag = Join-Path $Run 'log-on'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunName = 'SDR console server'
$Repo = if ($env:SDR_REPO) { $env:SDR_REPO } else { 'https://github.com/SannyGrooves/sdr-radio-dashboard' }
$Branch = if ($env:SDR_BRANCH) { $env:SDR_BRANCH } else { 'main' }
$Commands = 'start | stop | status | open | log | doctor | fix | autostart | update | uninstall'
# this folder is on the PATH of every Windows 10 / 11 user, so the command works in each new window
$LinkDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps' } else { '' }
$Link = if ($LinkDir) { Join-Path $LinkDir 'sdr-console.cmd' } else { '' }
# a batch file cannot hold every folder name (accents), so it runs this small script, which can
$LinkRun = if ($LinkDir) { Join-Path $LinkDir 'sdr-console-run.ps1' } else { '' }
$LinkMark = 'rem sdr-console command, written by sdr-console.ps1'
$script:Failed = 0
$script:Opt = $null

$Help = @"
sdr-console <command> [options]

  (no command)    window where you type the commands below
  start           start the server without a window and open Chrome or Edge
  stop            stop the server              restart   stop + start
  status          show whether it runs, and on which address
  open            open the console in the browser (starts the server if needed)
  start log       switch the event log on, and start the console if it does not run yet
  log             show the end of the event log and the server log
  log stop        switch the event log off     log clear   empty the event log
  autostart on    start the server when you log in to Windows (without a browser)
  autostart off   stop doing that
  doctor          check Windows, Python, browsers, files and the RTL-SDR dongle with its driver
  fix             unblock the downloaded files, make them writable, repair the command and the startup item
  update          download and install the latest version
  uninstall       stop the server, remove the startup item and the command

Options: --port N   --no-browser   --yes (answer yes to questions)
"@

function Say($text) { Write-Host $text }
function Warn($text) { Write-Host "Warning: $text" }

function Confirm-Yes($question) {
  if ($script:Opt.Yes) { return $true }
  Write-Host -NoNewline "$question [y/N] "
  return ([string][Console]::In.ReadLine()).Trim() -match '^(y|yes|j|ja)$'
}

# ---------------------------------------------------------------- server
function Find-Python {   # the command that starts Python 3.7+, as an array; $null = none
  $ErrorActionPreference = 'Continue'      # text on stderr is not a failure
  foreach ($c in @('py', '-3'), @('python'), @('python3')) {
    if (-not (Get-Command $c[0] -CommandType Application -ErrorAction SilentlyContinue)) { continue }
    $pre = @($c | Select-Object -Skip 1)
    & $c[0] @pre -c 'import sys; sys.exit(sys.version_info < (3,7))' 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) { return , $c }
  }
  return $null
}
function Get-Python {
  $py = Find-Python
  if (-not $py) { throw "Python 3 was not found. Install it once and try again in a new window:`n    winget install Python.Python.3.12`nor download it from https://www.python.org/downloads/" }
  return , $py
}

function Send-Request($method, $port, $path, $header) {   # -> status code and server id; $null = no answer
  $q = [Net.WebRequest]::Create("http://127.0.0.1:$port$path")
  $q.Method = $method; $q.Proxy = $null; $q.Timeout = 3000; $q.KeepAlive = $false
  if ($header) { $q.Headers.Add($header, '1') }
  if ($method -eq 'POST') { $q.ContentLength = 0 }
  try { $r = $q.GetResponse() } catch {
    $e = $_.Exception; while ($e -and $e -isnot [Net.WebException]) { $e = $e.InnerException }
    if (-not $e -or -not $e.Response) { return $null }
    $r = $e.Response
  }
  $a = [pscustomobject]@{ Code = [int]$r.StatusCode; Id = $r.Headers['X-SDR-Console'] }
  $r.Close()
  return $a
}

function Get-Server {   # the running server of this folder, or $null
  try { $s = Get-Content -Raw -LiteralPath $StateFile -ErrorAction Stop | ConvertFrom-Json } catch { return $null }
  if (-not $s.port) { return $null }
  $a = Send-Request 'HEAD' $s.port '/index.html'
  if (-not $a -or $a.Id -ne $s.id) { return $null }
  return [pscustomobject]@{ Port = $s.port; Pid = $s.pid; Url = "http://localhost:$($s.port)/index.html" }
}

function Open-Browser($url) {
  if ($script:Opt.NoBrowser) { return }
  foreach ($b in @('chrome', 'Google Chrome'), @('msedge', 'Microsoft Edge'), @('brave', 'Brave')) {
    try { Start-Process $b[0] $url; Say "Opened in $($b[1])."; return } catch { }
  }
  Warn 'Chrome or Edge not found. Other browsers have no WebUSB: simulation only.'
  try { Start-Process $url } catch { Say "Open $url yourself." }
}

function Start-Server {
  $s = Get-Server
  if ($s) { Say "Already running: $($s.Url)"; Open-Browser $s.Url; return }
  $py = Get-Python
  New-Item -ItemType Directory -Force $Run | Out-Null
  Remove-Item -LiteralPath $StateFile -Force -ErrorAction SilentlyContinue
  $list = @($py | Select-Object -Skip 1) + @("`"$(Join-Path $PSScriptRoot 'sdr-server.py')`"", '--quiet', '--log-file', "`"$ServerLog`"")
  if ($script:Opt.Port) { $list += '--port', $script:Opt.Port }
  $p = Start-Process -FilePath $py[0] -ArgumentList ($list -join ' ') -WindowStyle Hidden -PassThru
  $until = (Get-Date).AddSeconds(30)
  while (-not ($s = Get-Server) -and (Get-Date) -lt $until) {
    if ($p.HasExited) { $s = Get-Server; break }
    Start-Sleep -Milliseconds 200
  }
  if (-not $s) {
    if (Test-Path -LiteralPath $ServerLog) { Get-Content -LiteralPath $ServerLog -Tail 5 | ForEach-Object { Say "  $_" } }
    throw 'the server did not start. Find the cause with: sdr-console doctor'
  }
  Say "IC-R8600 SDR console running: $($s.Url)"
  Say "  folder:  $App"
  Open-Browser $s.Url
  Say 'Stop it with: sdr-console stop'
}

function Stop-Server {
  $s = Get-Server
  if (-not $s) { Say 'Not running.'; return }
  $a = Send-Request 'POST' $s.Port '/stop' 'X-SDR-Stop'
  if ($a -and $a.Code -ne 200) {
    throw 'this server was started by an older version. Close its window, or end Python in Task Manager, or log out of Windows once.'
  }
  for ($i = 0; $i -lt 25 -and (Get-Server); $i++) { Start-Sleep -Milliseconds 200 }
  if (Get-Server) { throw 'the server does not stop. End Python in Task Manager.' }
  Say 'Server stopped.'
}

function Show-Status {
  $s = Get-Server
  if ($s) { Say "Running: $($s.Url)$(if ($s.Pid) { "  (PID $($s.Pid))" })" }
  else { Say 'Not running. Start it with: sdr-console start'; $script:Failed = 3 }
  if (Test-Path -LiteralPath $LogFlag) { Say "Event log: on ($EventLog)" }
}

# ---------------------------------------------------------------- event log
function Write-Event($lines) {
  $t = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  [IO.File]::AppendAllText($EventLog, (($lines | ForEach-Object { "$t [sdr-console] $_`n" }) -join ''), (New-Object Text.UTF8Encoding $false))
}
function Enable-Log {   # the system report goes in first, so one file has everything
  New-Item -ItemType Directory -Force $Run | Out-Null
  Set-Content -LiteralPath $LogFlag ''
  Write-Event (@('log on') + @(Get-Report).Text)
}
function Disable-Log {
  if (Test-Path -LiteralPath $LogFlag) { Write-Event 'log off'; Remove-Item -LiteralPath $LogFlag -Force }
  Say 'Event log is off.'
}
function Start-WithLog {
  Enable-Log
  if (Get-Server) { Say 'Event log is on. An open console joins within 10 seconds; no console open? Run: sdr-console open' }
  else { Start-Server }
  Say "  log file: $EventLog"
  Say '  show it:  sdr-console log        stop logging: sdr-console log stop'
}
function Show-Log {
  $on = if (Test-Path -LiteralPath $LogFlag) { 'on' } else { 'off; switch on with: sdr-console start log' }
  Say "== Event log ($on): $EventLog"
  if (Test-Path -LiteralPath $EventLog) { Get-Content -LiteralPath $EventLog -Tail 40 -Encoding UTF8 | ForEach-Object { Say $_ } } else { Say 'No events yet.' }
  Say "== Server log: $ServerLog"
  if (Test-Path -LiteralPath $ServerLog) { Get-Content -LiteralPath $ServerLog -Tail 15 -Encoding UTF8 | ForEach-Object { Say $_ } } else { Say 'No log yet.' }
}

# ---------------------------------------------------------------- doctor
function Get-Report {   # lines of text; Bad = something to repair
  function Line($text, $bad = $false) { [pscustomobject]@{ Text = $text; Bad = $bad } }
  Line '== System'
  try { $os = Get-CimInstance Win32_OperatingSystem; Line "  $($os.Caption) $($os.Version), $env:PROCESSOR_ARCHITECTURE" } catch { Line "  $([Environment]::OSVersion.VersionString)" }
  Line "  PowerShell $($PSVersionTable.PSVersion)"
  Line '== Python (runs the local web server)'
  $py = Find-Python
  if ($py) { $pre = @($py | Select-Object -Skip 1); Line "  $(& $py[0] @pre -c 'import sys; print(sys.version.split()[0])') ($($py -join ' '))" }
  else { Line '  Warning: Python 3.7 or newer not found. Install it: winget install Python.Python.3.12' $true }
  Line '== Browsers with WebUSB'
  $found = 0
  foreach ($b in @('chrome', 'Google Chrome'), @('msedge', 'Microsoft Edge'), @('brave', 'Brave')) {
    foreach ($hive in 'HKCU:', 'HKLM:') {
      $k = Get-Item "$hive\Software\Microsoft\Windows\CurrentVersion\App Paths\$($b[0]).exe" -ErrorAction SilentlyContinue
      $exe = if ($k) { ([string]$k.GetValue('')).Trim('"') }
      if ($exe -and (Test-Path -LiteralPath $exe)) { Line "  $($b[1]) $((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion)"; $found++; break }
    }
  }
  if (-not $found) { Line '  Warning: no Chrome, Edge or Brave: only the simulation works.' $true }
  Line "== Files in $App"
  foreach ($f in 'index.html', 'js\log.js', 'js\app.js', 'js\source-rtl.js', 'js\usb-worker.js', 'js\vendor\webrtlsdr.js', 'tools\sdr-server.py', 'sdr-console.bat') {
    if (-not (Test-Path -LiteralPath (Join-Path $App $f))) { Line "  Warning: missing: $f  (repair: sdr-console update)" $true }
  }
  if (@(Get-Blocked).Count) { Line '  Warning: Windows marks these files as downloaded and may block them  (repair: sdr-console fix)' $true }
  try {
    New-Item -ItemType Directory -Force $Run | Out-Null
    $probe = Join-Path $Run 'write-test'; Set-Content -LiteralPath $probe ''; Remove-Item -LiteralPath $probe
  } catch { Line "  Warning: cannot write in $Run. Move the v3 folder to, for example, your Documents folder." $true }
  Line '== Server'
  $s = Get-Server
  Line $(if ($s) { "  running: $($s.Url)" } else { '  not running' })
  Line '== RTL-SDR dongle'
  try { $dev = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.DeviceID -match '^USB\\VID_0BDA&PID_283[28]' }) } catch { $dev = $null }
  if ($null -eq $dev) { Line '  could not ask Windows for the USB devices' }
  elseif (-not $dev.Count) { Line '  no RTL2832U dongle found on USB (plug it in)' }
  else {
    $if0 = @($dev | Where-Object { $_.DeviceID -match '&MI_00' }) + $dev | Select-Object -First 1      # the browser needs interface 0
    if ($if0.Service -eq 'WinUSB') { Line '  RTL2832U found, with the WinUSB driver.' }
    else { Line "  Warning: RTL2832U found, but with driver '$($if0.Service)' instead of WinUSB. Install WinUSB with Zadig on 'Bulk-In, Interface (Interface 0)': see README.md, Windows." $true }
  }
  $other = @(Get-Process -Name 'SDRSharp*', 'sdrpp', 'HDSDR', 'SDRuno', 'SDRangel*', 'rtl_tcp', 'rtl_fm', 'rtl_433', 'dump1090', 'gqrx' -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName } | Select-Object -Unique)
  if ($other.Count) { Line "  Warning: another SDR program may hold the dongle: $($other -join ', ')" $true }
}
function Show-Doctor {
  $r = @(Get-Report)
  $r | ForEach-Object { Say $_.Text }
  if (@($r | Where-Object { $_.Bad }).Count) { Say '== Some problems found (see the warnings above).'; $script:Failed = 1 } else { Say '== Everything looks fine.' }
}

# ---------------------------------------------------------------- files, command, startup item
function Get-Blocked {   # files that carry the "downloaded from the internet" mark
  Get-ChildItem -LiteralPath $App -Recurse -File -Force | Where-Object { Get-Item -LiteralPath $_.FullName -Stream Zone.Identifier -ErrorAction SilentlyContinue }
}
function Get-Autostart { return [bool](Get-ItemProperty $RunKey -Name $RunName -ErrorAction SilentlyContinue) }
function Set-Autostart($mode) {
  if (-not $mode) { Say "Start at login: $(if (Get-Autostart) { 'on' } else { 'off' })"; return }
  if ($mode -eq 'off') {
    Remove-ItemProperty $RunKey -Name $RunName -ErrorAction SilentlyContinue
    if (Get-Autostart) { throw 'could not remove the SDR server from the startup apps.' }
    Say 'The SDR server no longer starts with Windows. A server that runs now keeps running until you stop it.'
    return
  }
  # the version of the same Python without a window: pyw.exe or pythonw.exe
  $py = Get-Python
  $exe = (Get-Command $py[0] -CommandType Application | Select-Object -First 1).Source
  $quiet = Join-Path (Split-Path -Parent $exe) $(if ($py[0] -eq 'py') { 'pyw.exe' } else { 'pythonw.exe' })
  if (Test-Path -LiteralPath $quiet) { $exe = $quiet }
  $line = (@("`"$exe`"") + @($py | Select-Object -Skip 1) + @("`"$(Join-Path $PSScriptRoot 'sdr-server.py')`"", '--quiet')) -join ' '
  if (-not (Test-Path $RunKey)) { New-Item $RunKey -Force | Out-Null }
  Set-ItemProperty $RunKey -Name $RunName -Value $line
  Say 'The SDR server now starts when you log in. It has no window and does not open a browser.'
  Say 'Open the console with: sdr-console open. You can also switch it off in Task Manager, Startup apps.'
}

function Test-OurLink { return $Link -and (Test-Path -LiteralPath $Link) -and ((Get-Content -Raw -LiteralPath $Link) -match [regex]::Escape($LinkMark)) }
function Install-Link {   # makes 'sdr-console' work in every new Command Prompt or PowerShell window
  if (-not $Link) { return }
  $dirs = $env:Path -split ';' | ForEach-Object { $_.Trim().TrimEnd('\') }
  if ($dirs -notcontains $LinkDir) { return }
  if ((Test-Path -LiteralPath $Link) -and -not (Test-OurLink)) { Warn "$Link is not ours; left alone."; return }
  $script1 = [Management.Automation.Language.CodeGeneration]::EscapeSingleQuotedStringContent($PSCommandPath)
  $files = [ordered]@{
    $LinkRun = "# $LinkMark`r`n& '$script1' @args`r`nexit `$LASTEXITCODE`r`n"
    $Link = "@echo off`r`n$LinkMark`r`nsetlocal`r`nset `"PSModulePath=`"`r`n" +
      "powershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0sdr-console-run.ps1`" %* & " +
      "if errorlevel 3 (exit /b 3) else if errorlevel 1 (exit /b 1) else exit /b 0`r`n"
  }
  try {
    [IO.Directory]::CreateDirectory($LinkDir) | Out-Null
    $new = $false
    foreach ($f in $files.Keys) {
      if ((Test-Path -LiteralPath $f) -and [IO.File]::ReadAllText($f) -ceq $files[$f]) { continue }
      [IO.File]::WriteAllText($f, $files[$f], (New-Object Text.UTF8Encoding ($f -eq $LinkRun)))      # PowerShell 5 needs the byte order mark
      $new = $true
    }
    if (-not $new) { return }
    Say "The command sdr-console now works in every new Command Prompt or PowerShell window."
  } catch { Warn "could not write $Link. The commands do work in this window." }
}

function Repair-Files {
  $blocked = @(Get-Blocked)
  $blocked | ForEach-Object { Unblock-File -LiteralPath $_.FullName }
  if ($blocked.Count) { Say "Download mark removed from $($blocked.Count) file(s)." }
  $ro = @(Get-ChildItem -LiteralPath $App -Recurse -File -Force | Where-Object { $_.IsReadOnly })
  $ro | ForEach-Object { $_.IsReadOnly = $false }
  if ($ro.Count) { Say "Read-only switched off for $($ro.Count) file(s)." }
  Install-Link
  if (Get-Autostart) { Set-Autostart 'on' }      # points to this folder and this Python again
  Say "Files checked in $App."
}

function Update-App {
  $git = Join-Path (Split-Path -Parent $App) '.git'
  $tmp = $null; $src = $null
  try {
    if (Test-Path -LiteralPath $git) {
      if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'this folder is a git clone, but git was not found. Install git, or download the zip from GitHub.' }
    } else {   # download first: when that fails, nothing has changed
      Say "Downloading $Repo ($Branch)"
      $tmp = Join-Path ([IO.Path]::GetTempPath()) "sdr-update-$([guid]::NewGuid().ToString('N'))"
      New-Item -ItemType Directory $tmp | Out-Null
      try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        (New-Object Net.WebClient).DownloadFile("$Repo/archive/refs/heads/$Branch.zip", (Join-Path $tmp 'repo.zip'))
        Expand-Archive -LiteralPath (Join-Path $tmp 'repo.zip') -DestinationPath (Join-Path $tmp 'repo')
      } catch { throw "download failed, nothing changed. $($_.Exception.Message)" }
      $src = Get-ChildItem -LiteralPath (Join-Path $tmp 'repo') -Directory | ForEach-Object { Join-Path $_.FullName 'v3' } | Select-Object -First 1
      foreach ($f in 'index.html', 'sdr-console.bat', 'tools\sdr-server.py', 'tools\sdr-console.ps1') {
        if (-not $src -or -not (Test-Path -LiteralPath (Join-Path $src $f))) { throw "$f is missing in the download, nothing changed." }
      }
    }
    $was = [bool](Get-Server)
    if ($was) { Stop-Server }
    if ($src) {
      Get-ChildItem -LiteralPath $src -Force | Where-Object { $_.Name -ne '.run' } | Copy-Item -Destination $App -Recurse -Force      # .run holds your stations and logs
    } else {
      & git -C (Split-Path -Parent $App) pull --ff-only
      if ($LASTEXITCODE) { $script:Failed = 1; Warn 'git pull failed; the version did not change.' }
    }
    if (-not $script:Failed) { Say 'Updated to the latest version.' }
  } finally { if ($tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue } }
  if ($was) {   # with the new version of this script
    $more = @(if ($script:Opt.NoBrowser) { '--no-browser' }) + @(if ($script:Opt.Port) { '--port', $script:Opt.Port })
    & (Join-Path $App 'sdr-console.bat') start @more
  }
}

function Uninstall-App {   # -> $script:Removed; the folder itself is the user's own download, so it stays
  if (-not (Confirm-Yes 'Stop the server and remove the startup item and the command sdr-console?')) { Say 'Nothing removed.'; return }
  Stop-Server
  if (Get-Autostart) { Set-Autostart 'off' }
  if (Test-OurLink) { Remove-Item -LiteralPath $Link, $LinkRun -Force -ErrorAction SilentlyContinue; Say 'Command sdr-console removed.' }
  Say "Uninstalled. Your stored stations and logs are still in $Run."
  Say "To remove everything, delete this folder: $App"
  $script:Removed = $true
}

# ---------------------------------------------------------------- command window
function Show-Menu {
  Install-Link
  $show = $true
  while ($true) {
    if ($show) {
      $s = Get-Server
      $logOn = Test-Path -LiteralPath $LogFlag; $login = Get-Autostart
      Say ''
      Say "=== IC-R8600 SDR console: $(if ($s) { "running at $($s.Url)" } else { 'stopped' }) ==="
      Say '  1) Open the console (starts it if needed)'
      Say '  2) Stop'
      Say '  3) Restart'
      Say '  4) Status'
      Say '  5) Doctor: check Windows, browser and RTL-SDR dongle'
      Say '  6) Fix downloaded files'
      Say '  7) Show the log'
      Say "  8) Event log on/off (now $(if ($logOn) { 'on' } else { 'off' }))"
      Say '  9) Update to the latest version'
      Say "  s) Start the SDR server when you log in: on/off (now $(if ($login) { 'on' } else { 'off' }))"
      Say '  u) Uninstall'
      Say '  q) Quit this menu (a running console keeps running)'
      Say "Or type a command: $Commands"
    }
    Write-Host -NoNewline 'sdr-console> '
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { Say ''; return }
    $line = $line.Trim() -replace '^sdr-console(\s+|$)', ''      # the full command works here too
    $show = $true
    $cmd = switch ($line) {
      '1' { 'open' } '2' { 'stop' } '3' { 'restart' } '4' { 'status' } '5' { 'doctor' } '6' { 'fix' } '7' { 'log' }
      '8' { if (Test-Path -LiteralPath $LogFlag) { 'log stop' } else { 'start log' } }
      '9' { 'update' } 'u' { 'uninstall' }
      's' { if (Get-Autostart) { 'autostart off' } else { 'autostart on' } }
      default { $line }
    }
    if ($cmd -in '', 'menu') { continue }
    if ($cmd -in 'q', 'quit', 'exit') { return }
    $script:Removed = $false
    Say ''
    $words = @($cmd -split '\s+')
    if ($words[0] -eq 'window') { $words[0] = 'start' }
    Invoke-Safely $words
    if ($script:Removed) { return }
    if ($words[0] -eq 'update' -and -not $script:Failed) { & (Join-Path $App 'sdr-console.bat') menu; return }      # the new version
    if ($cmd -eq $line) { Say ''; $show = $false; continue }      # typed: straight to the next command; Enter shows the menu
    Write-Host -NoNewline 'Press Enter for the menu. '
    if ($null -eq [Console]::In.ReadLine()) { return }
  }
}

function Open-Window {   # start-windows.bat: start, then take commands
  if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) {      # started by a program: runs until it is stopped
    $py = Get-Python
    $list = @($py | Select-Object -Skip 1) + @((Join-Path $PSScriptRoot 'sdr-server.py'), '--quiet')
    if ($script:Opt.Sub) { $list += $script:Opt.Sub }
    if ($script:Opt.Port) { $list += '--port', $script:Opt.Port }
    if (-not $script:Opt.NoBrowser) { $list += '--open' }
    & $py[0] @list
    $script:Failed = $LASTEXITCODE
    return
  }
  try {
    if ($script:Opt.Sub -eq 'nolog') { Disable-Log }
    if ($script:Opt.Sub -eq 'log') { Start-WithLog } else { Start-Server }
  } catch { Say "Error: $($_.Exception.Message)" }
  $script:Opt.Port = ''; $script:Opt.NoBrowser = $false
  Show-Menu
  $script:Failed = 0
}

# ---------------------------------------------------------------- main
function Invoke-SdrCommand($words) {
  $words = @($words | Where-Object { $_ })
  $name = if ($words.Count) { $words[0].ToLower() } elseif ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { 'help' } else { 'menu' }
  $o = [pscustomobject]@{ Sub = ''; Port = ''; NoBrowser = $false; Yes = $false }
  $subs = @{ start = @('log'); restart = @('log'); log = @('start', 'stop', 'clear'); autostart = @('on', 'off'); window = @('log', 'nolog') }
  for ($i = 1; $i -lt $words.Count; $i++) {
    $w = $words[$i].ToLower()
    if ($w -in '--no-browser', '--no-open') { $o.NoBrowser = $true }
    elseif ($w -in '--yes', '-y') { $o.Yes = $true }
    elseif ($w -eq '--port' -and $i + 1 -lt $words.Count) { $i++; $o.Port = $words[$i] }
    elseif ($w -like '--port=*') { $o.Port = $w.Substring(7) }
    elseif (-not $o.Sub -and $subs[$name] -contains $w) { $o.Sub = $w }
    else { throw "unknown option: $w (see: sdr-console help)" }
  }
  if ($o.Port -and $o.Port -notmatch '^\d{1,5}$') { throw "invalid port: $($o.Port)" }
  $script:Opt = $o
  switch ("$name $($o.Sub)".Trim()) {
    'start' { Start-Server }
    { $_ -in 'start log', 'log start' } { Start-WithLog }
    'stop' { Stop-Server }
    'restart' { Stop-Server; Start-Server }
    'restart log' { Stop-Server; Start-WithLog }
    'status' { Show-Status }
    'open' { Start-Server }
    'log' { Show-Log }
    'log stop' { Disable-Log }
    'log clear' { Remove-Item "$EventLog*" -Force -ErrorAction SilentlyContinue; Say 'Event log emptied.' }
    'doctor' { Show-Doctor }
    'fix' { Repair-Files }
    { $_ -like 'autostart*' } { Set-Autostart $o.Sub }
    'update' { Update-App }
    'uninstall' { Uninstall-App }
    'menu' { Show-Menu; $script:Failed = 0 }
    { $_ -like 'window*' } { Open-Window }
    { $_ -in 'help', '--help', '-h', '/?' } { Say $Help }
    default { throw "unknown command: $name (see: sdr-console help)" }
  }
}
function Invoke-Safely($words) {   # an error ends the command, not the command window
  $script:Failed = 0
  try { Invoke-SdrCommand $words } catch { Say "Error: $($_.Exception.Message)"; $script:Failed = 1 }
}
Invoke-Safely $args
exit $script:Failed
