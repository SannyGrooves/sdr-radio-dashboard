#!/bin/bash
# =============================================================================
# server-cli.sh - the SDR radio server on a Raspberry Pi (or another Debian computer).
# It keeps running: after an error, after a restart of the Pi and when the SSH window closes.
#
#   server-cli.sh                 the command line of the radio, for example over SSH
#   server-cli.sh tune 100.1      one command for the radio (all of them: server-cli.sh help)
#   server-cli.sh start | stop | restart | log | address | doctor | password | update | uninstall
#
# From another device: open http://ADDRESS:8080 in any browser, or type  ssh pi@ADDRESS server-cli.sh
# =============================================================================
set -u
SELF="$(readlink -f "${BASH_SOURCE[0]}")"; HERE="${SELF%/*}"
DATA="${SDR_DATA:-${XDG_DATA_HOME:-$HOME/.local/share}/sdr-console/data}"
SERVICE=sdr-server
UNIT="/etc/systemd/system/$SERVICE.service"
CONF="$DATA/server-cli.conf"      # the port
LOG="$DATA/server-cli.log"        # only without systemd; otherwise the journal has it
PIDFILE="$DATA/server-cli.pid"

die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }
port() { local p=""; [ ! -r "$CONF" ] || p="$(sed -n 's/^PORT=\([0-9]\{1,5\}\)$/\1/p' "$CONF")"; echo "${p:-8080}"; }
systemd() { [ -d /run/systemd/system ] && [ -e "$UNIT" ]; }
as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
up()   { [ "$(curl -s --noproxy '*' --max-time 3 "http://127.0.0.1:$(port)/health")" = ok ]; }

usage() {
  cat <<'EOF'
The server
  server-cli.sh                   command line of the radio (quit leaves it, the radio goes on)
  server-cli.sh start [--port N]  start | stop | restart the server
  server-cli.sh status            is it running, and what does it receive
  server-cli.sh address           the addresses for the browser
  server-cli.sh log               the last messages (log -f: keep following)
  server-cli.sh password          set, change or remove the password for the browser
  server-cli.sh doctor            check the dongle, the TV driver, the network and the service
  server-cli.sh update            get the latest version | uninstall: remove the server
Everything else goes to the radio, for example: server-cli.sh tune 100.1

EOF
}

# ---------------------------------------------------------------- the server
# The loop that never ends: starts the server again when it stops for any reason. systemd runs this too.
run() {
  local child="" ending=0 t code
  mkdir -p "$DATA" || die "cannot create $DATA"
  trap 'ending=1; [ -z "$child" ] || kill "$child" 2>/dev/null' TERM INT
  trap '' HUP
  while [ $ending = 0 ]; do
    t=$SECONDS
    node --max-old-space-size=256 "$HERE/server.js" --data "$DATA" --port "$(port)" & child=$!
    wait "$child"; code=$?
    while kill -0 "$child" 2>/dev/null; do wait "$child"; done      # a signal ends 'wait' before the server has stopped
    child=""
    [ $ending = 0 ] || break
    echo "The server stopped ($code); starting it again."
    if [ $((SECONDS - t)) -lt 10 ]; then sleep 5 & wait $!; else sleep 1; fi
  done
}
running_loop() { local p; p="$(cat "$PIDFILE" 2>/dev/null)" && [ -n "$p" ] && grep -qa 'server-cli.sh' "/proc/$p/cmdline" 2>/dev/null && echo "$p"; }

start() {
  if [ "${1:-}" = --port ]; then
    case "${2:-}" in ''|*[!0-9]*) die "--port needs a number" ;; esac
    { [ "$2" -ge 1024 ] && [ "$2" -le 65535 ]; } || die "choose a port from 1024 to 65535"
    mkdir -p "$DATA" && echo "PORT=$2" > "$CONF" || die "cannot write $CONF"
    if systemd; then as_root systemctl stop "$SERVICE"; else stop_loop; fi
  elif [ $# -gt 0 ]; then die "unknown option: $1"; fi
  if up; then echo "Already running."; address; return; fi
  if systemd; then as_root systemctl enable --now "$SERVICE" || die "the service did not start"
  elif ! running_loop >/dev/null; then
    mkdir -p "$DATA" || die "cannot create $DATA"
    setsid "$SELF" run > "$LOG" 2>&1 < /dev/null & echo $! > "$PIDFILE"
  fi
  for _ in $(seq 60); do if up; then echo "The server is running."; address; return; fi; sleep 0.5; done
  log; die "the server does not answer. See the messages above."
}
stop_loop() { local p; p="$(running_loop)" || return 0; kill "$p"; for _ in $(seq 50); do kill -0 "$p" 2>/dev/null || break; sleep 0.2; done; rm -f "$PIDFILE"; }
stop() {
  if systemd; then as_root systemctl stop "$SERVICE" || die "not stopped"; echo "Stopped. It starts again with the Pi, or with: server-cli.sh start"
  else stop_loop; echo "Stopped."; fi
}
log() {
  if systemd; then journalctl -u "$SERVICE" --no-pager -o cat -n 40 "$@" 2>/dev/null || as_root journalctl -u "$SERVICE" --no-pager -o cat -n 40 "$@"
  else tail -n 40 "$@" "$LOG"; fi
}
address() {
  local a; echo "Open in a browser on any device in your network (add /cli for the command line):"
  if systemctl is-active -q avahi-daemon 2>/dev/null; then echo "  http://$(hostname).local:$(port)"; fi
  for a in $(hostname -I 2>/dev/null); do case "$a" in 172.17.*|*:*) ;; *) echo "  http://$a:$(port)" ;; esac; done
}

