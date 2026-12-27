# SDR radio server for the Raspberry Pi

The RTL-SDR dongle is in the Raspberry Pi. You operate the radio from any device on your home network:

| Address | What you get |
|---|---|
| `http://raspberrypi.local:8080` | the original IC-R8600 console, the same page as on a computer |
| `http://raspberrypi.local:8080/cli` | a command line with sound, spectrum and waterfall |
| `ssh pi@raspberrypi.local server-cli.sh` | the same commands in a terminal |

In the console, click **Verbind RTL-SDR**: that is now the dongle in the Pi. Below is the command line:

<img src="../v3/img/doc/server-cli.webp" alt="Command line of the radio in the browser, with frequency, signal strength, spectrum and waterfall" width="760">

No WebUSB is needed, because the Pi reads the dongle, so other browsers than Chrome and Edge can use it too. Tested in Chrome. The files of the console are not changed: the server adds one
script (`panel/dongle.js`) while it sends the page.

## Install

You need Raspberry Pi OS (Lite is enough) or Debian, version 12 (bookworm) or newer, on a Raspberry Pi 3, 4, 5 or Zero 2 W. Plug in the dongle and the
network cable, and run this on the Pi as your normal user:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-raspberry-pi.sh)"
```

Then open the address it shows, such as `http://raspberrypi.local:8080`, on any device.

It installs `nodejs`, `rtl-sdr`, `curl` and `avahi-daemon` from Debian, blocks the TV driver, adds the service `sdr-server` and the command `server-cli.sh`.
Run the same line again to update. Options: `--port N`, `--yes`, `--no-ssh`, `--no-start`, `--uninstall` (with the pasted line put `sdr` in front:
`bash -c "$(curl ...)" sdr --port 8090`).

## Over SSH

```bash
ssh pi@raspberrypi.local                         # then: server-cli.sh
ssh pi@raspberrypi.local server-cli.sh tune 100.1      # or one command at once
```

| Command | What it does |
|---|---|
| `server-cli.sh` | command line of the radio; `quit` leaves it, the radio goes on |
| `server-cli.sh start` / `stop` / `restart` | the server; `start --port 8090` chooses another port |
| `server-cli.sh status` / `address` | what it receives / the addresses for the browser |
| `server-cli.sh password` | ask for a password in the browser, or stop asking |
| `server-cli.sh doctor` / `log` | find problems |
| `server-cli.sh update` / `uninstall` | newest version / remove it; stations and settings stay |

The server keeps running when you close SSH. It starts with the Pi, and starts again after a crash. Unplug the dongle and plug it in again: the radio
goes on where it was. Only `server-cli.sh stop` stops it, until the next start of the Pi.

## Commands of the radio

`help` shows them all. The most used ones:

| Type | For |
|---|---|
| `100.1`, `7135`, `145.5M`, `7135k` | tune; a number alone is MHz, above 1766 it is kHz. The mode follows the frequency |
| `+`, `-`, `up 5`, `seek`, `seek down` | steps, or the next signal in the band |
| `mode am`, `width auto`, `squelch 8`, `gain 28`, `nr 8`, `notch auto` | receiving |
| `find volmet`, then `go 3` | search the library of 15,000 stations |
| `save NAME`, `list`, `recall 3` | your own stations; the console on the same computer uses the same file |
| `source off`, `source rtl` | free the dongle for another program, and take it back |
| `listen`, `vol 50`, `mute` | in the browser: sound of this device only |

All devices hear and operate the same receiver: when one tunes, the others follow, in the console too. During a scan or the antenna detector a console goes its
own way, and the others lose the signal. With the command line, below 24 MHz direct sampling goes on by itself (RTL-SDR Blog V3); in the console you switch it on in MENU.
An RTL-SDR Blog V4 needs Debian 13 or newer; the driver in Debian 12 does not know it.

## Who can use it

Only devices on your home network; other addresses are refused, and the commands can do nothing but operate the radio. Without a password everyone at home can
use it: set one with `server-cli.sh password`. The connection is plain http, so do not open the port in your router. From elsewhere, use SSH or a VPN:
`ssh -L 8080:localhost:8080 pi@...` and open `http://localhost:8080`. If your network gives the Pi an unusual name and the page is refused, use its IP address.

## Light for the Pi

- The console processes the sound on your own device; the Pi only passes the samples on. That takes 33 Mbit/s for each device at 2.048 MS/s and
  16 Mbit/s at 1.024 MS/s: use a cable for the Pi. If a connection is too slow, the console goes to 1.024 MS/s by itself, for all devices.
- For the command line the Pi processes the sound, only while someone uses it. That takes 0.5 Mbit/s, which suits weak Wi-Fi.
- The command line starts at 1.024 MS/s; `rate 2048` shows a wider spectrum for more work.
- No browser, desktop or npm packages on the Pi. Settings are written only after a change, which spares the SD card.

## Files

`server.js` web server · `radio.js` settings, stations and commands · `sources.js` the dongle (through `rtl_tcp`) and the simulator · `thread.js` runs the
sound processing of the console (`../v3/js/dsp-worker.js`) in Node.js · `panel/` connects the original console · `web/` the command line page · `test/` tests with a fake dongle, also run on ARM by GitHub Actions
