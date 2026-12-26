#!/bin/bash
# =============================================================================
# install-mac.sh - command-line installer for the IC-R8600 SDR console on macOS.
#
# Supported: Catalina (10.15), Big Sur (11), Monterey (12), Ventura (13), Sonoma (14),
#            Sequoia (15) and Tahoe (26). Uses only what macOS ships (bash 3.2, perl, curl).
#
# Run it with bash, so it works even when the download lost the execute bit:
#     bash install-mac.sh                 install to ~/Applications/SDR-Console and start
#     bash install-mac.sh --dir ~/sdr     install somewhere else
#     bash install-mac.sh --uninstall     remove it again
# (get-mac.sh downloads the latest version and runs this file.)
# Options:
#   --dir PATH     install folder (default: ~/Applications/SDR-Console)
#   --port N       port for the local server (default: first free port from 8765)
#   --no-start     do not start the server after installing
#   --no-browser   start the server but do not open a browser
#   --no-path      do not add ~/.local/bin to PATH in ~/.zprofile / ~/.bash_profile
#   --yes, -y      answer yes to all questions (also for sudo ownership fixes)
#   --uninstall    stop the server, remove the install folder, the command and the PATH lines
#
# What it does:
#   1. checks macOS and the package, refuses to run as root (sudo causes permission problems)
#   2. copies the console to the install folder (an older install there is replaced)
#   3. fixes permissions: execute bits, Gatekeeper quarantine flags, ownership, CRLF line endings
#   4. installs the command 'sdr-console' in ~/.local/bin and puts that folder on your PATH
#   5. starts a local web server on 127.0.0.1 and opens the console in Chrome or Edge
# Nothing is downloaded and nothing needs administrator rights (only an optional
# 'sudo chown' when an earlier install was made with sudo).
# =============================================================================
set -u

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
DEST="$HOME/Applications/SDR-Console"
BIN_DIR="$HOME/.local/bin"
CMD_NAME="sdr-console"
MARKER=".sdr-console-install"
BLOCK_START="# >>> sdr-console >>>"
BLOCK_END="# <<< sdr-console <<<"

DO_START=1; NO_BROWSER=0; DO_PATH=1; ASSUME_YES=0; UNINSTALL=0; PORT=""; DEST_SET=0

