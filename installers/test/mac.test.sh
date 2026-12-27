#!/bin/bash
# Test of install-mac.command: installs this checkout for real, and removes it again; meant for CI.
#   bash installers/test/mac.test.sh            the checkout
#   bash installers/test/mac.test.sh online     the way the curl line does it, from SDR_REPO and SDR_BRANCH
# The installer it calls has its own test: v3/test/get-mac.test.sh.
set -u
cd "$(dirname "$0")/../.." || exit 1
APP="$HOME/Applications/SDR-Console"; URL=http://127.0.0.1:8765/index.html
fail() { echo "FAIL: $*"; exit 1; }
up()   { curl -sf -o /dev/null --max-time 2 "$URL"; }
run()  { if [ "$MODE" = online ]; then /bin/bash -c "$(cat installers/install-mac.command)" sdr "$@"; else /bin/bash installers/install-mac.command "$@"; fi; }
MODE="${1:-local}"
[ ! -e "$APP" ] || fail "$APP already exists; not touching it"

run --yes --no-browser </dev/null || fail "install"
up || fail "the server does not answer"
for b in "Google Chrome" "Microsoft Edge"; do open -Ra "$b" 2>/dev/null && echo "browser: $b"; done
open -Ra "Google Chrome" || open -Ra "Microsoft Edge" || fail "no browser"
run --uninstall --yes </dev/null || fail "uninstall"
up && fail "the server still runs"
[ ! -e "$APP" ] && [ ! -e "$HOME/.local/bin/sdr-console" ] || fail "uninstall left files"
echo "ok: all done ($MODE)"
