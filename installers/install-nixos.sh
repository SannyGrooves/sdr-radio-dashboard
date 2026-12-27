#!/usr/bin/env bash
# =============================================================================
# install-nixos.sh - automatic installer of the IC-R8600 SDR console for NixOS.
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-nixos.sh)"
# or, from a downloaded copy of the repo:
#   bash installers/install-nixos.sh
#
# What it does:
#   1. copies the console and its NixOS module to /etc/nixos/sdr-console
#   2. adds ./sdr-console to the imports in /etc/nixos/configuration.nix (shows the change and asks first; keeps a backup)
#   3. runs nixos-rebuild switch: the command sdr-console, a menu entry, USB access for the dongle, no TV driver,
#      and Chromium if there is no browser with WebUSB
#   4. starts the console
# If the rebuild fails, the configuration is put back. Works with and without flakes. Run it again to update.
# Your own settings go in /etc/nixos/sdr-console/default.nix; an update leaves that file alone.
#
# Options (after a word such as 'sdr' when you use the curl line):
#   --yes          do not ask questions     --no-start    do not start the console
#   --no-chromium  do not add a browser     --no-browser  start the server but do not open the browser
#   --no-rebuild   only change the configuration; you run nixos-rebuild yourself
#   --flake REF    passed on to nixos-rebuild, for example --flake /etc/nixos#laptop
#   --uninstall    remove it from the configuration and rebuild
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch; SDR_NIXOS_DIR if your
# configuration.nix is not in /etc/nixos.
# =============================================================================
set -u

REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
ETC="${SDR_NIXOS_DIR:-/etc/nixos}"
YES=0; START=1; CHROMIUM=1; REBUILD=1; NO_BROWSER=""; UNINSTALL=0; FLAKE=(); TMP=""

step() { printf '\n==> %s\n' "$*"; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
ask()  {   # reads from the terminal, because stdin can be the script itself (curl ... | bash)
  [ "$YES" = 0 ] || return 0
  local a
  { read -r -p "$1 [y/N] " a < /dev/tty; } 2>/dev/tty || return 1
  case "$a" in y|Y|yes|j|J|ja) return 0 ;; *) return 1 ;; esac
}
have() { command -v "$1" >/dev/null 2>&1; }
admin() { if [ -w "$ETC" ] && [ -w "$ETC/configuration.nix" ]; then "$@"; else sudo "$@"; fi; }

add_import() {   # configuration.nix -> the same with ./sdr-console in its imports; fails if there is no plain list
  awk '
    !done && /^[[:space:]]*imports[[:space:]]*=[[:space:]]*(\[|$)/ { want = 1 }
    want && !done && !/^[[:space:]]*#/ && (i = index($0, "[")) {
      print substr($0, 1, i) " ./sdr-console" substr($0, i + 1); done = 1; next
    }
    want && !done && /;/ { want = 0 }
    { print }
    END { exit !done }' "$1"
}
remove_import() { sed 's/\[ \.\/sdr-console/[/; s/[[:space:]]\.\/sdr-console\([][:space:]]\|$\)/\1/' "$1"; }
imported() { sed 's/#.*//' "$ETC/configuration.nix" | grep -q '\./sdr-console\b'; }

set_config() {   # new file: check, show, ask, put in place
  nix-instantiate --parse "$1" >/dev/null || die "the changed configuration.nix is not valid; nothing changed"
  diff -u "$ETC/configuration.nix" "$1"
  ask "Change $ETC/configuration.nix like this?" || die "stopped; nothing changed"
  # cat keeps the owner, the mode and a symbolic link
  admin cp -L "$ETC/configuration.nix" "$ETC/configuration.nix.before-sdr-console" &&
    admin sh -c 'cat "$1" > "$2"' sh "$1" "$ETC/configuration.nix" || die "cannot write $ETC/configuration.nix"
}

track() {   # a flake in a git repository only sees files that git knows
  if have git && [ -e "$ETC/flake.nix" ] && admin git -C "$ETC" rev-parse --git-dir >/dev/null 2>&1; then
    admin git -C "$ETC" add --intent-to-add --force sdr-console || die "git add failed in $ETC"
  fi
}
rebuild() { sudo nixos-rebuild switch "${FLAKE[@]}"; }

restore() {   # back to what was there before this run
  admin sh -c 'cat "$1" > "$2"' sh "$TMP/configuration.nix.old" "$ETC/configuration.nix"
  admin rm -rf "$ETC/sdr-console"
  if [ -d "$TMP/sdr-console.old" ]; then admin cp -R "$TMP/sdr-console.old" "$ETC/sdr-console"
  elif have git && [ -e "$ETC/flake.nix" ]; then admin git -C "$ETC" rm -rq --cached --ignore-unmatch sdr-console 2>/dev/null; fi
}

uninstall() {
  step "Removing the SDR console"
  if have sdr-console; then sdr-console stop; sdr-console autostart off; fi
  if imported; then
    remove_import "$ETC/configuration.nix" > "$TMP/configuration.nix"
    set_config "$TMP/configuration.nix"
    ! imported || die "remove ./sdr-console from $ETC/configuration.nix yourself, then run this again"
  fi
  if [ "$REBUILD" = 1 ] && ! rebuild; then restore; die "nixos-rebuild failed; the configuration is as it was"; fi
  admin rm -rf "$ETC/sdr-console"
  echo "Removed. Your stations and logs are still in ${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console/data"
}