say()  { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
confirm() {
  [ "$ASSUME_YES" = 1 ] && return 0
  [ -t 0 ] || return 1
  local a; read -r -p "$1 [y/N] " a
  case "$a" in y|Y|yes|YES|j|J|ja) return 0 ;; *) return 1 ;; esac
}
usage() { sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
abspath() {   # absolute path of a (possibly not yet existing) folder
  case "$1" in
    "~") printf '%s' "$HOME" ;;
    "~/"*) printf '%s/%s' "$HOME" "${1#\~/}" ;;
    /*) printf '%s' "$1" ;;
    *) printf '%s/%s' "$(pwd -P)" "$1" ;;
  esac
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) [ $# -ge 2 ] || die "--dir needs a folder"; DEST="$(abspath "$2")"; DEST_SET=1; shift ;;
    --dir=*) DEST="$(abspath "${1#--dir=}")"; DEST_SET=1 ;;
    --port) [ $# -ge 2 ] || die "--port needs a number"; PORT="$2"; shift ;;
    --port=*) PORT="${1#--port=}" ;;
    --no-start) DO_START=0 ;;
    --no-browser) NO_BROWSER=1 ;;
    --no-path) DO_PATH=0 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1 (see: bash install-mac.sh --help)" ;;
  esac
  shift
done
case "$PORT" in ''|*[!0-9]*) [ -z "$PORT" ] || die "invalid port: $PORT" ;; esac
DEST="${DEST%/}"

# ---------------------------------------------------------------- checks
step "Checking the system"
if [ "$(uname -s)" != "Darwin" ]; then
  [ "${SDR_ALLOW_NON_MAC:-0}" = 1 ] || die "this installer is for macOS. On Windows/Linux use start-windows.bat or start-linux.sh."
  warn "not macOS: running in test mode (SDR_ALLOW_NON_MAC=1)."
  OSVER="test"
else
  OSVER="$(sw_vers -productVersion 2>/dev/null || echo unknown)"
fi
case "$OSVER" in
  10.15*) OSNAME="Catalina" ;;   11*) OSNAME="Big Sur" ;;   12*) OSNAME="Monterey" ;;
  13*) OSNAME="Ventura" ;;       14*) OSNAME="Sonoma" ;;    15*) OSNAME="Sequoia" ;;
  26*) OSNAME="Tahoe" ;;         10.*) OSNAME="older than Catalina" ;;  *) OSNAME="macOS" ;;
esac
say "macOS $OSVER ($OSNAME), $(uname -m), user $(id -un)"
case "$OSVER" in 10.1[0-4]*|10.[0-9]) warn "macOS $OSVER is older than Catalina and not supported; continuing anyway." ;; esac
if [ "$(id -u)" = 0 ] && [ "${SDR_ALLOW_ROOT:-0}" != 1 ]; then
  die "do not run this installer with sudo or as root (it would leave files you cannot update). Run: bash install-mac.sh"
fi
for t in cp mkdir chmod find grep sed awk curl; do command -v "$t" >/dev/null 2>&1 || die "required tool missing: $t"; done
command -v perl >/dev/null 2>&1 || warn "perl not found: the console will use python3 or ruby as web server (see: sdr-console doctor)"

# ---------------------------------------------------------------- uninstall
remove_path_lines() {
  local rc
  for rc in "$HOME/.zprofile" "$HOME/.zshrc" "$HOME/.bash_profile" "$HOME/.profile"; do
    [ -f "$rc" ] || continue
    grep -qF "$BLOCK_START" "$rc" 2>/dev/null || continue
    if [ -w "$rc" ]; then
      awk -v s="$BLOCK_START" -v e="$BLOCK_END" '$0==s{skip=1;next} $0==e{skip=0;next} !skip' "$rc" > "$rc.sdr-tmp" &&
        cat "$rc.sdr-tmp" > "$rc" && say "PATH lines removed from ${rc/#$HOME/\~}"
      rm -f "$rc.sdr-tmp"
    else
      warn "cannot edit ${rc/#$HOME/\~} (not writable); remove the lines between '$BLOCK_START' and '$BLOCK_END' yourself."
    fi
  done
}
if [ "$UNINSTALL" = 1 ]; then
  # an installed copy can uninstall itself: when run from inside the folder, continue from a temporary copy
  if [ "$DEST_SET" = 0 ] && [ -f "$SRC_DIR/$MARKER" ]; then DEST="$SRC_DIR"; fi
  case "$SRC_DIR/" in
    "$DEST"/*)
      if [ "${SDR_UNINSTALL_COPY:-0}" != 1 ]; then
        tmp="$(mktemp "${TMPDIR:-/tmp}/sdr-uninstall.XXXXXX")" || die "mktemp failed"
        cp "${BASH_SOURCE[0]}" "$tmp"
        SDR_UNINSTALL_COPY=1 exec /bin/bash "$tmp" --uninstall --dir "$DEST" $( [ "$ASSUME_YES" = 1 ] && echo --yes )
      fi ;;
  esac
  step "Uninstalling from $DEST"
  if [ -d "$DEST" ]; then
    [ -f "$DEST/$MARKER" ] || die "$DEST does not look like an SDR console install (no $MARKER); not removing it."
    # the start-at-login item; older versions do not have this command
    grep -q do_autostart "$DEST/tools/sdr-console.sh" 2>/dev/null && /bin/bash "$DEST/tools/sdr-console.sh" autostart off --quiet
    [ -f "$DEST/tools/sdr-console.sh" ] && /bin/bash "$DEST/tools/sdr-console.sh" stop --quiet --no-sudo
    if confirm "Remove the folder $DEST ?"; then
      rm -rf "$DEST" 2>/dev/null || { warn "some files could not be removed; try: sudo rm -rf \"$DEST\""; }
      [ -d "$DEST" ] || say "Folder removed."
    else
      say "Folder kept."
    fi
  else
    say "No folder at $DEST."
  fi
  if [ -f "$BIN_DIR/$CMD_NAME" ] && grep -qF "$DEST/tools/sdr-console.sh" "$BIN_DIR/$CMD_NAME" 2>/dev/null; then
    rm -f "$BIN_DIR/$CMD_NAME" && say "Command $BIN_DIR/$CMD_NAME removed."
  fi
  # the command for all users, from get-mac.sh
  if grep -q 'installed by get-mac.sh' /usr/local/bin/$CMD_NAME 2>/dev/null; then
    say "Removing /usr/local/bin/$CMD_NAME (needs administrator rights)."
    sudo rm -f /usr/local/bin/$CMD_NAME || warn "not removed; do it yourself with: sudo rm /usr/local/bin/$CMD_NAME"
  fi
  remove_path_lines
  [ "${SDR_UNINSTALL_COPY:-0}" = 1 ] && rm -f "${BASH_SOURCE[0]}"
  say ""; say "Uninstalled."
  exit 0
fi

# ---------------------------------------------------------------- package check
step "Checking the package in $SRC_DIR"
for f in index.html js/log.js js/app.js js/source-rtl.js js/usb-worker.js js/vendor/webrtlsdr.js tools/sdr-console.sh tools/sdr-server.pl tools/sdr-server.py; do
  [ -f "$SRC_DIR/$f" ] || die "missing $f - run install-mac.sh from the v3 folder of the download."
done
say "Package complete."

# ---------------------------------------------------------------- copy
fix_ownership() {   # dir: offer sudo chown when files belong to someone else
  local dir="$1" me; me="$(id -un)"
  [ -e "$dir" ] || return 0
  if [ -n "$(find "$dir" ! -user "$me" -print 2>/dev/null | head -n 1)" ]; then
    warn "$dir contains files owned by another user (an earlier install with sudo?)."
    if confirm "Fix with: sudo chown -R $me \"$dir\" ?"; then
      sudo chown -R "$me" "$dir" || die "chown failed"
    else
      die "cannot update $dir. Fix it with: sudo chown -R $me \"$dir\""
    fi
  fi
}

if [ "$SRC_DIR" = "$DEST" ]; then
  step "Installing in place ($DEST)"
else
  step "Installing to $DEST"
  if [ -d "$DEST" ] && [ -n "$(ls -A "$DEST" 2>/dev/null)" ]; then
    [ -f "$DEST/$MARKER" ] || die "$DEST already exists and is not an SDR console install. Choose another folder with --dir."
    fix_ownership "$DEST"
    [ -f "$DEST/tools/sdr-console.sh" ] && /bin/bash "$DEST/tools/sdr-console.sh" stop --quiet --no-sudo
    say "Replacing the earlier install (settings live in the browser and are kept)."
    find "$DEST" -mindepth 1 -maxdepth 1 ! -name .run -exec rm -rf {} + 2>/dev/null
  fi
  parent="$(dirname "$DEST")"
  # only the install folder itself is ever re-owned; for its parent we just need write access
  mkdir -p "$parent" 2>/dev/null; [ -w "$parent" ] || die "cannot write to $parent - choose another folder with --dir"
  mkdir -p "$DEST" || die "cannot create $DEST"
  [ -w "$DEST" ] || die "$DEST is not writable"
  # .run holds this install's logs and settings: never replace it with the one from the download folder
  [ -d "$DEST/.run" ] && { rm -rf "$DEST/.run-keep"; mv "$DEST/.run" "$DEST/.run-keep" || die "cannot move $DEST/.run"; }
  if command -v ditto >/dev/null 2>&1; then
    ditto "$SRC_DIR" "$DEST" || die "copy failed"
  else
    cp -R "$SRC_DIR/." "$DEST/" || die "copy failed"
  fi
  rm -rf "$DEST/.git" "$DEST/.run"
  [ -d "$DEST/.run-keep" ] && mv "$DEST/.run-keep" "$DEST/.run"
  rm -f "$DEST/.run/server.pid" "$DEST/.run/port"
  say "Files copied."
fi
{
  echo "IC-R8600 SDR console v3"
  echo "installed: $(date '+%Y-%m-%d %H:%M:%S')"
  echo "from: $SRC_DIR"
  echo "macOS: $OSVER ($OSNAME)"
} > "$DEST/$MARKER" 2>/dev/null || die "cannot write to $DEST"

# ---------------------------------------------------------------- permissions
step "Fixing permissions"
FIXOPT="--no-sudo"; [ "$ASSUME_YES" = 1 ] && FIXOPT="--yes"
/bin/bash "$DEST/tools/sdr-console.sh" fix $FIXOPT
# the downloaded package too, so start-mac.command can be double-clicked there as well
if [ "$SRC_DIR" != "$DEST" ] && [ -w "$SRC_DIR" ]; then
  /bin/bash "$SRC_DIR/tools/sdr-console.sh" fix --quiet --no-sudo >/dev/null 2>&1
fi

# ---------------------------------------------------------------- command + PATH
step "Installing the command '$CMD_NAME'"
fix_ownership "$BIN_DIR"
mkdir -p "$BIN_DIR" || die "cannot create $BIN_DIR"
{
  echo '#!/bin/bash'
  echo '# sdr-console - IC-R8600 SDR console (installed by install-mac.sh)'
  printf 'exec /bin/bash %q "$@"\n' "$DEST/tools/sdr-console.sh"
} > "$BIN_DIR/$CMD_NAME" || die "cannot write $BIN_DIR/$CMD_NAME"
chmod 755 "$BIN_DIR/$CMD_NAME"
say "Installed $BIN_DIR/$CMD_NAME"

ON_PATH=0
case ":$PATH:" in *":$BIN_DIR:"*) ON_PATH=1 ;; esac
if [ "$DO_PATH" = 1 ]; then
  rcs="$HOME/.zprofile"                                     # zsh is the default shell since Catalina
  case "${SHELL:-}" in */bash) rcs="$rcs $HOME/.bash_profile" ;; esac
  [ -f "$HOME/.bash_profile" ] && case "$rcs" in *bash_profile*) ;; *) rcs="$rcs $HOME/.bash_profile" ;; esac
  for rc in $rcs; do
    if [ -f "$rc" ] && grep -qF "$BLOCK_START" "$rc" 2>/dev/null; then continue; fi
    if [ -e "$rc" ] && [ ! -w "$rc" ]; then
      warn "${rc/#$HOME/\~} is not writable (owned by $(ls -ld "$rc" | awk '{print $3}')); fix with: sudo chown $(id -un) \"$rc\""
      continue
    fi
    printf '\n%s\nexport PATH="$HOME/.local/bin:$PATH"\n%s\n' "$BLOCK_START" "$BLOCK_END" >> "$rc" && say "Added ~/.local/bin to PATH in ${rc/#$HOME/\~}"
  done
