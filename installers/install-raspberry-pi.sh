#!/bin/bash
# =============================================================================
# install-raspberry-pi.sh - the SDR radio server for a Raspberry Pi with the RTL-SDR dongle plugged in.
# Raspberry Pi OS or Debian 12 (bookworm) or newer, also without a screen (Lite). Ubuntu 24.04 or newer works too.
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-raspberry-pi.sh)"
# or, from a downloaded copy of the repo:
#   bash installers/install-raspberry-pi.sh
#
# What it does:
#   1. installs nodejs, rtl-sdr, curl and avahi-daemon (the name raspberrypi.local) from Debian; no browser and no npm
#   2. keeps the TV driver away from the dongle and gives your user access to it
#   3. copies the server to ~/.local/share/sdr-console/pi and adds the command server-cli.sh
#   4. adds the service sdr-server, which starts with the Pi and starts again after any error
#   5. offers to switch SSH on if it is off
# Run it as your normal user; it uses sudo where needed. Run it again to update; stations and settings are kept.
#
# Options (after a word such as 'sdr' when you use the curl line):
#   --yes  no questions (also switches SSH on)   --port N  instead of 8080   --no-start   --no-ssh   --uninstall
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch.
# =============================================================================
set -u

REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console"
APP="$BASE/pi"
BIN=/usr/local/bin/server-cli.sh      # a place that 'ssh pi server-cli.sh' finds too
UNIT=/etc/systemd/system/sdr-server.service
BLACKLIST=/etc/modprobe.d/sdr-server.conf
YES=0; START=1; SSH=1; UNINSTALL=0; PORT=""; TMP=""

step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
ask()  {   # reads from the terminal, because stdin can be the script itself
  [ "$YES" = 0 ] || return 0
  local a
  { read -r -p "$1 [y/N] " a < /dev/tty; } 2>/dev/tty || return 1
  case "$a" in y|Y|yes|j|J|ja) return 0 ;; *) return 1 ;; esac
}
have() { command -v "$1" >/dev/null 2>&1; }
systemd() { [ -d /run/systemd/system ]; }      # not in a container
ours() { [ -L "$BIN" ] && [ "$(readlink "$BIN")" = "$APP/server/server-cli.sh" ]; }

uninstall() {
  step "Removing the SDR radio server"
  if [ -e "$UNIT" ]; then
    if systemd; then sudo systemctl disable --now sdr-server; fi
    sudo rm -f "$UNIT"; if systemd; then sudo systemctl daemon-reload; fi
  elif [ -x "$APP/server/server-cli.sh" ]; then "$APP/server/server-cli.sh" stop; fi
  if ours; then sudo rm -f "$BIN"; fi
  [ ! -e "$BLACKLIST" ] || sudo rm -f "$BLACKLIST"
  rm -rf "$APP"
  if [ -d "$BASE/data" ]; then echo "Your stations and settings are still in $BASE/data"; fi
  echo "Removed. The Debian packages stay: nodejs, rtl-sdr, curl and avahi-daemon."
}

