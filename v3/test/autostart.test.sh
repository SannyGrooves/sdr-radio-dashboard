#!/bin/bash
# Test of starting the server at login on Linux and Windows (Git Bash): bash v3/test/autostart.test.sh
# Adds the real startup item, runs its command the way the desktop does, and removes it again; meant for CI.
# The Mac version is in get-mac.test.sh.
set -u
cd "$(dirname "$0")/.." || exit 1
URL=http://127.0.0.1:8765/index.html
fail() { echo "FAIL: $*"; exit 1; }
up()   { curl -sf -o /dev/null --max-time 2 "$URL"; }
wait_up() { for _ in $(seq 40); do up && return 0; sleep 0.5; done; return 1; }
up && fail "a server already runs on port 8765"
# folder names with characters that need quoting
case "$(uname -s)" in
  Linux)
    DIR="$(mktemp -d)/a b \$x 50% \"q\" \`t\` \\n"; mkdir -p "$DIR" && cp -R . "$DIR/v3" || fail "copy"
    XDG_CONFIG_HOME="$(mktemp -d)"; export XDG_CONFIG_HOME
    ENTRY="$XDG_CONFIG_HOME/autostart/sdr-console.desktop"
    sh "$DIR/v3/start-linux.sh" autostart || fail "autostart"
    cat "$ENTRY"
    desktop-file-validate "$ENTRY" || fail "the .desktop file is not valid"
    gio launch "$ENTRY" >/dev/null 2>&1 &
    wait_up || fail "the startup program did not start the server"
    pkill -f "sdr-server.py --open --quiet --no-open"
    sh "$DIR/v3/start-linux.sh" noautostart; [ ! -e "$ENTRY" ] || fail "noautostart" ;;
  MINGW*|MSYS*)
    DIR="$(mktemp -d)/a b (x)"; mkdir -p "$DIR" && cp -R . "$DIR/v3" || fail "copy"
    BAT="$(cygpath -w "$DIR/v3/autostart-windows.bat")"; export BAT
    powershell -NoProfile -Command '
      $ErrorActionPreference = "Stop"; $k = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"; $n = "SDR console server"
      & $env:BAT on; if ($LASTEXITCODE) { exit 1 }
      $c = (Get-ItemProperty $k).$n; "Run: $c"
      if ($c -notmatch "(pyw|pythonw)\.exe") { "no pyw"; exit 1 }
      (New-Object -ComObject WScript.Shell).Run($c, 1, $false) | Out-Null' || fail "autostart on"
    wait_up || fail "the startup command did not start the server"
    curl -s -o /dev/null http://127.0.0.1:8765/none; up || fail "the server stopped after an error page"
    powershell -NoProfile -Command '
      & $env:BAT off; if ($LASTEXITCODE) { exit 1 }
      if ((Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run")."SDR console server") { exit 1 }
      & (Join-Path (Split-Path $env:BAT) sdr-console.bat) stop; if ($LASTEXITCODE) { exit 1 }' || fail "autostart off" ;;
  *) fail "only Linux and Windows" ;;
esac
echo "ok: the server starts at login"
