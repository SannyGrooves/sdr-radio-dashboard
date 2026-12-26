#!/bin/bash
# =============================================================================
# start-mac.command - double-click to run the IC-R8600 SDR console on macOS
# (Catalina 10.15, Big Sur, Monterey, Ventura, Sonoma, Sequoia, Tahoe).
#
# Starts a web server reachable only from this Mac (127.0.0.1, first free port from 8765)
# and opens the console in Chrome or Edge. This window then takes commands: start, stop, status, log, doctor, ...
# The server keeps running when you close the window; type 'stop' to stop it.
# It also repairs permissions in this folder (execute bits, quarantine flag, line endings).
#
# First time, if macOS blocks this file (downloaded from the internet):
#   - Catalina ... Sonoma: Control-click the file > Open > Open.
#   - Sequoia, Tahoe: click Done, then System Settings > Privacy & Security > "Open Anyway".
#   - Any version, in Terminal:  bash <drag this file here>   and press Enter.
# For finding problems, in Terminal:  bash start-mac.command log   (keeps an event log in .run/console.log)
# To install it permanently with the 'sdr-console' command:  bash install-mac.sh
# =============================================================================
DIR="$(cd "$(dirname "$0")" && pwd -P)"
if [ ! -f "$DIR/tools/sdr-console.sh" ]; then
  echo "tools/sdr-console.sh not found next to start-mac.command - keep the v3 folder complete."
  read -r -p "Press Enter to close." _; exit 1
fi
/bin/bash "$DIR/tools/sdr-console.sh" fix --quiet --no-sudo
if [ -t 0 ] && [ -t 1 ]; then
  /bin/bash "$DIR/tools/sdr-console.sh" start "$@" || echo "Something went wrong. Find the cause with: doctor"
  exec /bin/bash "$DIR/tools/sdr-console.sh" menu
fi
/bin/bash "$DIR/tools/sdr-console.sh" run "$@"      # started by a program: no commands, runs until it is stopped
status=$?
if [ $status -ne 0 ]; then
  echo
  echo "Something went wrong. Diagnose with:  bash \"$DIR/tools/sdr-console.sh\" doctor"
fi
exit $status
