# install-windows.ps1 - automatic installer of the IC-R8600 SDR console for Windows 10 / 11.
#
# Paste in PowerShell:
#   irm https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-windows.ps1 | iex
# or, from a downloaded copy of the repo: double-click install-windows.bat.
#
# What it does:
#   1. installs Python for this user if there is no Python 3.7 or newer (with winget, otherwise from python.org)
#   2. copies the console to %LOCALAPPDATA%\Programs\SDR-Console
#   3. adds the command sdr-console and shortcuts in the Start menu and on the desktop
#   4. offers to open Zadig if a dongle without the WinUSB driver is plugged in (that needs an administrator)
#   5. starts the console
# Run it again to update; your stations are kept. Steps 1 to 3 need no administrator.
#
# Options: -Yes (no questions)  -NoStart  -NoBrowser  -NoDriver (skip step 4)  -Uninstall
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch.
# No 'exit' in this file: with 'irm | iex' that would close the user's window.
param([switch]$Yes, [switch]$NoStart, [switch]$NoBrowser, [switch]$NoDriver, [switch]$Uninstall)

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'      # the progress bar makes downloads very slow in PowerShell 5
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $repo = if ($env:SDR_REPO) { $env:SDR_REPO } else { 'https://github.com/SannyGrooves/sdr-radio-dashboard' }
  $branch = if ($env:SDR_BRANCH) { $env:SDR_BRANCH } else { 'main' }
  $app = Join-Path $env:LOCALAPPDATA 'Programs\SDR-Console'
  $command = Join-Path $app 'sdr-console.bat'
  $marker = Join-Path $app '.sdr-console-install'
  $links = foreach ($d in 'Programs', 'Desktop') {
    $dir = [Environment]::GetFolderPath($d)
    if ($dir) { Join-Path $dir 'SDR Console.lnk' }
  }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) "sdr-install-$([guid]::NewGuid().ToString('N'))"

  function Step($text) { Write-Host "`n==> $text" }
  function Ask($question) {
    if ($Yes) { return $true }
    if ([Console]::IsInputRedirected) { return $false }
    return (Read-Host "$question [y/N]").Trim() -match '^(y|yes|j|ja)$'
  }
  function Run-Command {   # sdr-console.bat with these words -> exit code
    # not with '&': after 'start' PowerShell could wait for the output of the server, which keeps running
    $p = Start-Process $env:ComSpec "/d /c `"`"$command`" $args`"" -NoNewWindow -PassThru
    $null = $p.Handle      # without this there is no ExitCode
    $p.WaitForExit()
    return $p.ExitCode
  }
  function Assert-Signed($file, $name) {
    $s = Get-AuthenticodeSignature -LiteralPath $file
    if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch "CN=`"?$name") { throw "$file is not signed by $name; not running it." }
  }
  function Test-Python {   # the same search as in sdr-console.ps1
    $ErrorActionPreference = 'Continue'
    foreach ($c in @('py', '-3'), @('python'), @('python3')) {
      if (-not (Get-Command $c[0] -CommandType Application -ErrorAction SilentlyContinue)) { continue }
      $pre = @($c | Select-Object -Skip 1)
      & $c[0] @pre -c 'import sys; sys.exit(sys.version_info < (3,7))' 2>&1 | Out-Null
      if ($LASTEXITCODE -eq 0) { return $true }
    }
    return $false
  }
  function Update-Path {   # a program that was just installed is not on the PATH of this window yet
    $env:Path = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'User'), [Environment]::GetEnvironmentVariable('Path', 'Machine')) -join ';'
  }

  function Install-Python {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Write-Host 'Installing Python with winget...'
      $ErrorActionPreference = 'Continue'
      winget install --id Python.Python.3.13 --exact --source winget --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Host
      $ErrorActionPreference = 'Stop'
      Update-Path
      if (Test-Python) { return }
      Write-Host 'That did not work.'
    }
    $v = '3.13.17'
    $arch = switch ($env:PROCESSOR_ARCHITECTURE) { 'ARM64' { '-arm64' } 'AMD64' { '-amd64' } default { '' } }
    $exe = Join-Path $tmp "python-$v$arch.exe"
    Write-Host "Downloading Python $v from python.org..."
    (New-Object Net.WebClient).DownloadFile("https://www.python.org/ftp/python/$v/python-$v$arch.exe", $exe)
    Assert-Signed $exe 'Python Software Foundation'
    Write-Host 'Installing Python...'
    $p = Start-Process $exe '/quiet InstallAllUsers=0 PrependPath=1 Include_launcher=0 Include_test=0' -Wait -PassThru
    Update-Path
    if (-not (Test-Python)) { throw "Python could not be installed (code $($p.ExitCode)). Install it from https://www.python.org/downloads/ and run this again." }
  }

  function Get-Source {   # the v3 folder: next to this file, otherwise downloaded
    if ($PSScriptRoot) {
      $v3 = Join-Path (Split-Path -Parent $PSScriptRoot) 'v3'
      if (Test-Path -LiteralPath (Join-Path $v3 'sdr-console.bat')) { return $v3 }
    }
    Write-Host "Downloading $repo ($branch)"
    $zip = Join-Path $tmp 'repo.zip'
    (New-Object Net.WebClient).DownloadFile("$repo/archive/refs/heads/$branch.zip", $zip)
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $tmp 'repo')
    $v3 = Get-ChildItem -LiteralPath (Join-Path $tmp 'repo') -Directory | ForEach-Object { Join-Path $_.FullName 'v3' } | Select-Object -First 1
    foreach ($f in 'index.html', 'sdr-console.bat', 'tools\sdr-server.py', 'tools\sdr-console.ps1') {
      if (-not $v3 -or -not (Test-Path -LiteralPath (Join-Path $v3 $f))) { throw "$f is missing in the download." }
    }
    return $v3
  }

  function Install-Driver {
    try { $dev = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.DeviceID -match '^USB\\VID_0BDA&PID_283[28]' }) } catch { $dev = @() }
    if (-not $dev.Count) {
      Write-Host 'No RTL-SDR dongle found. When you plug one in, run this installer once more to set up its driver.'
      return
    }
    $if0 = @($dev | Where-Object { $_.DeviceID -match '&MI_00' }) + $dev | Select-Object -First 1      # the browser needs interface 0
    if ($if0.Service -eq 'WinUSB') { Write-Host 'The dongle has the WinUSB driver.'; return }
    Write-Host 'The dongle still has the TV driver, or none. The browser needs WinUSB, which the program Zadig installs.'
    Write-Host '  In Zadig:  1. choose "Bulk-In, Interface (Interface 0)" in the list'
    Write-Host '             2. check that WinUSB is on the right of the green arrow'
    Write-Host '             3. click Replace Driver (or Install Driver), wait, and close Zadig'
    if ($Yes -or -not (Ask 'Download and open Zadig now? Windows asks for an administrator.')) {      # with -Yes nobody is there to click in Zadig
      Write-Host 'Skipped. Zadig is at https://zadig.akeo.ie/'
      return
    }
    try {
      $exe = Join-Path $tmp 'zadig.exe'
      (New-Object Net.WebClient).DownloadFile('https://github.com/pbatard/libwdi/releases/download/v1.5.1/zadig-2.9.exe', $exe)
      Assert-Signed $exe 'Akeo Consulting'
      Set-Content -LiteralPath (Join-Path $tmp 'zadig.ini') "[device]`r`nlist_all = true`r`n[driver]`r`ndefault_driver = 0" -Encoding ASCII
      Start-Process $exe -WorkingDirectory $tmp -Verb RunAs -Wait
      Write-Host 'Unplug the dongle and plug it in again.'
    } catch { Write-Host "Warning: Zadig did not run: $($_.Exception.Message) You can do this step later: https://zadig.akeo.ie/" }
  }

  function Remove-Console {
    if (-not (Test-Path -LiteralPath $marker)) { throw "no SDR console from this installer in $app" }
    if (-not (Ask "Remove the SDR console from $app?")) { Write-Host 'Nothing removed.'; return }
    if ((Run-Command uninstall --yes) -ne 0) { throw 'the console could not be stopped and removed.' }
    $links | Where-Object { Test-Path -LiteralPath $_ } | Remove-Item -Force
    $data = Join-Path $app '.run'
    # -Yes does not answer this one: the stations cannot be brought back
    $all = -not $Yes -and (Test-Path -LiteralPath $data) -and (Ask 'Also delete your stored stations and logs?')
    Get-ChildItem -LiteralPath $app -Force | Where-Object { $all -or $_.Name -notin '.run', '.sdr-console-install' } | Remove-Item -Recurse -Force
    if ($all -or -not (Test-Path -LiteralPath $data)) { Remove-Item -LiteralPath $app -Recurse -Force } else { Write-Host "Your stations and logs are still in $data" }
    Write-Host 'Removed.'
  }

  if ($Uninstall) { Remove-Console; return }
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Step 'Python'
    if (-not (Test-Python)) { Install-Python }
    Write-Host 'Python 3.7 or newer is present.'

    Step "Installing to $app"
    if ((Test-Path -LiteralPath $app) -and -not (Test-Path -LiteralPath $marker) -and @(Get-ChildItem -LiteralPath $app -Force).Count) {
      throw "$app already exists and is not from this installer."
    }
    $src = Get-Source
    if (Test-Path -LiteralPath $command) {
      if ((Run-Command stop) -ne 0) { throw 'the running console could not be stopped.' }
    }
    New-Item -ItemType Directory -Force $app | Out-Null
    Set-Content -LiteralPath $marker 'installed by install-windows.ps1'
    # .run holds the stations and the logs
    Get-ChildItem -LiteralPath $app -Force | Where-Object { $_.Name -notin '.run', '.sdr-console-install' } | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath $src -Force | Where-Object { $_.Name -notin '.run', '.sdr-console-install' } | Copy-Item -Destination $app -Recurse -Force
    $old = Join-Path $src '.run\stations.json'; $new = Join-Path $app '.run\stations.json'
    if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $new)) {
      New-Item -ItemType Directory -Force (Join-Path $app '.run') | Out-Null
      Copy-Item -LiteralPath $old $new
      Write-Host "Your stored stations were copied from $src\.run."
    }
    if ((Run-Command fix) -ne 0) { throw 'the command sdr-console could not be installed.' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($l in $links) {
      $s = $shell.CreateShortcut($l)
      $s.TargetPath = Join-Path $app 'start-windows.bat'
      $s.WorkingDirectory = $app
      $s.Description = 'IC-R8600 style console for RTL-SDR'
      $s.IconLocation = "$env:SystemRoot\System32\mmsys.cpl,0"
      $s.Save()
    }
    Write-Host 'Shortcuts "SDR Console" added to the Start menu and the desktop.'

    if (-not $NoDriver) { Step 'RTL-SDR dongle'; Install-Driver }

    if (-not $NoStart) {
      Step 'Starting'
      $more = @(if ($NoBrowser) { '--no-browser' })
      if ((Run-Command start @more) -ne 0) { throw 'the console did not start.' }
    }
    Step 'Finished'
    Write-Host 'Open it with the shortcut, or type in a new window: sdr-console open'
  } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
