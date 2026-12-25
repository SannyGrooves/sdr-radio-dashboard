#!/bin/bash
# =============================================================================
# start-mac.command - start de IC-R8600 SDR-console lokaal op macOS (getest voor Sequoia 15).
#
# Dubbelklik dit bestand in de Finder. Het:
#   1. start een kleine webserver die ALLEEN op deze Mac bereikbaar is (127.0.0.1),
#   2. kiest een vrije poort (8765 of hoger),
#   3. opent de console in Chrome of Edge (WebUSB voor de RTL-SDR werkt niet in Safari).
# Sluit dit Terminal-venster (of druk Ctrl+C) om de server te stoppen.
#
# Eerste keer (zip van internet): macOS Sequoia blokkeert het script (Gatekeeper).
# Kies Gereed, dan Systeeminstellingen > Privacy en beveiliging > (onderaan) "Open toch".
# Of in Terminal:  bash <sleep dit bestand hierheen>  en druk Enter.
# =============================================================================
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR" || exit 1

if [ ! -f "$DIR/index.html" ]; then
  echo "index.html niet gevonden in $DIR - laat start-mac.command in de map v3 staan."
  read -r -p "Druk Enter om te sluiten." _; exit 1
fi

# ---- vrije poort zoeken (5000/7000 zijn op macOS vaak bezet door AirPlay-ontvanger)
PORT=8765
while lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
URL="http://localhost:$PORT/index.html"

# ---- webserver kiezen: python3 (Xcode Command Line Tools / Homebrew), anders ruby
SERVER=""
if command -v python3 >/dev/null 2>&1 && { [ "$(command -v python3)" != "/usr/bin/python3" ] || xcode-select -p >/dev/null 2>&1; }; then
  SERVER="python3"
elif [ -x /usr/bin/ruby ] && /usr/bin/ruby -e 'require "webrick"' >/dev/null 2>&1; then
  SERVER="ruby"
fi
if [ -z "$SERVER" ]; then
  echo "Geen python3 gevonden. Installeer de Command Line Tools met:"
  echo "    xcode-select --install"
  echo "en start dit bestand daarna opnieuw."
  xcode-select --install >/dev/null 2>&1
  read -r -p "Druk Enter om te sluiten." _; exit 1
fi

echo "IC-R8600 SDR-console"
echo "  map:    $DIR"
echo "  server: $SERVER op 127.0.0.1:$PORT (alleen deze Mac)"
echo "  adres:  $URL"
echo

if [ "$SERVER" = "python3" ]; then
  python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
else
  /usr/bin/ruby -run -e httpd -- --port="$PORT" --bind-address=127.0.0.1 . >/dev/null 2>&1 &
fi
SRV=$!
trap 'kill "$SRV" 2>/dev/null; echo; echo "Server gestopt."; exit 0' INT TERM HUP EXIT

# ---- wachten tot de server antwoordt (max. 10 s)
for _ in $(seq 1 50); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/index.html" && break
  sleep 0.2
done

# ---- browser met WebUSB openen (Chrome, Edge, Brave, Chromium); anders de standaardbrowser
OPENED=""
for APP in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium" "Google Chrome Canary"; do
  if open -Ra "$APP" >/dev/null 2>&1; then open -a "$APP" "$URL"; OPENED="$APP"; break; fi
done
if [ -z "$OPENED" ]; then
  open "$URL"
  echo "Let op: geen Chrome of Edge gevonden. Safari en Firefox hebben geen WebUSB;"
  echo "de console draait daar alleen als simulatie. Installeer Chrome of Edge voor de RTL-SDR."
else
  echo "Geopend in $OPENED."
fi
echo
echo "RTL-SDR op een Mac: geen driver nodig. Krijg je de melding"
echo "'Accessoire toestaan om verbinding te maken?', kies dan Sta toe."
echo
echo "Sluit dit venster of druk Ctrl+C om de server te stoppen."
wait "$SRV"
