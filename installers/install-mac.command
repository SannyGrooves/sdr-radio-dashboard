#!/bin/bash
# =============================================================================
# install-mac.command - automatic installer of the IC-R8600 SDR console for macOS (Catalina 10.15 or newer).
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-mac.command)"
# or, from a downloaded copy of the repo: double-click this file, or in Terminal
#   bash installers/install-mac.command
#
# What it does:
#   1. installs Google Chrome if there is no browser with WebUSB (asks first)
#   2. installs and starts the console with v3/install-mac.sh, or with v3/get-mac.sh when it has to be downloaded
# macOS needs no driver for the dongle, and the web server runs on the Perl that macOS has.
# Run it again to update. Run it as your normal user, without sudo.
#
# Options (after a word such as 'sdr' when you use the curl line):
#   --no-chrome   do not install a browser
#   --uninstall   remove the console
#   --yes and all other options go to install-mac.sh, for example --no-start, --no-browser, --port N, --dir PATH
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch.
# =============================================================================
set -u

REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister      # the list of apps
YES=0; CHROME=1; UNINSTALL=0; TMP=""; MOUNTED=0

step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
ask()  {   # reads from the terminal, because stdin can be the script itself (curl ... | bash)
  [ "$YES" = 0 ] || return 0
  local a
  { read -r -p "$1 [y/N] " a < /dev/tty; } 2>/dev/tty || return 1
  case "$a" in y|Y|yes|j|J|ja) return 0 ;; *) return 1 ;; esac
}
cleanup() {
  [ "$MOUNTED" = 0 ] || hdiutil detach -quiet "$TMP/dmg" || hdiutil detach -quiet -force "$TMP/dmg"
  [ -z "$TMP" ] || rm -rf "$TMP"
  TMP=""; MOUNTED=0
}
older() {   # version $1 is lower than $2
  awk -v a="$1" -v b="$2" 'BEGIN { split(a, x, "."); split(b, y, "."); for (i = 1; i <= 3; i++) if (x[i] + 0 != y[i] + 0) exit !(x[i] + 0 < y[i] + 0); exit 1 }'
}

install_chrome() {   # 1 = not installed
  local dmg app need dest=/Applications
  TMP="$(mktemp -d /tmp/sdr-chrome.XXXXXX)" || return 1
  dmg="$TMP/googlechrome.dmg"; app="$TMP/dmg/Google Chrome.app"
  curl -fL --progress-bar -o "$dmg" https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg || return 1
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$TMP/dmg" "$dmg" || return 1
  MOUNTED=1
  # EQHXZ8M8AV is Google's Apple developer team
  codesign --verify --deep -R='anchor apple generic and certificate leaf[subject.OU] = "EQHXZ8M8AV"' "$app" ||
    { warn "the download is not signed by Google; not installing it."; return 1; }
  need="$(defaults read "$app/Contents/Info" LSMinimumSystemVersion 2>/dev/null)"
  if [ -n "$need" ] && older "$(sw_vers -productVersion)" "$need"; then
    warn "this Chrome needs macOS $need or newer."; return 1
  fi
  [ -w "$dest" ] || { dest="$HOME/Applications"; mkdir -p "$dest"; }
  ditto "$app" "$dest/Google Chrome.app" || return 1
  echo "Google Chrome installed in $dest."
  # macOS can take a while to notice a new app; until then the console would open in Safari
  "$LSREGISTER" -f "$dest/Google Chrome.app"
  for _ in $(seq 60); do
    open -Ra "Google Chrome" 2>/dev/null && return 0
    sleep 0.5
  done
  warn "macOS does not find Google Chrome yet. If the console opens in another browser, open its address in Chrome."
}

browser() {
  local b
  for b in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
    if open -Ra "$b" >/dev/null 2>&1; then echo "Found $b."; return 0; fi
  done
  echo "No Chrome, Edge, Brave or Chromium found. Safari and Firefox cannot use the dongle."
  if [ "$CHROME" = 0 ] || ! ask "Install Google Chrome now?"; then
    warn "no browser installed: the console will only work as a simulation."; return 0
  fi
  install_chrome || warn "Google Chrome was not installed. Get it from https://www.google.com/chrome/"
  cleanup
}

main() {
  local here="" n=$# local_copy=0
  while [ "$n" -gt 0 ]; do      # take out our own options, keep the others in "$@"
    case "$1" in
      --no-chrome) CHROME=0 ;;
      --uninstall) UNINSTALL=1; set -- "$@" "$1" ;;
      --yes|-y) YES=1; set -- "$@" "$1" ;;
      *) set -- "$@" "$1" ;;
    esac
    shift; n=$((n - 1))
  done
  [ "$(uname -s)" = Darwin ] || die "this installer is for macOS."
  [ "$(id -u)" != 0 ] || die "run this as your normal user, without sudo."
  trap cleanup EXIT

  [ -z "${BASH_SOURCE[0]:-}" ] || here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd -P)"
  if [ -n "$here" ] && [ -f "$here/../v3/install-mac.sh" ]; then local_copy=1; fi

  if [ "$UNINSTALL" = 1 ]; then
    if [ "$local_copy" = 1 ]; then /bin/bash "$here/../v3/install-mac.sh" "$@"; return; fi
    [ -x "$HOME/.local/bin/sdr-console" ] || die "the console is not installed"
    if [ "$YES" = 1 ]; then "$HOME/.local/bin/sdr-console" uninstall --yes; else "$HOME/.local/bin/sdr-console" uninstall; fi
    return
  fi

  step "Browser"
  browser

  if [ "$local_copy" = 1 ]; then
    /bin/bash "$here/../v3/install-mac.sh" "$@"
  else
    local get
    get="$(curl -fsSL "${REPO/github.com/raw.githubusercontent.com}/$BRANCH/v3/get-mac.sh")" && [ -n "$get" ] ||
      die "download failed. Check the internet connection and try again."
    SDR_REPO="$REPO" SDR_BRANCH="$BRANCH" /bin/bash -c "$get" sdr "$@"
  fi
}

main "$@"