# ---------------------------------------------------------------- the radio
# prints the answer; 1 = refused by the radio, 2 = no server
radio() {
  local r; r="$(curl -s --noproxy '*' --max-time 70 -H "X-SDR-CLI: ssh" --data-binary "$1" "http://127.0.0.1:$(port)/cmd")" || return 2
  printf '%s' "$r" | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{let r;try{r=JSON.parse(t)}catch(e){process.exit(2)}if(r.text)console.log(r.text);process.exit(r.ok?0:1)})'
}
prompt() {
  local line hist="$DATA/server-cli.history"
  up || echo "The server is not running. Type: start"
  echo "SDR radio. Type a frequency such as 100.1, or help. Leave with quit; the radio goes on."
  mkdir -p "$DATA"; HISTFILE="$hist"; HISTSIZE=200; history -r 2>/dev/null
  trap 'echo' INT      # Ctrl+C empties the line and does not close the command line
  while :; do
    IFS= read -e -r -p "sdr> " line || { [ $? -gt 128 ] && continue; echo; break; }
    line="${line#"${line%%[![:space:]]*}"}"; line="${line%"${line##*[![:space:]]}"}"
    [ -n "$line" ] || continue
    history -s -- "$line"
    case "$line" in
      quit|exit|q) break ;;
      start|stop|restart|address|doctor|password|log) "$SELF" "$line" ;;
      clear) clear ;;
      help) "$SELF" help ;;
      *) radio "$line"; [ $? != 2 ] || echo "No answer from the server. It is started again by itself; try once more in a few seconds." ;;
    esac
  done
  history -w 2>/dev/null; return 0
}
password() {
  local a b
  up || die "the server is not running"
  echo "With a password, a browser asks for it once per device. An empty one removes it. SSH does not need it."
  read -r -s -p "New password: " a || die "nothing changed"; echo
  if [ -n "$a" ]; then read -r -s -p "Once more: " b; echo; [ "$a" = "$b" ] || die "they are not the same; nothing changed"; fi
  printf '%s' "$a" | curl -s --noproxy '*' -H 'X-SDR-CLI: ssh' --data-binary @- "http://127.0.0.1:$(port)/password" | sed 's/.*"text":"\([^"]*\)".*/\1\n/'
}

