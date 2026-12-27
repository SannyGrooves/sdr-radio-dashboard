#!/bin/bash
# =============================================================================
# install-ubuntu.sh - automatic installer of the IC-R8600 SDR console for Ubuntu
# (also Debian, Linux Mint, Pop!_OS and other systems with apt).
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-ubuntu.sh)"
# or, from a downloaded copy of the repo:
#   bash installers/install-ubuntu.sh
#
# What it does:
#   1. installs python3 and curl if they are missing
#   2. installs Google Chrome if there is no browser with WebUSB (asks first; Chromium on ARM)
#   3. keeps the TV driver away from the RTL-SDR dongle and allows the logged-in user to open it
#   4. copies the console to ~/.local/share/sdr-console/app, with a menu entry and the command sdr-console
#   5. starts the console
# Run it as your normal user. It uses sudo only for steps 1 to 3. Run it again to update; your stations are kept.
#
# Options (after a word such as 'sdr' when you use the curl line):
#   --yes         do not ask questions      --no-start    do not start the console
#   --no-chrome   do not install a browser  --no-browser  start the server but do not open the browser
#   --uninstall   remove everything this installer added (python3, curl and the browser stay)
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch.
# =============================================================================
set -u

REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console"
MENU="${XDG_DATA_HOME:-$HOME/.local/share}/applications/sdr-console.desktop"
BIN="$HOME/.local/bin/sdr-console"
RULES=/etc/udev/rules.d/70-sdr-console.rules
BLACKLIST=/etc/modprobe.d/sdr-console.conf
MARK="# sdr-console command, written by install-ubuntu.sh"
YES=0; START=1; CHROME=1; NO_BROWSER=""; UNINSTALL=0; TMP=""

step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
ask()  {   # reads from the terminal, because stdin can be the script itself (curl ... | bash)
  [ "$YES" = 0 ] || return 0
  local a
  { read -r -p "$1 [y/N] " a < /dev/tty; } 2>/dev/tty || return 1
  case "$a" in y|Y|yes|j|J|ja) return 0 ;; *) return 1 ;; esac
}
have() { command -v "$1" >/dev/null 2>&1; }
apt_install() {
  sudo apt-get update -q || warn "apt-get update reported a problem; trying to install anyway"
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -yq "$@"
}
reload_udev() {   # there is no udev in a container
  sudo udevadm control --reload-rules 2>/dev/null && sudo udevadm trigger --subsystem-match=usb --action=change 2>/dev/null
}

uninstall() {
  step "Removing the SDR console"
  if [ -x "$BIN" ] && grep -qF "$MARK" "$BIN"; then
    "$BIN" stop; "$BIN" autostart off
    rm -f "$BIN"
  fi
  rm -f "$MENU"
  rm -rf "$BASE/app"
  if [ -e "$RULES" ] || [ -e "$BLACKLIST" ]; then
    sudo rm -f "$RULES" "$BLACKLIST" || warn "not removed: $RULES and $BLACKLIST"
    reload_udev
  fi
  if [ -d "$BASE/data" ]; then
    # --yes does not answer this one: the stations cannot be brought back
    if [ "$YES" = 0 ] && ask "Also delete your stored stations and logs?"; then rm -rf "$BASE"; else echo "Your stations and logs are still in $BASE/data"; fi
  fi
  echo "Removed."
}

install_browser() {
  local b
  for b in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable brave-browser brave; do
    if have "$b"; then echo "Found $b."; return 0; fi
  done
  echo "No Chrome, Chromium, Edge or Brave found. Firefox cannot use the dongle."
  if [ "$CHROME" = 0 ] || ! ask "Install one now?"; then
    warn "no browser installed: the console will only work as a simulation."; return 0
  fi
  if [ "$(dpkg --print-architecture)" = amd64 ]; then
    curl -fL --progress-bar -o "$TMP/google-chrome.deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb &&
      chmod 755 "$TMP" && apt_install "$TMP/google-chrome.deb" || warn "Google Chrome was not installed. Install it yourself from https://www.google.com/chrome/"
  elif have snap; then      # Google makes no Chrome for ARM Linux
    sudo snap install chromium || warn "Chromium was not installed."
  else
    apt_install chromium || warn "Chromium was not installed."
  fi
}