fi

# ---------------------------------------------------------------- start
if [ "$DO_START" = 1 ]; then
  step "Starting the console"
  SOPT=""; [ -n "$PORT" ] && SOPT="--port $PORT"; [ "$NO_BROWSER" = 1 ] && SOPT="$SOPT --no-browser"
  /bin/bash "$DEST/tools/sdr-console.sh" start $SOPT || warn "the server did not start; try: $BIN_DIR/$CMD_NAME doctor"
fi

# ---------------------------------------------------------------- summary
step "Done"
say "Installed in:   $DEST"
say "Menu:           $CMD_NAME"
say "At login:       $CMD_NAME autostart on   starts the server when you log in (also in the menu)"
say "Command:        $CMD_NAME start | stop | status | open | log | doctor | fix | autostart | update | uninstall"
say "Problems?       $CMD_NAME start log   writes a log file for finding the cause"
if [ "$ON_PATH" = 0 ]; then
  say "                (open a new Terminal window first, or use the full path: $BIN_DIR/$CMD_NAME)"
fi
say "Double-click:   $DEST/start-mac.command"
say "Browser:        Chrome or Edge (Safari/Firefox: simulation only, no WebUSB)"
say "RTL-SDR:        no driver needed; on Apple silicon answer 'Allow' when macOS asks to connect the accessory"

# the command window; get-mac.sh (its temporary folder is sdr-install.*) opens it itself
case "$SRC_DIR" in */sdr-install.*) exit 0 ;; esac
if [ "$DO_START" = 1 ] && [ -t 0 ] && [ -t 1 ]; then exec /bin/bash "$DEST/tools/sdr-console.sh" menu; fi
exit 0
