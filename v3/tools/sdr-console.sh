#!/bin/bash
# =============================================================================
# sdr-console.sh - run the IC-R8600 SDR console on a local web server (macOS).
#
# Works with the bash 3.2 that every macOS ships, on Catalina (10.15), Big Sur (11),
# Monterey (12), Ventura (13), Sonoma (14), Sequoia (15) and Tahoe (26).
#
# Usage:  sdr-console <command> [options]          (installed by install-mac.sh)
#    or:  bash tools/sdr-console.sh <command> [options]
#
# Commands:
#   menu      command window: type a command or choose from the menu (also: sdr-console without a command)
#   start     start the server in the background and open Chrome/Edge
#   run       start in the foreground (Ctrl+C or closing the window stops it)
#   stop      stop the server            restart   stop + start
#   status    show whether it runs, URL, backend and PID
#   open      open the console in the browser (starts the server if needed)
#   start log switch the event log on, and start the console if it does not run yet. The console then
#             writes what happens (USB, sound, freezes, errors) to .run/console.log until 'log stop'
#   log       show the end of the event log and the server log
#   log stop  switch the event log off (the file is kept)      log clear   empty the event log
#   autostart on | off   start the server when you log in to this Mac (without opening a browser)
#   doctor    check macOS, browsers, server backends, permissions and the RTL-SDR dongle
#   fix       repair permissions: execute bits, quarantine flags, ownership, line endings
#   update    download and install the latest version (installed copy only)
#   uninstall remove an installed copy (see install-mac.sh --uninstall)
# Options:
#   --port N      use this port (default: first free port from 8765)
#   --no-browser  do not open a browser          --yes   answer yes to questions
#   --quiet       less output                    --no-sudo  never ask for sudo
# Environment:
#   SDR_SERVER=perl|python|ruby   force a server backend (default: perl, then python3, then ruby)
#
# The server listens on 127.0.0.1 only: the console is not reachable from the network.
# =============================================================================
set -u

SELF="${BASH_SOURCE[0]}"
TOOLS_DIR="$(cd "$(dirname "$SELF")" && pwd -P)"
APP_DIR="$(cd "$TOOLS_DIR/.." && pwd -P)"
RUN_DIR="$APP_DIR/.run"
PID_FILE="$RUN_DIR/server.pid"
PORT_FILE="$RUN_DIR/port"
BACKEND_FILE="$RUN_DIR/backend"
LOG_FILE="$RUN_DIR/server.log"
EVENT_LOG="$RUN_DIR/console.log"      # written by the server for js/log.js while LOG_FLAG exists
LOG_FLAG="$RUN_DIR/log-on"
AGENT_ID="sdr-console.server"
AGENT="$HOME/Library/LaunchAgents/$AGENT_ID.plist"      # start at login
DEFAULT_PORT=8765
COMMANDS="start | stop | status | open | log | doctor | fix | autostart | update | uninstall"

QUIET=0; ASSUME_YES=0; NO_BROWSER=0; NO_SUDO=0; WANT_PORT=""
SRV_PID=""

say()  { [ "$QUIET" = 1 ] || printf '%s\n' "$*"; }
info() { printf '%s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }

has_cr() { [ "$(LC_ALL=C tr -dc '\r' < "$1" 2>/dev/null | wc -c | tr -d ' ')" != "0" ]; }   # CRLF line endings?
is_mac() { [ "$(uname -s 2>/dev/null)" = "Darwin" ]; }
mac_version() { sw_vers -productVersion 2>/dev/null || echo "unknown"; }
mac_name() {
  case "$1" in
    10.15*) echo "Catalina" ;;
    10.*)   echo "older than Catalina (not supported)" ;;
    11*)    echo "Big Sur" ;;
    12*)    echo "Monterey" ;;
    13*)    echo "Ventura" ;;
    14*)    echo "Sonoma" ;;
    15*)    echo "Sequoia" ;;
    26*)    echo "Tahoe" ;;
    *)      echo "macOS $1" ;;
  esac
}

