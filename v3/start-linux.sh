#!/bin/sh
# Start the SDR console on Linux: sh start-linux.sh [log | nolog | autostart | noautostart] [--port N]
# 'log' keeps an event log in .run/console.log for finding problems, until 'nolog'.
# 'autostart' starts the server when you log in, without a browser; 'noautostart' removes that again.
# Opens Chrome, Chromium or Edge. Press Ctrl+C to stop.
cd "$(dirname "$0")" || exit 1
command -v python3 >/dev/null 2>&1 || { echo "python3 not found. Install it, for example: sudo apt install python3" >&2; exit 1; }

# the list of startup programs of the desktop (GNOME, KDE, Xfce, Cinnamon, MATE, ...)
entry="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/sdr-console.desktop"
case "${1:-}" in
  autostart)
    # quoting rules for Exec: \ " ` $ get a backslash, every backslash is doubled again, and % becomes %%
    script="$(printf '%s' "$PWD/start-linux.sh" | sed 's/[\"`$]/\\&/g; s/\\/\\\\/g; s/%/%%/g')"
    mkdir -p "${entry%/*}" && cat > "$entry" <<EOF || exit 1
[Desktop Entry]
Type=Application
Name=SDR console server
Comment=Local web server of the IC-R8600 SDR console
Exec=sh "$script" --no-open
Terminal=false
EOF
    echo "The SDR server now starts when you log in. It does not open a browser."
    echo "Remove it again with: sh start-linux.sh noautostart"
    exit 0 ;;
  noautostart)
    rm -f "$entry" && echo "The SDR server no longer starts at login."
    exit ;;
esac

# the two things that keep a browser from opening the dongle on Linux; only reported, nothing is changed
if [ -d /sys/module/dvb_usb_rtl28xxu ]; then
  echo "Note: the TV driver dvb_usb_rtl28xxu is loaded and may hold the dongle. Release it with:"
  echo "  sudo rmmod dvb_usb_rtl28xxu      (permanently: see README.md, Linux)"
fi
for d in /sys/bus/usb/devices/*; do
  [ "$(cat "$d/idVendor" 2>/dev/null)" = 0bda ] || continue
  case "$(cat "$d/idProduct" 2>/dev/null)" in 2832|2838) ;; *) continue ;; esac
  node="$(printf '/dev/bus/usb/%03d/%03d' "$(cat "$d/busnum")" "$(cat "$d/devnum")")"
  if [ -w "$node" ]; then echo "RTL-SDR found."; else echo "RTL-SDR found, but you have no permission to use it. Add the udev rule from README.md (Linux)."; fi
done
exec python3 tools/sdr-server.py --open --quiet "$@"
