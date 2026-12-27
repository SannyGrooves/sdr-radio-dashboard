#!/bin/sh
# sdr-console.sh - the command sdr-console on Linux, installed by install-ubuntu.sh and install-nixos.sh.
# The Mac version is v3/tools/sdr-console.sh, the Windows version v3/tools/sdr-console.ps1.
# Stations, logs and the state of the server are in ~/.local/share/sdr-console/data, apart from the program.
# Set by the installers: SDR_KIND (ubuntu | nixos) and SDR_COMMAND (the path of this command, for the startup item).
set -u

HERE="$(cd "$(dirname "$0")" && pwd -P)"
APP="${SDR_APP:-$HERE/../../v3}"
KIND="${SDR_KIND:-ubuntu}"
COMMAND="${SDR_COMMAND:-$HOME/.local/bin/sdr-console}"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console/data"
STARTUP="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/sdr-console.desktop"
REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
STATE="$DATA/server.json"
PORT=""; NO_BROWSER=0

usage() {
  cat <<'EOF'
sdr-console <command> [options]

  start           start the server in the background and open Chrome, Chromium or Edge
  stop            stop the server              restart   stop + start
  status          show whether it runs, and on which address
  open            open the console in the browser (starts the server if needed)
  start log       switch the event log on      log stop  switch it off
  log             show the end of the event log and the server log
  autostart on    start the server when you log in (without a browser)
  autostart off   stop doing that
  doctor          check the browser, the RTL-SDR dongle, the TV driver and the USB permission
  update          download and install the latest version
  uninstall       remove the console

Options: --port N   --no-browser
EOF
}
die() { echo "Error: $*" >&2; exit 1; }

# ---------------------------------------------------------------- server
state() { sed -n "s/.*\"$1\": \"\{0,1\}\([0-9a-f]*\).*/\1/p" "$STATE" 2>/dev/null; }
url() { echo "http://localhost:$(state port)/index.html"; }
running() {   # the port may meanwhile belong to another program, so compare the id
  [ -n "$(state port)" ] && [ -n "$(state id)" ] || return 1
  curl -sI --noproxy '*' --max-time 3 "http://127.0.0.1:$(state port)/index.html" | tr -d '\r' | grep -qi "^X-SDR-Console: $(state id)\$"
}

browser() {   # the first browser with WebUSB
  for b in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable brave-browser brave; do
    command -v "$b" && return 0
  done
  return 1
}
open_browser() {
  [ "$NO_BROWSER" = 0 ] || return 0
  if b="$(browser)"; then
    setsid "$b" "$(url)" >/dev/null 2>&1 </dev/null &
    echo "Opened in ${b##*/}."
  else
    echo "Chrome, Chromium or Edge not found. Other browsers have no WebUSB: simulation only."
    xdg-open "$(url)" >/dev/null 2>&1 || echo "Open $(url) yourself."
  fi
}

start() {
  if running; then echo "Already running: $(url)"; open_browser; return 0; fi
  mkdir -p "$DATA" || die "cannot create $DATA"
  rm -f "$STATE"
  setsid python3 "$APP/tools/sdr-server.py" --quiet --data "$DATA" --log-file "$DATA/server.log" ${PORT:+--port "$PORT"} >/dev/null 2>&1 </dev/null &
  pid=$!; i=0
  until running; do
    i=$((i + 1))
    if [ $i -gt 50 ] || ! kill -0 "$pid" 2>/dev/null; then
      tail -n 5 "$DATA/server.log" >&2
      die "the server did not start"
    fi
    sleep 0.2
  done
  echo "SDR console running: $(url)"
  open_browser
}
stop() {
  if ! running; then echo "Not running."; return 0; fi
  curl -s -o /dev/null --noproxy '*' --max-time 5 -X POST -H 'X-SDR-Stop: 1' -H 'Content-Length: 0' "http://127.0.0.1:$(state port)/stop"
  i=0
  while running; do i=$((i + 1)); [ $i -lt 25 ] || die "the server does not stop"; sleep 0.2; done
  echo "Server stopped."
}
status() {
  if running; then echo "Running: $(url)"; else echo "Not running. Start it with: sdr-console start"; return 3; fi
}

# ---------------------------------------------------------------- other commands
log() {
  case "$1" in
    start) mkdir -p "$DATA" && : > "$DATA/log-on" || die "cannot write in $DATA"
           echo "Event log is on: $DATA/console.log"
           running || start ;;
    stop)  rm -f "$DATA/log-on"; echo "Event log is off." ;;
    *)     for f in console.log server.log; do
             echo "== $DATA/$f"
             if [ -s "$DATA/$f" ]; then tail -n 40 "$DATA/$f"; else echo "(empty)"; fi
           done ;;
  esac
}