confirm() {   # confirm "question" -> 0 = yes
  [ "$ASSUME_YES" = 1 ] && return 0
  [ -t 0 ] || return 1
  local a; read -r -p "$1 [y/N] " a
  case "$a" in y|Y|yes|YES|j|J|ja) return 0 ;; *) return 1 ;; esac
}

ensure_run_dir() {
  mkdir -p "$RUN_DIR" 2>/dev/null || die "cannot create $RUN_DIR - run: sdr-console fix"
  [ -w "$RUN_DIR" ] || die "$RUN_DIR is not writable - run: sdr-console fix"
}

# ---------------------------------------------------------------- server backends
find_perl() {
  local p
  for p in /usr/bin/perl "$(command -v perl 2>/dev/null)"; do
    [ -n "$p" ] && [ -x "$p" ] && "$p" -MIO::Socket::INET -MCwd -MPOSIX -e1 >/dev/null 2>&1 && { echo "$p"; return 0; }
  done
  return 1
}
find_python() {
  local p
  for p in /opt/homebrew/bin/python3 /usr/local/bin/python3 /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
    [ -x "$p" ] && { echo "$p"; return 0; }
  done
  # /usr/bin/python3 is only a stub that offers to install the Command Line Tools when they are missing
  if [ -x /usr/bin/python3 ] && { ! is_mac || xcode-select -p >/dev/null 2>&1; }; then echo /usr/bin/python3; return 0; fi
  if ! is_mac; then p="$(command -v python3 2>/dev/null)" && [ -n "$p" ] && { echo "$p"; return 0; }; fi
  return 1
}
find_ruby() {
  local p
  for p in /usr/bin/ruby "$(command -v ruby 2>/dev/null)"; do
    [ -n "$p" ] && [ -x "$p" ] && "$p" -rwebrick -e1 >/dev/null 2>&1 && { echo "$p"; return 0; }
  done
  return 1
}
choose_backend() {   # prints "kind path"
  local order="perl python ruby" k b
  case "${SDR_SERVER:-}" in perl|python|ruby) order="$SDR_SERVER $order" ;; esac
  for k in $order; do
    case "$k" in
      perl)   b="$(find_perl)"   && { echo "perl $b";   return 0; } ;;
      python) b="$(find_python)" && { echo "python $b"; return 0; } ;;
      ruby)   b="$(find_ruby)"   && { echo "ruby $b";   return 0; } ;;
    esac
  done
  return 1
}
start_backend() {   # kind bin port -> SRV_PID
  local kind="$1" bin="$2" port="$3"
  case "$kind" in
    perl)   nohup "$bin" "$TOOLS_DIR/sdr-server.pl" "$APP_DIR" "$port" 127.0.0.1 >>"$LOG_FILE" 2>&1 & ;;
    python) nohup "$bin" "$TOOLS_DIR/sdr-server.py" --root "$APP_DIR" --port "$port" >>"$LOG_FILE" 2>&1 & ;;
    ruby)   ( cd "$APP_DIR" && exec nohup "$bin" -run -e httpd -- --port="$port" --bind-address=127.0.0.1 . ) >>"$LOG_FILE" 2>&1 & ;;
    *) return 1 ;;
  esac
  SRV_PID=$!
}

port_busy() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1 && return 0
  fi
  curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$1/" >/dev/null 2>&1 && return 0
  return 1
}
wait_ready() {   # port pid
  local i=0
  while [ $i -lt 60 ]; do
    kill -0 "$2" 2>/dev/null || return 1
    curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$1/index.html" && return 0
    sleep 0.2; i=$((i + 1))
  done
  return 1
}