main() {
  local here="" src="" f
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes|-y) YES=1 ;;
      --no-start) START=0 ;;
      --no-ssh) SSH=0 ;;
      --port) [ $# -ge 2 ] || die "--port needs a number"; PORT="$2"; shift ;;
      --uninstall) UNINSTALL=1 ;;
      *) die "unknown option: $1" ;;
    esac
    shift
  done
  case "$PORT" in *[!0-9]*) die "--port needs a number" ;; esac
  [ -z "$PORT" ] || { [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ]; } || die "choose a port from 1024 to 65535"
  [ "$(id -u)" != 0 ] || die "run this as your normal user, without sudo. It asks for your password when needed."
  have apt-get || die "this installer needs apt (Raspberry Pi OS, Debian, Ubuntu)"
  have sudo || die "sudo is not installed"
  if [ "$UNINSTALL" = 1 ]; then uninstall; return; fi

  TMP="$(mktemp -d)" || die "cannot create a temporary folder"
  trap 'rm -rf "$TMP"' EXIT

  step "Packages"
  sudo apt-get update -q || warn "apt-get update reported a problem; trying to install anyway"
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends nodejs rtl-sdr curl ca-certificates avahi-daemon || die "the packages could not be installed"
  node -e 'process.exit(+process.versions.node.split(".")[0] < 18 ? 1 : 0)' ||
    die "Node.js 18 or newer is needed and this system has $(node -v). Install Raspberry Pi OS / Debian 12 or newer."
  echo "Node.js $(node -v), rtl_tcp: $(command -v rtl_tcp)"

  # this file inside a copy of the repo: use that copy; otherwise download
  [ -z "${BASH_SOURCE[0]:-}" ] || here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd -P)"
  if [ -n "$here" ] && [ -f "$here/../server/server.js" ]; then src="$(cd "$here/.." && pwd -P)"
  else
    step "Downloading $REPO ($BRANCH)"
    src="$TMP/repo"; mkdir "$src"
    curl -fsSL -o "$TMP/repo.tar.gz" "$REPO/archive/refs/heads/$BRANCH.tar.gz" &&
      tar -xzf "$TMP/repo.tar.gz" -C "$src" --strip-components 1 || die "download failed. Check the internet connection and try again."
  fi
  for f in v3/index.html server/server.js server/server-cli.sh v3/js/dsp-worker.js v3/data/library.csv; do [ -f "$src/$f" ] || die "$f is missing in $src"; done

  step "RTL-SDR dongle"
  printf '%s\n' '# the TV driver keeps other programs from opening an RTL-SDR dongle (SDR radio server)' 'blacklist dvb_usb_rtl28xxu' |
    sudo install -D -m 644 /dev/stdin "$BLACKLIST" || die "could not write in /etc"
  if [ -d /sys/module/dvb_usb_rtl28xxu ]; then sudo modprobe -r dvb_usb_rtl28xxu || warn "the TV driver is in use; restart the Pi once."; fi
  sudo groupadd -f plugdev && sudo usermod -aG plugdev "$(id -un)" || warn "you were not added to the group plugdev"
  sudo udevadm control --reload-rules 2>/dev/null && sudo udevadm trigger --subsystem-match=usb --action=change 2>/dev/null
  echo "Done."

  step "Installing to $APP"
  if [ -e "$BIN" ] && ! ours; then die "$BIN already exists and is not from this installer"; fi
  rm -rf "$APP.new"
  mkdir -p "$APP.new/v3" "$APP.new/installers" "$BASE/data" && cp -R "$src/server" "$APP.new/" && cp -R "$src/v3/index.html" "$src/v3/handleiding.html" "$src/v3/css" "$src/v3/img" "$src/v3/js" "$src/v3/data" "$APP.new/v3/" &&
    cp "$src/installers/install-raspberry-pi.sh" "$APP.new/installers/" && chmod 755 "$APP.new/server/server-cli.sh" || die "copy failed"
  if [ -e "$UNIT" ] && systemd; then sudo systemctl stop sdr-server; elif [ -x "$APP/server/server-cli.sh" ]; then "$APP/server/server-cli.sh" stop; fi
  rm -rf "$APP" && mv "$APP.new" "$APP" || die "could not replace $APP"
  sudo ln -sfn "$APP/server/server-cli.sh" "$BIN" || die "cannot write $BIN"
  [ -z "$PORT" ] || echo "PORT=$PORT" > "$BASE/data/server-cli.conf"
  echo "Command: server-cli.sh"

  if systemd; then
    step "Service"
    case "$HOME$BASE" in *[[:space:]%\"\\]*) die "the path of your home folder has a character that systemd does not accept" ;; esac
    sudo tee "$UNIT" >/dev/null <<EOF || die "cannot write $UNIT"
# written by install-raspberry-pi.sh of the SDR console
[Unit]
Description=SDR radio server (RTL-SDR, command line in the browser)
After=network.target
# never give up, however often it stops
StartLimitIntervalSec=0

[Service]
User=$(id -un)
SupplementaryGroups=plugdev
Environment=HOME=$HOME SDR_DATA=$BASE/data
ExecStart=$APP/server/server-cli.sh run
Restart=always
RestartSec=3
# the sound goes before other work
Nice=-5
TimeoutStopSec=10
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
    sudo systemctl daemon-reload && sudo systemctl enable sdr-server || die "the service could not be added"
  fi

  if [ "$SSH" = 1 ] && systemd && ! systemctl is-active -q ssh && ! systemctl is-active -q ssh.socket; then
    step "SSH"
    if ask "SSH is off. Switch it on, so that you can reach the Pi from another computer? Use a strong password for your user."; then
      have sshd || [ -x /usr/sbin/sshd ] || sudo env DEBIAN_FRONTEND=noninteractive apt-get install -yq openssh-server
      sudo systemctl enable --now ssh || warn "SSH was not switched on"
    fi
  fi

  if [ "$START" = 1 ]; then step "Starting"; "$BIN" start || die "the server did not start"; fi
  step "Finished"
  echo "Command line of the radio: server-cli.sh      From another computer: ssh $(id -un)@$(hostname) server-cli.sh"
  echo "Everyone on your home network can operate the radio. Set a password with: server-cli.sh password"
  echo "Problems with the dongle? server-cli.sh doctor"
}

main "$@"
