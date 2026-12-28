# Test of SDR-Console.exe the way a user starts it, by a double-click: browser, icon next to the clock and its menu. Meant for CI.
#   powershell -NoProfile -ExecutionPolicy Bypass -File windows\test-window.ps1 [-Shots FOLDER]
param([string]$Exe = (Join-Path $PSScriptRoot 'dist\SDR-Console.exe'), [string]$Shots = $env:TEMP)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Win {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string name);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
}
'@
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$flag = Join-Path $env:LOCALAPPDATA 'SDR-Console\log-on'
function Fail($text) { Shot 'failed'; Write-Host "FAIL: $text"; exit 1 }
function Until($what, $test, $seconds = 40) {
  for ($i = 0; $i -lt $seconds * 5; $i++) { if (& $test) { Write-Host "ok   $what"; return }; Start-Sleep -Milliseconds 200 }
  Fail $what
}
function Shot($name) {
  $b = [Windows.Forms.SystemInformation]::VirtualScreen
  $img = New-Object Drawing.Bitmap $b.Width, $b.Height
  try { [Drawing.Graphics]::FromImage($img).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $img.Save((Join-Path $Shots "$name.png")) } catch { Write-Host "no picture: $_" }
}
function Test-Up { try { return (Invoke-WebRequest 'http://localhost:8765/index.html' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { return $false } }
# PowerShell gives $null to a string as an empty text, hence NullString
function Test-Menu { $m = [Win]::FindWindow('#32768', [NullString]::Value); return $m -ne [IntPtr]::Zero -and [Win]::IsWindowVisible($m) }
function Choose($keys) {   # right click on the icon, then the keys
  $w = [Win]::FindWindow('SDRConsoleTray', [NullString]::Value)
  [Win]::PostMessage($w, 0x8001, [IntPtr]1, [IntPtr]0x205) | Out-Null
  Until 'the menu opens' { Test-Menu }
  if ($keys -eq '{UP}{ENTER}') { Shot 'menu' }
  [Windows.Forms.SendKeys]::SendWait($keys)
}
if (Test-Path (Split-Path $flag)) { Fail 'SDR-Console was used on this computer; not touching it' }
New-Item -ItemType Directory -Force $Shots | Out-Null

$v = (Get-Item $Exe).VersionInfo
if ($v.FileDescription -ne 'SDR Console' -or -not $v.FileVersion) { Fail "no version information: $v" }
Write-Host "ok   version $($v.FileVersion)"
$p = Start-Process $Exe -PassThru; $null = $p.Handle
Until 'the server answers' { Test-Up }
Until 'the icon has its window' { [Win]::FindWindow('SDRConsoleTray', [NullString]::Value) -ne [IntPtr]::Zero }
Until 'the browser opens the console' { Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'chrome.exe', 'msedge.exe' -and $_.CommandLine -match 'localhost:8765/index\.html' } }
Start-Sleep 8; Shot 'started'
Choose '{DOWN}{DOWN}{ENTER}'
Until 'starts at login' { (Get-ItemProperty $runKey).'SDR-Console.exe' -eq "`"$((Resolve-Path $Exe).Path)`" --no-browser" }
Choose '{DOWN}{DOWN}{ENTER}'
Until 'does not start at login any more' { -not (Get-ItemProperty $runKey).'SDR-Console.exe' }
Choose '{DOWN}{DOWN}{DOWN}{ENTER}'
Until 'the event log is on' { Test-Path $flag }
$second = Start-Process $Exe -PassThru; $null = $second.Handle
if (-not $second.WaitForExit(20000) -or $second.ExitCode -ne 0 -or $p.HasExited) { Fail 'a second double-click must only open the browser' }
Write-Host 'ok   a second double-click only opens the browser'
Choose '{UP}{ENTER}'
if (-not $p.WaitForExit(20000)) { Fail 'Stoppen does not stop it' }
if ($p.ExitCode -ne 0) { Fail "exit code $($p.ExitCode)" }
if (Test-Up) { Fail 'the server still answers' }
Write-Host 'ok   Stoppen in the menu'
exit 0