pid_is_ours() {   # the PID in the pid file still belongs to our server?
  local pid="$1" cmd
  kill -0 "$pid" 2>/dev/null || return 1
  cmd="$(ps -p "$pid" -o command= 2>/dev/null)" || return 0       # ps without -o support: trust the pid file
  [ -z "$cmd" ] && return 0
  case "$cmd" in *sdr-server.p[ly]*|*"-e httpd"*|*"-m http.server"*) return 0 ;; esac
  return 1
}
server_running() {
  [ -f "$PID_FILE" ] || return 1
  local pid; pid="$(cat "$PID_FILE" 2>/dev/null)"
  [ -n "$pid" ] && pid_is_ours "$pid"
}
current_url() { echo "http://localhost:$(cat "$PORT_FILE" 2>/dev/null || echo "$DEFAULT_PORT")/index.html"; }

# ---------------------------------------------------------------- browser
open_in_app() {   # app url -> 0 = opened, 2 = still busy after 8 s, else failed
  # 'open' waits until the app answers; a Chrome that hangs or shows a first-run window would block the menu forever
  local pid i=0
  open -a "$1" "$2" >/dev/null 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    [ $i -lt 40 ] || return 2
    sleep 0.2; i=$((i + 1))
  done
  wait "$pid" || return 1
}
open_browser() {
  local url="$1" app
  [ "$NO_BROWSER" = 1 ] && return 0
  if ! is_mac; then say "Open $url in Chrome or Edge."; return 0; fi
  for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium" "Google Chrome Canary" "Vivaldi" "Opera"; do
    if open -Ra "$app" >/dev/null 2>&1; then
      open_in_app "$app" "$url"
      case $? in
        0) say "Opened in $app."; return 0 ;;
        2) say "$app is starting slowly. If no window appears, open $url in it yourself."; return 0 ;;
      esac
    fi
  done
  open "$url" >/dev/null 2>&1
  warn "Chrome or Edge not found. Safari and Firefox have no WebUSB: the console runs as a simulation only."
  warn "Install Google Chrome or Microsoft Edge to use an RTL-SDR dongle."
}

