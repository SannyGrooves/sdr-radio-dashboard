#!/bin/bash
# Test of install-raspberry-pi.sh with systemd: installs this checkout for real, and removes it again; meant for CI. Without a dongle.
#   bash installers/test/raspberry-pi.test.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
BASE="${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console"
fail() { echo "FAIL: $*"; sudo journalctl -u sdr-server --no-pager -n 30; exit 1; }
ok()   { echo "ok: $*"; }
up()   { [ "$(curl -s --max-time 2 "http://127.0.0.1:${1:-8080}/health")" = ok ]; }
soon() { for _ in $(seq 60); do "$@" && return 0; sleep 0.5; done; return 1; }
[ ! -e "$BASE" ] && [ ! -e /usr/local/bin/server-cli.sh ] || { echo "already installed here; not touching it"; exit 1; }

bash installers/install-raspberry-pi.sh --yes || fail "install"
up || fail "no answer"; systemctl is-enabled -q sdr-server || fail "not enabled"; ok "installed, runs, and starts with the computer"
for f in "" index.html js/app.js css/ic.css img/ic-r8600.webp data/library.csv handleiding.html cli panel/dongle.js; do curl -sf -o /dev/null "http://127.0.0.1:8080/$f" || fail "page /$f"; done; ok "the console and its files"
server-cli.sh tune 100.1 | grep -q '^100.100 MHz' || fail "tune"
server-cli.sh status | grep -q 'no RTL-SDR dongle found' || fail "status without a dongle"
server-cli.sh source sim && server-cli.sh status | grep -q 'above the noise' || fail "simulator"
server-cli.sh save Test | grep -q 'number 1' || fail "save"
env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin bash -c 'server-cli.sh list' | grep -q Test || fail "command as over SSH"; ok "commands"

sudo pkill -KILL -f server.js; sleep 0.5; soon up || fail "not back after the server was killed"
sudo systemctl kill -s KILL sdr-server; sleep 0.5; soon up || fail "not back after everything was killed"; ok "always comes back"
server-cli.sh start --port 8090 && up 8090 || fail "other port"
bash installers/install-raspberry-pi.sh --yes || fail "update"
up 8090 && server-cli.sh list | grep -q Test || fail "port or stations lost in an update"; ok "update keeps port and stations"
server-cli.sh stop; sleep 1; ! up 8090 || fail "stop"; server-cli.sh start || fail "start"

server-cli.sh uninstall || fail "uninstall"
! up 8090 || fail "still runs"
for f in "$BASE/pi" /usr/local/bin/server-cli.sh /etc/systemd/system/sdr-server.service /etc/modprobe.d/sdr-server.conf; do [ ! -e "$f" ] && [ ! -L "$f" ] || fail "$f is still there"; done
[ -f "$BASE/data/stations.json" ] || fail "uninstall deleted the stations"
rm -rf "$BASE"; ok "all done"
