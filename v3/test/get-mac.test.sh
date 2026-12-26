#!/bin/bash
# Test of the online installer and the sdr-console menu on macOS: bash v3/test/get-mac.test.sh [sudo]
# Installs this checkout for real (home folder and /usr/local/bin) and removes it again; meant for CI.
set -u
cd "$(dirname "$0")/../.." || exit 1
export SDR_BRANCH=installer-test
APP="$HOME/Applications/SDR-Console"; LINK=/usr/local/bin/sdr-console
AGENT="$HOME/Library/LaunchAgents/sdr-console.server.plist"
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

cat > "$REPO/menu.exp" <<'EXP'
set timeout 60
proc want {text} {
  expect -ex $text {} timeout { puts "
TIMEOUT: $text"; catch {close}; exit 1 } eof { puts "
CLOSED before: $text"; exit 1 }
}
eval spawn $argv
want "running at http://localhost:8765"
want "start | stop | status | open | log | doctor | fix | autostart | update | uninstall"
want "sdr-console> "
send "4\r";  want "HTTP 200"; want "Press Enter"; send "\r"; want "sdr-console> "
send "\003"; want "sdr-console> "
send "x\r";  want "Unknown choice"; want "sdr-console> "
send "status\r"; want "HTTP 200"; want "sdr-console> "; send "sdr-console log\r"; want "== Server log"; want "sdr-console> "
send "\r";  want "Or type a command"; want "sdr-console> "
send "8\r";  want "Event log is on"; want "Press Enter"; send "\r"; want "now on"; want "sdr-console> "
send "s\r";  want "now starts when you log in"; want "Press Enter"; send "\r"; want "log in: on/off (now on)"; want "sdr-console> "
send "9\r";  want "Cloning"; want "running at"; want "sdr-console> "
send "q\r";  expect eof
EXP
# double-clicking start-mac.command: starts, and the window then takes commands
sed '/^want "sdr-console> "$/,$d' "$REPO/menu.exp" > "$REPO/window.exp"
cat >> "$REPO/window.exp" <<'EXP'
want "sdr-console> "
send "sdr-console status\r"; want "HTTP 200"; want "sdr-console> "
send "stop\r"; want "Server stopped"; want "sdr-console> "
send "status\r"; want "Not running"; want "sdr-console> "
send "start --no-browser\r"; want "console running"; want "sdr-console> "
send "q\r"; expect eof
EXP
expect "$REPO/window.exp" /bin/bash "$REPO/v3/start-mac.command" --no-browser || fail "command window"
sleep 1; up || fail "the console stopped when the command window closed"; ok "command window of start-mac.command"
/bin/bash "$REPO/v3/tools/sdr-console.sh" stop || fail "stop"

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
# start at login: loading the item is what macOS does when you log in
"$LINK" autostart on && [ -f "$AGENT" ] || fail "autostart on"
if [ "$(uname -s)" = Darwin ]; then
  plutil -lint "$AGENT" || fail "plist"
  "$LINK" stop; up && fail "server still runs after stop"
  launchctl bootstrap "gui/$(id -u)" "$AGENT" || fail "launchctl bootstrap"
  for _ in $(seq 40); do up && break; sleep 0.5; done
  sleep 3; up || { cat "$APP/.run/server.log"; fail "the login item did not start the server, or it stopped again"; }
  ok "the login item starts the server and it keeps running"
fi
"$LINK" autostart off && [ ! -e "$AGENT" ] || fail "autostart off"
up || fail "autostart off stopped the server"
"$LINK" autostart on
"$LINK" uninstall --yes || fail "uninstall"
[ ! -e "$APP" ] && [ ! -e "$AGENT" ] && [ ! -e "$LINK" ] && [ ! -e "$HOME/.local/bin/sdr-console" ] || fail "uninstall left files"
up && fail "server still runs after uninstall"
rm -rf "$REPO"
ok "all done"
