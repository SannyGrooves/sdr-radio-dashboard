# Test of install-windows.ps1: installs this checkout for real, and removes it again; meant for CI.
#   powershell -NoProfile -ExecutionPolicy Bypass -File installers\test\windows.test.ps1
# Online part: the way 'irm | iex' does it, from SDR_REPO and SDR_BRANCH.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $PSScriptRoot
$app = Join-Path $env:LOCALAPPDATA 'Programs\SDR-Console'
$url = 'http://127.0.0.1:8765'
$links = 'Programs', 'Desktop' | ForEach-Object { Join-Path ([Environment]::GetFolderPath($_)) 'SDR Console.lnk' }
$out = Join-Path $env:TEMP 'sdr-installer-test.txt'

function Fail($text) { Write-Host "FAIL: $text"; exit 1 }
function Test-Up { try { return (Invoke-WebRequest "$url/index.html" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { return $false } }
function Run($file, $arguments, $want = 0) {      # output to a file: a pipe stays open as long as the server runs
  $p = Start-Process $file $arguments -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError "$out.err"
  $null = $p.Handle
  if (-not $p.WaitForExit(480000)) { Get-Content $out; Fail "$arguments does not end" }
  Write-Host "> $file $arguments [$($p.ExitCode)]"; Get-Content $out, "$out.err" | Write-Host
  if ($p.ExitCode -ne $want) { Fail "exit code $($p.ExitCode), not $want" }
}
function Assert-Installed {
  if (-not (Test-Up)) { Fail 'the server does not answer' }
  foreach ($f in $links + (Join-Path $app 'index.html') + (Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\sdr-console.cmd')) { if (-not (Test-Path $f)) { Fail "missing: $f" } }
}
function Assert-Removed {
  if (Test-Up) { Fail 'the server still runs' }
  foreach ($f in $links + (Join-Path $app 'index.html') + (Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\sdr-console.cmd')) { if (Test-Path $f) { Fail "still there: $f" } }
}
if (Test-Path $app) { Fail "$app already exists; not touching it" }
if (($env:Path -split ';') -notcontains "$env:LOCALAPPDATA\Microsoft\WindowsApps") { $env:Path += ";$env:LOCALAPPDATA\Microsoft\WindowsApps" }
$bat = "/d /c `"`"$dir\install-windows.bat`""

Write-Host '== install, update, uninstall'
Run cmd "$bat -Yes -NoBrowser`""
Assert-Installed
Invoke-WebRequest "$url/stations" -Method Post -Headers @{ 'X-SDR-Stations' = '1' } -Body '[{"f":100000000}]' -UseBasicParsing | Out-Null
Set-Content (Join-Path $app 'old-file') ''
Run cmd "$bat -Yes -NoBrowser`""
Assert-Installed
if (Test-Path (Join-Path $app 'old-file')) { Fail 'old files kept' }
$stations = Join-Path $app '.run\stations.json'
if ((Get-Content -Raw $stations) -notmatch '100000000') { Fail 'stations lost in an update' }
Run cmd "$bat -Uninstall -Yes`""
Assert-Removed
if (-not (Test-Path $stations)) { Fail 'uninstall -Yes deleted the stations' }

Write-Host '== without Python on the PATH, and downloaded like irm | iex'
$path = $env:Path
$env:Path = "$env:SystemRoot\System32;$env:SystemRoot\System32\WindowsPowerShell\v1.0;$env:LOCALAPPDATA\Microsoft\WindowsApps"
$env:SDR_TEST_FILE = Join-Path $dir 'install-windows.ps1'
Run powershell '-NoProfile -Command "& ([scriptblock]::Create((Get-Content -Raw $env:SDR_TEST_FILE))) -Yes -NoBrowser"'
if ((Get-Content -Raw $out) -notmatch 'Installing Python') { Fail 'Python was not installed' }
if ((Get-Content -Raw $out) -notmatch 'Downloading http.*sdr-radio-dashboard') { Fail 'the console was not downloaded' }
$env:Path = $path
Assert-Installed
Run cmd "$bat -Uninstall -Yes`""
Assert-Removed
Remove-Item $app -Recurse -Force
Run cmd "$bat -Uninstall -Yes`"" 1      # nothing to remove
Write-Host 'ok: all done'
exit 0