main() {
  local here="" src="" b browser=null
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes|-y) YES=1 ;;
      --no-start) START=0 ;;
      --no-chromium) CHROMIUM=0 ;;
      --no-browser) NO_BROWSER="--no-browser" ;;
      --no-rebuild) REBUILD=0 ;;
      --flake) [ $# -ge 2 ] || die "--flake needs a value"; FLAKE=(--flake "$2"); shift ;;
      --uninstall) UNINSTALL=1 ;;
      *) die "unknown option: $1" ;;
    esac
    shift
  done
  [ -e /etc/NIXOS ] || [ -n "${SDR_NIXOS_DIR:-}" ] || die "this is not NixOS. On Ubuntu and Debian use install-ubuntu.sh."
  [ "$(id -u)" != 0 ] || die "run this as your normal user, without sudo. It asks for your password when needed."
  [ -f "$ETC/configuration.nix" ] || die "$ETC/configuration.nix not found. Is it somewhere else? Set SDR_NIXOS_DIR to that folder."

  TMP="$(mktemp -d)" || die "cannot create a temporary folder"
  trap 'rm -rf "$TMP"' EXIT
  cp -L "$ETC/configuration.nix" "$TMP/configuration.nix.old" || die "cannot read $ETC/configuration.nix"
  [ ! -d "$ETC/sdr-console" ] || cp -R "$ETC/sdr-console" "$TMP/sdr-console.old" || die "cannot read $ETC/sdr-console"
  if [ "$UNINSTALL" = 1 ]; then uninstall; return; fi

  # this file inside a copy of the repo: use that copy; otherwise download
  [ -z "${BASH_SOURCE[0]:-}" ] || here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd -P)"
  if [ -n "$here" ] && [ -f "$here/../v3/index.html" ] && [ -f "$here/nixos/module.nix" ]; then
    src="$(cd "$here/.." && pwd -P)"
  else
    step "Downloading $REPO ($BRANCH)"
    src="$TMP/repo"; mkdir "$src"
    curl -fsSL -o "$TMP/repo.tar.gz" "$REPO/archive/refs/heads/$BRANCH.tar.gz" &&
      tar -xzf "$TMP/repo.tar.gz" -C "$src" --strip-components 1 || die "download failed. Check the internet connection and try again."
  fi
  [ -f "$src/installers/nixos/module.nix" ] || die "installers/nixos/module.nix is missing in $src"

  step "Preparing $ETC/sdr-console"
  if ! imported; then
    add_import "$ETC/configuration.nix" > "$TMP/configuration.nix" ||
      die "no 'imports = [ ... ]' found in $ETC/configuration.nix. Add this line to it and run the installer again:
  imports = [ ./sdr-console ];"
    set_config "$TMP/configuration.nix"
  fi
  mkdir -p "$TMP/new/src/installers"
  if [ -f "$ETC/sdr-console/default.nix" ]; then
    cp "$ETC/sdr-console/default.nix" "$TMP/new/"
  else
    [ "$CHROMIUM" = 0 ] || browser=pkgs.chromium
    for b in google-chrome google-chrome-stable chromium microsoft-edge brave; do have "$b" && browser=null; done
    cat > "$TMP/new/default.nix" <<EOF
# Settings of the SDR console. An update leaves this file alone.
{ pkgs, ... }:
{
  imports = [ ./module.nix ];
  programs.sdr-console.enable = true;
  # a browser with WebUSB, for example pkgs.chromium; null = you already have one
  programs.sdr-console.browser = $browser;
}
EOF
  fi
  cp "$src/installers/nixos/module.nix" "$TMP/new/" && cp -R "$src/v3" "$TMP/new/src/" &&
    cp -R "$src/installers/linux" "$TMP/new/src/installers/" && rm -rf "$TMP/new/src/v3/.run" &&
    admin rm -rf "$ETC/sdr-console" && admin cp -R "$TMP/new" "$ETC/sdr-console" &&
    admin chmod -R u+rwX,go+rX "$ETC/sdr-console" || { restore; die "cannot write $ETC/sdr-console; the configuration is as it was"; }
  track
  echo "Done."

  if [ "$REBUILD" = 0 ]; then
    echo "Now run: sudo nixos-rebuild switch    and then: sdr-console start"
    return
  fi
  step "nixos-rebuild switch (the first time this can take a few minutes)"
  rebuild || { restore; die "nixos-rebuild failed; the configuration is as it was"; }
  # give a dongle that is plugged in its new permission, and take the TV driver away without a restart
  sudo udevadm trigger --subsystem-match=usb --action=change
  [ ! -d /sys/module/dvb_usb_rtl28xxu ] || sudo modprobe -r dvb_usb_rtl28xxu || echo "Restart the computer once: the TV driver is in use."

  if [ "$START" = 1 ]; then
    step "Starting"
    # restart: an older version may still run
    /run/current-system/sw/bin/sdr-console restart $NO_BROWSER || die "the console did not start"
  fi
  step "Finished"
  echo "Open it from the applications menu, or type: sdr-console open"
  echo "All commands: sdr-console help"
}

main "$@"