# ---------------------------------------------------------------- checks
doctor() {
  local bad=0 found=0 d dev t
  good() { echo "ok   $*"; }; wrong() { echo "BAD  $*"; bad=1; }
  if [ -r /proc/device-tree/model ]; then echo "     $(tr -d '\0' < /proc/device-tree/model)"; fi
  if command -v node >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0] < 18 ? 1 : 0)'; then good "Node.js $(node -v)"; else wrong "Node.js 18 or newer is missing. Run: sudo apt install nodejs"; fi
  if command -v rtl_tcp >/dev/null; then good "rtl_tcp"; else wrong "rtl_tcp is missing. Run: sudo apt install rtl-sdr"; fi
  if [ -d /sys/module/dvb_usb_rtl28xxu ]; then wrong "the TV driver holds the dongle. Restart the Pi, or run: sudo modprobe -r dvb_usb_rtl28xxu"; else good "the TV driver is not loaded"; fi
  for d in /sys/bus/usb/devices/*; do
    [ "$(cat "$d/idVendor" 2>/dev/null)" = 0bda ] || continue
    case "$(cat "$d/idProduct")" in 2832|2838) ;; *) continue ;; esac
    found=1; dev="$(printf '/dev/bus/usb/%03d/%03d' "$(cat "$d/busnum")" "$(cat "$d/devnum")")"
    if [ -w "$dev" ] || [ "$(stat -c %G "$dev")" = plugdev ]; then good "RTL-SDR dongle found"; else wrong "RTL-SDR dongle found, but without permission. Unplug it and plug it in again."; fi
  done
  [ $found = 1 ] || wrong "no RTL-SDR dongle found on USB"
  if systemd; then
    if systemctl is-enabled -q "$SERVICE"; then good "starts with the Pi"; else wrong "does not start with the Pi. Run: server-cli.sh start"; fi
  else echo "     no systemd service: the server does not start with the computer"; fi
  if systemctl is-active -q ssh 2>/dev/null || systemctl is-active -q ssh.socket 2>/dev/null; then good "SSH is on"; else echo "     SSH is off. Switch it on with: sudo systemctl enable --now ssh"; fi
  if command -v vcgencmd >/dev/null; then
    t="$(vcgencmd get_throttled 2>/dev/null)"; t="${t#*=}"
    if [ -n "$t" ] && [ $((t & 0x1)) != 0 ]; then wrong "the Pi gets too little power. Use the official power supply."; elif [ -n "$t" ] && [ $((t & 0x10000)) != 0 ]; then echo "     the Pi had too little power at some moment since it started"; fi
    echo "     $(vcgencmd measure_temp 2>/dev/null)"
  fi
  if up; then good "the server answers"; address; else wrong "the server does not answer. See: server-cli.sh log"; fi
  return $bad
}

case "${1:-}" in
  '')        prompt ;;
  run)       run ;;
  start)     shift; start "$@" ;;
  stop)      stop ;;
  restart)   if systemd; then as_root systemctl restart "$SERVICE"; sleep 1; else stop_loop; fi; start ;;
  status)    if up; then echo "The server is running on port $(port)."; radio status; else echo "The server is not running. Start it with: server-cli.sh start"; exit 3; fi ;;
  address)   address ;;
  log)       shift; log "$@" ;;
  password)  password ;;
  doctor)    doctor ;;
  update)    shift; exec bash -c "$(curl -fsSL "https://raw.githubusercontent.com/${SDR_REPO_NAME:-SannyGrooves/sdr-radio-dashboard}/${SDR_BRANCH:-main}/installers/install-raspberry-pi.sh" || echo 'echo "Download failed; nothing changed." >&2; exit 1')" sdr "$@" ;;
  uninstall) shift; exec bash "$HERE/../installers/install-raspberry-pi.sh" --uninstall "$@" ;;
  help|-h|--help) usage; if up; then radio help; fi ;;
  *)         radio "$*"; code=$?; [ $code != 2 ] || die "no answer from the server. Start it with: server-cli.sh start"; exit $code ;;
esac
