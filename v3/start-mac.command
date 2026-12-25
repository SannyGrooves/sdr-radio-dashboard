#!/bin/bash
# =============================================================================
# start-mac.command - double-click to run the IC-R8600 SDR console on macOS
# (Catalina 10.15, Big Sur, Monterey, Ventura, Sonoma, Sequoia, Tahoe).
#
# Starts a web server reachable only from this Mac (127.0.0.1, first free port from 8765)
# and opens the console in Chrome or Edge. Close the window or press Ctrl+C to stop.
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
/bin/bash "$DIR/tools/sdr-console.sh" run "$@"
status=$?
if [ $status -ne 0 ]; then
  echo
  echo "Something went wrong. Diagnose with:  bash \"$DIR/tools/sdr-console.sh\" doctor"
  read -r -p "Press Enter to close." _
fi
exit $status
