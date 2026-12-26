#!/bin/bash
# =============================================================================
# get-mac.sh - one-command online installer for the IC-R8600 SDR console on macOS.
#
# Paste in Terminal:
#   sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/v3/get-mac.sh)"
#
# What it does:
#   1. clones the repository into a temporary folder (without git: downloads the same files as an archive)
#   2. as administrator: repairs files left by an earlier sudo install, and puts the command
#      'sdr-console' in /usr/local/bin so it works in every Terminal window
#   3. as the normal user: runs v3/install-mac.sh (installs to ~/Applications/SDR-Console and starts it)
#   4. keeps the Terminal open with the menu of 'sdr-console'
# Only step 2 has administrator rights. The console and the browser must run as the normal user:
# Chrome would otherwise not see your own profile, and you could not update the files later.
#
# Works with and without 'sudo' in front. Options (after the closing quote, first a word such as 'sdr'):
#   --update    get the latest version only: no administrator steps, no menu
#   other options go to install-mac.sh, for example: --port N, --no-browser, --no-start, --dir PATH
# Environment: SDR_REPO, SDR_BRANCH to install from another copy or branch.
# =============================================================================
set -u

REPO="${SDR_REPO:-https://github.com/SannyGrooves/sdr-radio-dashboard}"
BRANCH="${SDR_BRANCH:-main}"
LINK="/usr/local/bin/sdr-console"
TMP=""; ME=""; HOME_DIR=""; ADMIN=0; UPDATE=0

step() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }

is_root() { [ "$(id -u)" = 0 ]; }
as_user()  { if is_root; then sudo -u "$ME" -H "$@"; else "$@"; fi; }
as_env()   { as_user env SDR_REPO="$REPO" SDR_BRANCH="$BRANCH" SDR_ALLOW_NON_MAC="${SDR_ALLOW_NON_MAC:-0}" "$@"; }   # sudo drops these
as_admin() { if is_root; then "$@"; else sudo "$@"; fi; }
cleanup()  { [ -n "$TMP" ] && as_user rm -rf "$TMP"; TMP=""; }

have_git() {   # /usr/bin/git on a Mac without the Command Line Tools only opens an install window
  local g; g="$(command -v git)" || return 1
  [ "$g" != /usr/bin/git ] || [ "$(uname -s)" != Darwin ] || xcode-select -p >/dev/null 2>&1
}

download() {
  TMP="$(as_user mktemp -d /tmp/sdr-install.XXXXXX)" || die "cannot create a temporary folder"
  if have_git; then
    step "Cloning $REPO ($BRANCH)"
    as_user env GIT_TERMINAL_PROMPT=0 git clone --quiet --depth 1 --branch "$BRANCH" "$REPO" "$TMP/repo" ||
      die "git clone failed. Check the internet connection and try again."
  else
    step "Downloading $REPO ($BRANCH); git is not installed"
    as_user mkdir "$TMP/repo"
    as_user curl -fsSL -o "$TMP/repo.tar.gz" "$REPO/archive/refs/heads/$BRANCH.tar.gz" &&
      as_user tar -xzf "$TMP/repo.tar.gz" -C "$TMP/repo" --strip-components 1 ||
      die "download failed. Check the internet connection and try again."
  fi
  [ -f "$TMP/repo/v3/install-mac.sh" ] || die "v3/install-mac.sh is missing in the download"
}

fix_owner() {   # an earlier install with sudo leaves files the user cannot replace
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  [ -n "$(find "$1" ! -user "$ME" -print 2>/dev/null | head -n 1)" ] || return 0
  as_admin chown -R "$ME" "$1" && echo "Ownership repaired: $1"
}

install_link() {   # the per-user command knows the install folder, so this works for every user of the Mac
  if [ -e "$LINK" ] && ! grep -q 'installed by get-mac.sh' "$LINK" 2>/dev/null; then
    warn "$LINK already exists and is not ours; left alone."; return 0
  fi
  as_admin mkdir -p "${LINK%/*}" &&
    printf '%s\n' '#!/bin/bash' '# sdr-console (installed by get-mac.sh)' \
      '[ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] && exec sudo -u "$SUDO_USER" -H "$0" "$@"' \
      'exec /bin/bash "$HOME/.local/bin/sdr-console" "$@"' | as_admin tee "$LINK" >/dev/null &&
    as_admin chmod 755 "$LINK" &&
    echo "Installed $LINK" || warn "could not write $LINK; use a new Terminal window for the command sdr-console."
}

main() {
  local a yes=""
  [ "$(uname -s)" = Darwin ] || [ "${SDR_ALLOW_NON_MAC:-0}" = 1 ] || die "this installer is for macOS."
  # --update may come from the menu, which passes more options for install-mac.sh
  if [ "${1:-}" = --update ]; then UPDATE=1; shift; fi

  ME="$(id -un)"
  if is_root; then
    ME="${SUDO_USER:-}"
    [ -n "$ME" ] && [ "$ME" != root ] || die "log in as your normal user and run the command again (not from a root shell)."
  fi
  HOME_DIR="$(as_user /bin/bash -c 'printf %s "$HOME"')"
  trap cleanup EXIT
  trap 'exit 130' INT TERM

  if [ "$UPDATE" = 0 ]; then
    if is_root; then ADMIN=1
    else
      step "Administrator rights (enter your Mac password; nothing is shown while you type)"
      if sudo -v; then ADMIN=1; else warn "no administrator rights: installing for $ME only."; fi
    fi
  fi

  download
  if [ "$ADMIN" = 1 ]; then
    step "Administrator steps"
    fix_owner "$HOME_DIR/Applications/SDR-Console"
    fix_owner "$HOME_DIR/.local/bin"
    install_link
    yes="--yes"
  fi
  as_env /bin/bash "$TMP/repo/v3/install-mac.sh" $yes "$@" || die "the installation did not finish."
  cleanup

  [ "$UPDATE" = 0 ] || return 0
  trap ':' INT                       # Ctrl+C belongs to the menu
  a="$HOME_DIR/.local/bin/sdr-console"
  if [ -t 0 ]; then as_env "$a" menu
  elif [ -t 1 ] && ( : < /dev/tty ) 2>/dev/null; then as_env "$a" menu < /dev/tty      # curl ... | bash
  fi
  return 0
}

main "$@"