main() {
  local here="" src="" f missing=() q
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes|-y) YES=1 ;;
      --no-start) START=0 ;;
      --no-chrome) CHROME=0 ;;
      --no-browser) NO_BROWSER="--no-browser" ;;
      --uninstall) UNINSTALL=1 ;;
      *) die "unknown option: $1" ;;
    esac
    shift
  done
  [ "$(id -u)" != 0 ] || die "run this as your normal user, without sudo. It asks for your password when needed."
  have apt-get || die "this installer needs apt (Ubuntu, Debian, Mint). On NixOS use install-nixos.sh, on other systems v3/start-linux.sh."
  have sudo || die "sudo is not installed"
  if [ "$UNINSTALL" = 1 ]; then uninstall; return; fi

  TMP="$(mktemp -d)" || die "cannot create a temporary folder"
  trap 'rm -rf "$TMP"' EXIT

  step "Checking python3 and curl"
  have python3 || missing+=(python3)
  have curl || missing+=(curl ca-certificates)
  if [ ${#missing[@]} -gt 0 ]; then apt_install "${missing[@]}" || die "could not install: ${missing[*]}"; fi
  python3 -c 'import sys; sys.exit(sys.version_info < (3, 7))' || die "Python 3.7 or newer is needed"
  echo "$(python3 --version), curl: present"

  # this file inside a copy of the repo: use that copy; otherwise download
  [ -z "${BASH_SOURCE[0]:-}" ] || here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd -P)"
  if [ -n "$here" ] && [ -f "$here/../v3/index.html" ] && [ -f "$here/linux/sdr-console.sh" ]; then
    src="$(cd "$here/.." && pwd -P)"
  else
    step "Downloading $REPO ($BRANCH)"
    src="$TMP/repo"; mkdir "$src"
    curl -fsSL -o "$TMP/repo.tar.gz" "$REPO/archive/refs/heads/$BRANCH.tar.gz" &&
      tar -xzf "$TMP/repo.tar.gz" -C "$src" --strip-components 1 || die "download failed. Check the internet connection and try again."
  fi
  for f in v3/index.html v3/tools/sdr-server.py installers/linux/sdr-console.sh installers/linux/70-sdr-console.rules; do
    [ -f "$src/$f" ] || die "$f is missing in $src"
  done

  step "Browser"
  install_browser
  if have snap && snap list chromium >/dev/null 2>&1; then
    sudo snap connect chromium:raw-usb && echo "Chromium (snap) may use USB devices."
  fi

  step "RTL-SDR dongle: USB permission and TV driver"
  if ! cmp -s "$src/installers/linux/70-sdr-console.rules" "$RULES" || [ ! -e "$BLACKLIST" ]; then
    sudo install -D -m 644 "$src/installers/linux/70-sdr-console.rules" "$RULES" &&
      printf '%s\n' '# the TV driver keeps the browser from opening an RTL-SDR dongle (SDR console installer)' 'blacklist dvb_usb_rtl28xxu' |
        sudo install -D -m 644 /dev/stdin "$BLACKLIST" || die "could not write in /etc"
    reload_udev
  fi
  if [ -d /sys/module/dvb_usb_rtl28xxu ]; then
    sudo modprobe -r dvb_usb_rtl28xxu || warn "the TV driver is in use; restart the computer once."
  fi
  echo "Done."

  step "Installing to $BASE/app"
  if [ -e "$BIN" ] && ! grep -qF "$MARK" "$BIN"; then die "$BIN already exists and is not from this installer"; fi
  rm -rf "$BASE/app.new"
  mkdir -p "$BASE/app.new" "$BASE/data" "$(dirname "$BIN")" "$(dirname "$MENU")" &&
    cp -R "$src/v3" "$src/installers" "$BASE/app.new/" && rm -rf "$BASE/app.new/v3/.run" || die "copy failed"
  # stations stored earlier by a console that ran from this download
  if [ ! -e "$BASE/data/stations.json" ] && [ -f "$src/v3/.run/stations.json" ]; then
    cp "$src/v3/.run/stations.json" "$BASE/data/" && echo "Your stored stations were copied from $src/v3/.run."
  fi
  [ ! -x "$BIN" ] || "$BIN" stop
  rm -rf "$BASE/app" && mv "$BASE/app.new" "$BASE/app" || die "could not replace $BASE/app"
  q="$(printf '%s' "$BASE/app/installers/linux/sdr-console.sh" | sed "s/'/'\\\\''/g")"
  printf '%s\n' '#!/bin/sh' "$MARK" "exec sh '$q' \"\$@\"" > "$BIN" && chmod 755 "$BIN" || die "cannot write $BIN"
  # quoting rules for Exec: see autostart in linux/sdr-console.sh
  cat > "$MENU" <<EOF || die "cannot write $MENU"
[Desktop Entry]
Type=Application
Name=SDR Console
Comment=IC-R8600 style console for RTL-SDR
Exec="$(printf '%s' "$BIN" | sed 's/[\"`$]/\\&/g; s/\\/\\\\/g; s/%/%%/g')" open
Icon=audio-card
Terminal=false
Categories=AudioVideo;Audio;HamRadio;
EOF
  echo "Command: $BIN"
  echo "Menu entry: SDR Console"

  if [ "$START" = 1 ]; then
    step "Starting"
    "$BIN" start $NO_BROWSER || die "the console did not start"
  fi

  step "Finished"
  echo "Open it from the applications menu, or type: sdr-console open"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) echo "Log out and in once before the command sdr-console works; until then use $BIN" ;;
  esac
  echo "Is the dongle plugged in already? Unplug it and plug it in again once."
  echo "All commands: sdr-console help"
}

main "$@"
