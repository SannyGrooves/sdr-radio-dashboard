#!/bin/bash
# Test of install-ubuntu.sh: installs this checkout for real for the current user, and removes it again; meant for CI.
#   bash installers/test/ubuntu.test.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console"; BIN="$HOME/.local/bin/sdr-console"
MENU="${XDG_DATA_HOME:-$HOME/.local/share}/applications/sdr-console.desktop"
STARTUP="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/sdr-console.desktop"
URL=http://127.0.0.1:8765
fail() { echo "FAIL: $*"; exit 1; }
ok()   { echo "ok: $*"; }
up()   { curl -sf -o /dev/null --max-time 2 "$URL/index.html"; }
[ ! -e "$BASE" ] && [ ! -e "$BIN" ] || fail "a console is already installed here; not touching it"
up && fail "a server already runs on port 8765"

bash installers/install-ubuntu.sh --yes --no-browser || fail "install"
up || fail "the server does not answer"; ok "installed and running"
cmp installers/linux/70-sdr-console.rules /etc/udev/rules.d/70-sdr-console.rules || fail "udev rule"
grep -q '^blacklist dvb_usb_rtl28xxu$' /etc/modprobe.d/sdr-console.conf || fail "blacklist"
if command -v desktop-file-validate >/dev/null; then desktop-file-validate "$MENU" || fail "menu entry"; fi
"$BIN" status | grep -q "Running: http://localhost:8765" || fail "status"
"$BIN" start --no-browser | grep -q "Already running" || fail "start twice"

# stations and the event log go to the data folder, and an update keeps them
curl -sf -X POST -H 'X-SDR-Stations: 1' -d '[{"f":100000000}]' "$URL/stations" >/dev/null || fail "store a station"
"$BIN" log start >/dev/null && [ "$(curl -s "$URL/log")" = on ] || fail "log start"
"$BIN" log stop >/dev/null && [ "$(curl -s "$URL/log")" = off ] || fail "log stop"
[ ! -e "$BASE/app/v3/.run" ] || fail "data in the program folder"
touch "$BASE/app/old-file"
bash installers/install-ubuntu.sh --yes --no-browser || fail "update"
[ ! -e "$BASE/app/old-file" ] || fail "old files kept"
curl -s "$URL/stations" | grep -q 100000000 || fail "stations lost in an update"; ok "update keeps the stations"

"$BIN" restart --port 9001 --no-browser && curl -sf -o /dev/null http://127.0.0.1:9001/index.html || fail "port"
"$BIN" stop && "$BIN" status; [ $? = 3 ] || fail "stop"; ok "commands"
"$BIN" autostart on && [ -f "$STARTUP" ] || fail "autostart on"
if command -v gio >/dev/null; then
  gio launch "$STARTUP"; for _ in $(seq 20); do up && break; sleep 0.5; done
  up || fail "the startup item did not start the server"; ok "startup item"
fi

"$BIN" uninstall --yes || fail "uninstall"
up && fail "the server still runs"
for f in "$BASE/app" "$BIN" "$MENU" "$STARTUP" /etc/udev/rules.d/70-sdr-console.rules /etc/modprobe.d/sdr-console.conf; do
  [ ! -e "$f" ] || fail "$f is still there"
done
[ -f "$BASE/data/stations.json" ] || fail "uninstall --yes deleted the stations"
rm -rf "$BASE"
ok "all done"