# ---------------------------------------------------------------- permissions
fix_permissions() {
  local dir="$1" me foreign f n=0
  me="$(id -un)"
  # 1. ownership (an earlier 'sudo' install leaves root-owned files that cannot be updated)
  foreign="$(find "$dir" ! -user "$me" -print 2>/dev/null | head -n 1)"
  if [ -n "$foreign" ]; then
    warn "Some files are not owned by $me (e.g. $foreign), probably from an earlier install with sudo."
    if [ "$NO_SUDO" = 1 ]; then
      warn "Fix it with:  sudo chown -R $me \"$dir\""
    elif confirm "Fix the ownership now with: sudo chown -R $me \"$dir\" ?"; then
      sudo chown -R "$me" "$dir" && say "Ownership fixed." || warn "chown failed."
    else
      warn "Ownership not changed. Fix it later with:  sudo chown -R $me \"$dir\""
    fi
  fi
  # 2. modes: owner read/write (+x on folders), others read-only
  chmod -R u+rwX,go+rX,go-w "$dir" 2>/dev/null || warn "chmod could not change every file in $dir"
  # 3. executable scripts (zip files and some downloads lose the execute bit)
  for f in "$dir"/*.command "$dir"/*.sh "$dir"/tools/*.sh "$dir"/tools/*.pl "$dir"/tools/*.py; do
    [ -f "$f" ] || continue
    # 4. CRLF line endings break scripts ("bad interpreter: /bin/bash^M")
    if has_cr "$f"; then
      if tr -d '\r' < "$f" > "$f.sdr-tmp" 2>/dev/null && cat "$f.sdr-tmp" > "$f"; then say "Line endings fixed: ${f#$dir/}"; fi
      rm -f "$f.sdr-tmp"
    fi
    if [ ! -x "$f" ]; then chmod 755 "$f" 2>/dev/null && n=$((n + 1)); else chmod 755 "$f" 2>/dev/null; fi
  done
  [ $n -gt 0 ] && say "Execute permission restored on $n script(s)."
  # 5. Gatekeeper quarantine flag from the download (blocks double-clicking start-mac.command)
  if is_mac && command -v xattr >/dev/null 2>&1; then
    if xattr -r -p com.apple.quarantine "$dir" 2>/dev/null | grep -q .; then
      xattr -r -d com.apple.quarantine "$dir" 2>/dev/null
      say "Quarantine flag removed (Gatekeeper will no longer block start-mac.command)."
    fi
  fi
  # 6. runtime folder
  mkdir -p "$dir/.run" 2>/dev/null && chmod 755 "$dir/.run" 2>/dev/null
  [ -w "$dir/.run" ] || warn "$dir/.run is not writable."
  return 0
}

# ---------------------------------------------------------------- commands
do_start() {   # fg | bg
  local mode="$1" kind bin port tries=0 last url
  ensure_run_dir
  if server_running; then
    url="$(current_url)"
    say "Already running: $url"
    open_browser "$url"
    [ "$mode" = fg ] || return 0
    say "The server runs in the background; stop it with: sdr-console stop"
    return 0
  fi
  rm -f "$PID_FILE" "$PORT_FILE"
  local b; b="$(choose_backend)" || die "no web server found. Perl ships with every macOS; if it is missing, install the Command Line Tools: xcode-select --install"
  kind="${b%% *}"; bin="${b#* }"
  port="${WANT_PORT:-$DEFAULT_PORT}"; last=$((port + 40)); [ -n "$WANT_PORT" ] && last=$port
  SRV_PID=""
  while [ "$port" -le "$last" ]; do
    if ! port_busy "$port"; then
      start_backend "$kind" "$bin" "$port"
      if wait_ready "$port" "$SRV_PID"; then break; fi
      kill "$SRV_PID" 2>/dev/null; SRV_PID=""
    fi
    port=$((port + 1)); tries=$((tries + 1))
  done
  if [ -z "$SRV_PID" ]; then
    [ -n "$WANT_PORT" ] && die "port $WANT_PORT is in use or the server did not start (see: sdr-console log)"
    die "the server did not start (see: sdr-console log)"
  fi
  echo "$SRV_PID" > "$PID_FILE"; echo "$port" > "$PORT_FILE"; echo "$kind $bin" > "$BACKEND_FILE"
  log_line "server started: $kind, port $port, PID $SRV_PID"
  if log_on && [ "$kind" = ruby ]; then warn "the Ruby server cannot write the event log; install python3 for that."; fi
  url="http://localhost:$port/index.html"
  info "IC-R8600 SDR console running: $url"
  say  "  folder:  $APP_DIR"
  say  "  server:  $kind ($bin), 127.0.0.1:$port only, PID $SRV_PID"
  open_browser "$url"
  if [ "$mode" = fg ]; then
    trap 'kill "$SRV_PID" 2>/dev/null; log_line "server stopped"; rm -f "$PID_FILE" "$PORT_FILE"; echo; echo "Server stopped."; exit 0' INT TERM HUP
    say ""
    say "Close this window or press Ctrl+C to stop the server."
    wait "$SRV_PID"
    rm -f "$PID_FILE" "$PORT_FILE"
  else
    say "Stop it with: sdr-console stop"
  fi
}

do_stop() {
  if ! server_running; then rm -f "$PID_FILE" "$PORT_FILE"; say "Not running."; return 0; fi
  local pid i=0; pid="$(cat "$PID_FILE")"
  kill "$pid" 2>/dev/null
  while kill -0 "$pid" 2>/dev/null && [ $i -lt 15 ]; do sleep 0.2; i=$((i + 1)); done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
  rm -f "$PID_FILE" "$PORT_FILE"
  log_line "server stopped"
  say "Server stopped (PID $pid)."
}

do_status() {
  if server_running; then
    local code; code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$(current_url)" 2>/dev/null)"
    info "Running: $(current_url)  (PID $(cat "$PID_FILE"), $(cat "$BACKEND_FILE" 2>/dev/null), HTTP ${code:-?})"
    log_on && info "Event log: on ($EVENT_LOG)"
    return 0
  fi
  log_on && info "Event log: on ($EVENT_LOG)"
  info "Not running. Start it with: sdr-console start"
  return 3
}

usb_owner() {   # ioreg text -> programs that hold an RTL2832U (vendor 3034 = 0x0bda, product 10290 / 10296)
  awk 'function flush() { if (v && p && o != "") print o; v = p = 0; o = "" }
    /\+-o / { flush() }
    /"idVendor" = 3034$/ { v = 1 }
    /"idProduct" = (10290|10296)$/ { p = 1 }
    /"UsbExclusiveOwner" = / { o = $0; sub(/.*= "/, "", o); sub(/"$/, "", o) }
    END { flush() }' | sort -u | head -n 3
}

do_doctor() {
  local v me f q ok=1 b
  me="$(id -un)"
  info "== System"
  if is_mac; then
    v="$(mac_version)"
    info "  macOS $v ($(mac_name "$v")), $(uname -m)$( [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ] && echo ', via Rosetta')"
    case "$v" in 10.1[0-4]*|10.[0-9]) warn "macOS older than Catalina is not supported."; ok=0 ;; esac
  else
    info "  $(uname -s) (not macOS: browser and permission checks are skipped)"
  fi
  info "  bash $BASH_VERSION, user $me"
  info "== Web server backends (first one is used)"
  b="$(find_perl)"   && info "  perl:    $b ($("$b" -e 'printf "%vd", $^V'))" || info "  perl:    not found"
  b="$(find_python)" && info "  python3: $b ($("$b" -c 'import sys;print(sys.version.split()[0])' 2>/dev/null))" || info "  python3: not usable (needs Command Line Tools or Homebrew)"
  b="$(find_ruby)"   && info "  ruby:    $b" || info "  ruby:    not usable"
  choose_backend >/dev/null || { warn "No usable backend. Run: xcode-select --install"; ok=0; }
  if is_mac; then
    info "== Browsers with WebUSB"
    local app found=0 plist ver
    for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
      if open -Ra "$app" >/dev/null 2>&1; then
        plist=""
        for d in "/Applications/$app.app" "$HOME/Applications/$app.app"; do [ -f "$d/Contents/Info.plist" ] && plist="$d/Contents/Info"; done
        ver=""; [ -n "$plist" ] && ver="$(defaults read "$plist" CFBundleShortVersionString 2>/dev/null)"
        info "  $app ${ver:+$ver}"; found=1
      fi
    done
    [ $found = 1 ] || { warn "No Chrome/Edge/Brave/Chromium: only the simulation works (Safari has no WebUSB)."; ok=0; }
  fi
  info "== Files in $APP_DIR"
  for f in index.html js/log.js js/app.js js/source-rtl.js js/usb-worker.js js/vendor/webrtlsdr.js tools/sdr-server.pl tools/sdr-server.py; do
    [ -r "$APP_DIR/$f" ] || { warn "missing or unreadable: $f"; ok=0; }
  done
  for f in "$APP_DIR"/start-mac.command "$APP_DIR"/install-mac.sh "$TOOLS_DIR"/sdr-console.sh "$TOOLS_DIR"/sdr-server.pl; do
    [ -f "$f" ] || continue
    [ -x "$f" ] || { warn "not executable: ${f#$APP_DIR/}  (fix: sdr-console fix)"; ok=0; }
    has_cr "$f" && { warn "Windows line endings in ${f#$APP_DIR/}  (fix: sdr-console fix)"; ok=0; }
  done
  if [ -n "$(find "$APP_DIR" ! -user "$me" -print 2>/dev/null | head -n 1)" ]; then warn "files owned by another user (fix: sdr-console fix)"; ok=0; fi
  if is_mac && command -v xattr >/dev/null 2>&1; then
    q="$(xattr -r -p com.apple.quarantine "$APP_DIR" 2>/dev/null | head -n 1)"
    [ -n "$q" ] && { warn "quarantine flag present: Gatekeeper may block start-mac.command (fix: sdr-console fix)"; ok=0; }
  fi
  info "== Server"
  do_status >/dev/null && info "  running: $(current_url)" || info "  not running"
  info "== RTL-SDR dongle"
  if is_mac && command -v ioreg >/dev/null 2>&1; then
    if ioreg -p IOUSB -l -w0 2>/dev/null | grep -E '"idVendor" = 3034' >/dev/null && ioreg -p IOUSB -l -w0 2>/dev/null | grep -E '"idProduct" = (10290|10296)' >/dev/null; then
      info "  RTL2832U found (USB 0bda:2832/2838). No driver needed on macOS."
    else
      info "  no RTL2832U dongle found on USB (plug it in; on Apple silicon answer 'Allow' to the accessory prompt)"
    fi
    # a USB device or interface that is open in some program carries that program's PID and name
    b="$( { ioreg -r -c IOUSBHostInterface -l -w0; ioreg -r -c IOUSBHostDevice -l -w0; } 2>/dev/null | usb_owner)"
    [ -n "$b" ] && info "  in use by: $b"
    case "$b" in *Chrome*|*Edge*|*Brave*|*Chromium*|*Vivaldi*|*Opera*)
      info "  This is normal while the console is connected. Connected but no sound: click 'Geluidscontrole' in the console."
      info "  Not connected ('RTL-SDR is bezet'): close other console tabs, or quit the browser completely (Cmd+Q)." ;;
    esac
    b="$(pgrep -lif 'rtl_tcp|rtl_fm|sdrpp|SDR\+\+|gqrx|CubicSDR|dump1090|SDRangel' 2>/dev/null | head -n 3)"
    [ -n "$b" ] && warn "another SDR program may hold the dongle: $b"
  else
    info "  (USB check only on macOS)"
  fi
  [ $ok = 1 ] && info "== Everything looks fine." || info "== Some problems found (see warnings above)."
  [ $ok = 1 ]
}

log_on() { [ -f "$LOG_FLAG" ]; }
log_line() { log_on && printf '%s [sdr-console] %s\n' "$(date '+%Y-%m-%d %H:%M:%S%z')" "$*" >> "$EVENT_LOG"; return 0; }
log_enable() {   # the system report goes in first, so one file has everything
  ensure_run_dir
  : > "$LOG_FLAG" || die "cannot write $LOG_FLAG - run: sdr-console fix"
  log_line "log on"
  do_doctor 2>&1 | sed 's/^/    /' >> "$EVENT_LOG"
}
do_start_log() {   # fg | bg
  log_enable
  if [ "$1" = bg ] && server_running; then
    say "Event log is on. An open console joins within 10 seconds; no console open? Run: sdr-console open"
    case "$(cat "$BACKEND_FILE" 2>/dev/null)" in ruby*) warn "the Ruby server cannot write the event log. Run: SDR_SERVER=perl sdr-console restart" ;; esac
  else
    [ "$1" = fg ] && say "Event log: $EVENT_LOG"
    do_start "$1"
  fi
  say "  log file: $EVENT_LOG"
  say "  show it:  sdr-console log        stop logging: sdr-console log stop"
}
do_log() {   # "" | start | stop | clear
  case "$1" in
    start) do_start_log bg ;;
    stop)  if log_on; then log_line "log off"; rm -f "$LOG_FLAG"; fi
           say "Event log is off."; [ -f "$EVENT_LOG" ] && say "  kept: $EVENT_LOG" ;;
    clear) rm -f "$EVENT_LOG" "$EVENT_LOG.1"; say "Event log emptied." ;;
    *)     log_on && info "== Event log (on): $EVENT_LOG" || info "== Event log (off; switch on with: sdr-console start log): $EVENT_LOG"
           [ -f "$EVENT_LOG" ] && tail -n 40 "$EVENT_LOG" || info "No events yet."
           info "== Server log: $LOG_FILE"
           [ -f "$LOG_FILE" ] && tail -n 15 "$LOG_FILE" || info "No log yet." ;;
  esac
  return 0
}

do_update() {
  [ -f "$APP_DIR/.sdr-console-install" ] || die "this copy is not installed. Update the folder you downloaded, or install it with install-mac.sh."
  [ -f "$APP_DIR/get-mac.sh" ] || die "get-mac.sh not found in $APP_DIR"
  local opt=""; [ "$NO_BROWSER" = 1 ] && opt="--no-browser"
  exec /bin/bash "$APP_DIR/get-mac.sh" --update --dir "$APP_DIR" ${WANT_PORT:+--port "$WANT_PORT"} $opt
}

xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }
do_autostart() {   # "" | on | off
  case "$1" in
    on)
      [ -f "$APP_DIR/.sdr-console-install" ] || die "this copy is not installed. Install it first with install-mac.sh."
      ensure_run_dir
      mkdir -p "${AGENT%/*}" || die "cannot create ${AGENT%/*}"
      # AbandonProcessGroup: 'start' leaves the server running in the background and ends; macOS would stop the server with it
      cat > "$AGENT" <<PLIST || die "cannot write $AGENT"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$AGENT_ID</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$(xml "$TOOLS_DIR/sdr-console.sh")</string>
    <string>start</string>
    <string>--no-browser</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>$(xml "$LOG_FILE")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOG_FILE")</string>
</dict>
</plist>
PLIST
      chmod 644 "$AGENT"
      say "The SDR server now starts when you log in to this Mac. It does not open a browser."
      say "macOS lists it as 'bash' under System Settings > General > Login Items." ;;
    off)
      if [ ! -f "$AGENT" ]; then say "The SDR server does not start at login."; return 0; fi
      is_mac && launchctl bootout "gui/$(id -u)/$AGENT_ID" 2>/dev/null      # loaded at this login; a running server stays
      rm -f "$AGENT" || die "cannot remove $AGENT"
      say "The SDR server no longer starts at login." ;;
    *) if [ -f "$AGENT" ]; then info "Start at login: on"; else info "Start at login: off"; fi ;;
  esac
}

do_menu() {   # every choice runs as its own process, so an error or Ctrl+C there returns to the menu
  local me="$TOOLS_DIR/sdr-console.sh" choice cmd state log login rc typed=0
  cd "$HOME" 2>/dev/null || cd /              # an update replaces the install folder
  local asking=0
  trap '[ $asking = 1 ] && printf "\n(q = quit) sdr-console> "' INT     # bash goes on reading after Ctrl+C
  while :; do
    if [ $typed = 0 ]; then
      if server_running; then state="running at $(current_url)"; else state="stopped"; fi
      if log_on; then log="on"; else log="off"; fi
      if [ -f "$AGENT" ]; then login="on"; else login="off"; fi
      printf '\n%s\n' "=== IC-R8600 SDR console: $state ==="
      cat <<MENU
  1) Open the console (starts it if needed)
  2) Stop
  3) Restart
  4) Status
  5) Doctor: check macOS, browser and RTL-SDR dongle
  6) Fix permissions
  7) Show the log
  8) Event log on/off (now $log)
  9) Update to the latest version
  s) Start the SDR server when you log in: on/off (now $login)
  u) Uninstall
  q) Quit this menu (a running console keeps running)
Or type a command: $COMMANDS
MENU
    fi
    choice=""; asking=1; typed=0
    read -r -p "sdr-console> " choice; rc=$?; asking=0
    [ $rc -gt 128 ] && { echo; continue; }     # Ctrl+C
    [ $rc -ne 0 ] && { echo; return 0; }       # end of input
    choice="${choice#sdr-console }"            # the full command works here too
    case "$choice" in
      1) cmd="open" ;;    2) cmd="stop" ;;    3) cmd="restart" ;;
      4) cmd="status" ;;  5) cmd="doctor" ;;  6) cmd="fix" ;;
      7) cmd="log" ;;     8) if log_on; then cmd="log stop"; else cmd="start log"; fi ;;
      s|S) if [ -f "$AGENT" ]; then cmd="autostart off"; else cmd="autostart on"; fi ;;
      9) cmd="update" ;;  u|U) cmd="uninstall" ;;
      q|Q) return 0 ;;
      ""|menu|sdr-console) continue ;;
      exit|quit) return 0 ;;
      start|start\ *|stop|restart|restart\ *|status|open|open\ *|log|log\ *|doctor|fix|fix\ *|autostart|autostart\ *|update|update\ *|uninstall|uninstall\ *|help)
        cmd="$choice"; typed=1 ;;
      *) echo "Unknown choice: $choice"; continue ;;
    esac
    echo
    set -f; /bin/bash "$me" $cmd; set +f       # split into words, but no file names for * and ?
    [ -f "$me" ] || return 0                  # uninstalled
    [ "$cmd" = update ] && exec /bin/bash "$me" menu
    if [ $typed = 1 ]; then echo; continue; fi  # straight to the next command; Enter shows the menu
    read -r -p "Press Enter for the menu. " choice || echo
  done
}

usage() { sed -n '2,35p' "$SELF" | sed 's/^# \{0,1\}//'; }

# ---------------------------------------------------------------- main
if [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] && [ "${SDR_ALLOW_ROOT:-0}" != 1 ]; then
  exec sudo -u "$SUDO_USER" -H /bin/bash "$TOOLS_DIR/sdr-console.sh" "$@"     # 'sudo sdr-console': root would leave files you cannot update
fi
if [ $# -eq 0 ] && [ -t 0 ] && [ -t 1 ]; then CMD="menu"; else CMD="${1:-help}"; fi
[ $# -gt 0 ] && shift
SUB=""
case "$CMD ${1:-}" in "start log"|"run log"|"restart log"|"log start"|"log stop"|"log clear"|"autostart on"|"autostart off") SUB="$1"; shift ;; esac
while [ $# -gt 0 ]; do
  case "$1" in
    --port) [ $# -ge 2 ] || die "--port needs a number"; WANT_PORT="$2"; shift ;;
    --port=*) WANT_PORT="${1#--port=}" ;;
    --no-browser) NO_BROWSER=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --quiet|-q) QUIET=1 ;;
    --no-sudo) NO_SUDO=1 ;;
    *) die "unknown option: $1 (see: sdr-console help)" ;;
  esac
  shift
done
case "$WANT_PORT" in ''|*[!0-9]*) [ -z "$WANT_PORT" ] || die "invalid port: $WANT_PORT" ;; esac

case "$CMD" in
  start)     if [ -n "$SUB" ]; then do_start_log bg; else do_start bg; fi ;;
  run)       if [ -n "$SUB" ]; then do_start_log fg; else do_start fg; fi ;;
  stop)      do_stop ;;
  restart)   do_stop; if [ -n "$SUB" ]; then do_start_log bg; else do_start bg; fi ;;
  status)    do_status ;;
  open)      if server_running; then NO_BROWSER=0; open_browser "$(current_url)"; else do_start bg; fi ;;
  log)       do_log "$SUB" ;;
  doctor)    do_doctor ;;
  menu)      do_menu ;;
  autostart) do_autostart "$SUB" ;;
  update)    do_update ;;
  fix)       fix_permissions "$APP_DIR"; say "Permissions checked in $APP_DIR." ;;
  uninstall) [ -f "$APP_DIR/install-mac.sh" ] || die "install-mac.sh not found in $APP_DIR"
             exec /bin/bash "$APP_DIR/install-mac.sh" --uninstall --dir "$APP_DIR" $( [ "$ASSUME_YES" = 1 ] && echo --yes ) ;;
  help|-h|--help) usage ;;
  version|--version) echo "sdr-console (IC-R8600 SDR console v3)" ;;
  *) die "unknown command: $CMD (see: sdr-console help)" ;;
esac