autostart() {
  case "$1" in
    on)
      # quoting rules for Exec: \ " ` $ get a backslash, every backslash is doubled again, and % becomes %%
      cmd="$(printf '%s' "$COMMAND" | sed 's/[\"`$]/\\&/g; s/\\/\\\\/g; s/%/%%/g')"
      mkdir -p "${STARTUP%/*}" && cat > "$STARTUP" <<EOF || die "cannot write $STARTUP"
[Desktop Entry]
Type=Application
Name=SDR console server
Comment=Local web server of the IC-R8600 SDR console
Exec="$cmd" start --no-browser
Terminal=false
EOF
      echo "The SDR server now starts when you log in. It does not open a browser." ;;
    off) rm -f "$STARTUP"; echo "The SDR server no longer starts at login." ;;
    *) if [ -f "$STARTUP" ]; then echo "Start at login: on"; else echo "Start at login: off"; fi ;;
  esac
}

doctor() {
  bad=0
  if b="$(browser)"; then echo "ok   browser with WebUSB: $b"; else echo "BAD  no Chrome, Chromium, Edge or Brave: simulation only"; bad=1; fi
  if command -v snap >/dev/null 2>&1 && snap list chromium >/dev/null 2>&1; then
    if snap connections chromium | grep -q '^raw-usb  *chromium:raw-usb  *:'; then echo "ok   Chromium (snap) may use USB"
    else echo "BAD  Chromium (snap) may not use USB. Run: sudo snap connect chromium:raw-usb"; bad=1; fi
  fi
  if [ -d /sys/module/dvb_usb_rtl28xxu ]; then echo "BAD  the TV driver is loaded. Restart the computer, or run: sudo modprobe -r dvb_usb_rtl28xxu"; bad=1
  else echo "ok   the TV driver is not loaded"; fi
  found=0
  for d in /sys/bus/usb/devices/*; do
    [ "$(cat "$d/idVendor" 2>/dev/null)" = 0bda ] || continue
    case "$(cat "$d/idProduct" 2>/dev/null)" in 2832|2838) ;; *) continue ;; esac
    found=1
    if [ -w "$(printf '/dev/bus/usb/%03d/%03d' "$(cat "$d/busnum")" "$(cat "$d/devnum")")" ]; then echo "ok   RTL-SDR found, you may use it"
    else echo "BAD  RTL-SDR found, but you have no permission. Unplug it and plug it in again."; bad=1; fi
  done
  [ $found = 1 ] || echo "     no RTL-SDR dongle found on USB"
  status || true
  return $bad
}

update() {
  tmp="$(mktemp -d)" || die "cannot create a temporary folder"
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading $REPO ($BRANCH)"
  curl -fsSL -o "$tmp/repo.tar.gz" "$REPO/archive/refs/heads/$BRANCH.tar.gz" && mkdir "$tmp/repo" &&
    tar -xzf "$tmp/repo.tar.gz" -C "$tmp/repo" --strip-components 1 || die "download failed, nothing changed"
  bash "$tmp/repo/installers/install-$KIND.sh" "$@"
}

# ---------------------------------------------------------------- main
CMD="${1:-help}"; [ $# -eq 0 ] || shift
SUB=""
case "$CMD ${1:-}" in "start log"|"log start"|"log stop"|"autostart on"|"autostart off") SUB="$1"; shift ;; esac
if [ "$CMD" != update ] && [ "$CMD" != uninstall ]; then      # those hand their options to the installer
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-browser) NO_BROWSER=1 ;;
      --port) [ $# -ge 2 ] || die "--port needs a number"; PORT="$2"; shift ;;
      --port=*) PORT="${1#--port=}" ;;
      *) die "unknown option: $1 (see: sdr-console help)" ;;
    esac
    shift
  done
fi
case "$PORT" in *[!0-9]*) die "invalid port: $PORT" ;; esac

case "$CMD" in
  start)     if [ "$SUB" = log ]; then log start; else start; fi ;;
  stop)      stop ;;
  restart)   stop; start ;;
  status)    status ;;
  open)      start ;;
  log)       log "$SUB" ;;
  autostart) autostart "$SUB" ;;
  doctor)    doctor ;;
  update)    update "$@" ;;
  uninstall) if [ "$KIND" = nixos ]; then update --uninstall "$@"      # the installed files are read-only and go away while it runs
             else exec bash "$HERE/../install-ubuntu.sh" --uninstall "$@"; fi ;;
  help|-h|--help) usage ;;
  *) die "unknown command: $CMD (see: sdr-console help)" ;;
esac
