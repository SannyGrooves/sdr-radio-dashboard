#!/bin/bash
# Test of the online installer and the sdr-console menu on macOS: bash v3/test/get-mac.test.sh [sudo]
# Installs this checkout for real (home folder and /usr/local/bin) and removes it again; meant for CI.
set -u
cd "$(dirname "$0")/../.." || exit 1
export SDR_BRANCH=installer-test
APP="$HOME/Applications/SDR-Console"; LINK=/usr/local/bin/sdr-console
URL=http://127.0.0.1:8765/index.html
fail() { echo "FAIL: $*"; exit 1; }
ok()   { echo "ok: $*"; }
up()   { curl -sf -o /dev/null --max-time 2 "$URL"; }
[ ! -e "$APP" ] || fail "$APP already exists; not touching it"

# a repo with this checkout as its only branch, so the clone gets the code under test
REPO="$(mktemp -d /tmp/sdr-test.XXXXXX)" && cp -R v3 "$REPO/" || fail "copy"
git -C "$REPO" init -q && git -C "$REPO" checkout -q -b "$SDR_BRANCH" && git -C "$REPO" add -A &&
  git -C "$REPO" -c user.name=test -c user.email=test@example.com commit -qm test || fail "test repo"
export SDR_REPO="file://$REPO"

# files left by an old install with sudo must be repaired
mkdir -p "$APP" && touch "$APP/.sdr-console-install" "$APP/old.js" && sudo chown -R root "$APP" || fail "prepare"

# DIAGNOSTIC
ts() { local t=$SECONDS; echo "--- $*"; "$@" & local p=$!; while kill -0 $p 2>/dev/null && [ $((SECONDS-t)) -lt 60 ]; do sleep 1; done; kill $p 2>/dev/null; echo "    took $((SECONDS-t))s"; }
ts open -Ra "Google Chrome"
if [ "${1:-}" = sudo ]; then ts sudo sudo -u "$(id -un)" -H open -a "Google Chrome" http://localhost:1/a; else ts open -a "Google Chrome" http://localhost:1/a; fi
ts open -a "Google Chrome" http://localhost:1/b
ps -axo user,etime,comm | grep -m2 'MacOS/Google Chrome$'

cat > "$REPO/menu.exp" <<'EXP'
set timeout 100
proc want {text} {
  expect -ex $text {} timeout { puts "
TIMEOUT: $text"; catch {close}; exit 1 } eof { puts "
CLOSED before: $text"; exit 1 }
}
eval spawn $argv
want "running at http://localhost:8765"
want "Choose: "
send "4\r";  want "HTTP 200"; want "Press Enter"; send "\r"; want "Choose: "
send "\003"; want "Choose: "
send "x\r";  want "Unknown choice"; want "Choose: "
send "8\r";  want "Event log is on"; want "Press Enter"; send "\r"; want "now on"; want "Choose: "
send "9\r";  want "Cloning"; want "running at"; want "Choose: "
send "q\r";  expect eof
EXP
SUDO=(); [ "${1:-}" = sudo ] && SUDO=(sudo "SDR_REPO=$SDR_REPO" "SDR_BRANCH=$SDR_BRANCH" "SDR_ALLOW_NON_MAC=${SDR_ALLOW_NON_MAC:-0}")
expect "$REPO/menu.exp" ${SUDO[@]+"${SUDO[@]}"} /bin/bash -c "$(cat v3/get-mac.sh)" sdr --no-browser || fail "installer or menu"
echo
sleep 1; up || fail "the console stopped after Ctrl+C or leaving the menu"; ok "console still runs after the menu"
[ ! -e "$APP/old.js" ] || fail "old files kept"
[ -z "$(find "$APP" "$HOME/.local/bin" ! -user "$(id -un)" -print)" ] || fail "files owned by another user"; ok "files belong to $(id -un)"
ps -axo user=,command= | grep '[s]dr-server' | grep -q "^ *$(id -un | cut -c1-7)" || fail "server not running as $(id -un)"; ok "server runs as the normal user"
ls /tmp | grep -q '^sdr-install\.' && fail "temporary folder left"
"$LINK" status || fail "$LINK status"
sudo "$LINK" restart --no-browser || fail "sudo restart"
[ -z "$(find "$APP" ! -user "$(id -un)" -print)" ] || fail "sudo sdr-console left root files"; ok "sudo sdr-console is safe"
"$LINK" uninstall --yes || fail "uninstall"
[ ! -e "$APP" ] && [ ! -e "$LINK" ] && [ ! -e "$HOME/.local/bin/sdr-console" ] || fail "uninstall left files"
up && fail "server still runs after uninstall"
rm -rf "$REPO"
ok "all done"
