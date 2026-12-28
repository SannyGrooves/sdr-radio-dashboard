# SDR radio dashboard · IC-R8600-style console

A browser console styled after the Icom IC-R8600 receiver. It receives **real signals from an
RTL-SDR USB dongle** over WebUSB (Chrome / Edge), or runs as a **simulator** with about 1,100
synthetic stations from 10 kHz to 3 GHz when no dongle is connected.
Static HTML/CSS/JS: no build step, no CDN, no account, and no data leaves your computer.
The user interface is in Dutch. It runs on **Windows, macOS and Linux**, and on a **Raspberry Pi** that serves the radio to
every device in your home network.

<p align="center">
  <img src="v3/img/doc/rtl.webp" alt="The console with an RTL-SDR connected: IC-R8600 faceplate, live TFT screen and the IQ window" width="820">
</p>

The current version is in [`v3/`](v3/). Full Dutch manual: [`v3/handleiding.html`](v3/handleiding.html) ·
technical notes: [`v3/README.md`](v3/README.md).

**Contents:** [Features](#features) · [Screenshots](#screenshots) · [Settings](#settings) · [What you need](#what-you-need) ·
[Installation](#installation): [Raspberry Pi](#raspberry-pi), [Windows](#windows-10--11), [macOS](#macos-catalina-1015-big-sur-monterey-ventura-sonoma-sequoia-tahoe),
[Linux](#linux-ubuntu-debian-fedora-arch-), [Android](#android) · [Using the console](#using-the-console) ·
[Better reception](#better-reception) · [Keyboard shortcuts](#keyboard-shortcuts) · [Troubleshooting](#troubleshooting) ·
[How it works](#how-it-works) · [Limitations](#limitations) · [Testing](#testing) · [Privacy and security](#privacy-and-security)

---

## Features

**Receiving**
- Real reception with an RTL-SDR dongle over WebUSB, or a built-in simulation without hardware.
- USB, LSB, CW, CW-R, AM, FM and WFM, with adjustable filter width, IF shift, notch, noise blanker, noise reduction, AGC and squelch.
  Digital voice (DV) exists only in the simulation.
- **Auto filter width** measures the signal and sets the filter to fit.
- A precise main dial for mouse, wheel and trackpad, with fine tuning in 1/10 steps.

**Finding stations**
- **SCAN** goes to the next signal on every press, and picks the filter width and the usual modulation by itself.
- **[Antenna detector](#antenna-detector)** (*antenne freq detector*) scans the whole tuner range once, shows on which frequencies your antenna
  receives something, and exports the table as CSV.
- **[Autoscan](#autoscan)** keeps searching for hours and stores every station it finds.
- **[Preset browser](#preset-browser)** with about 15,000 stations, plus a list you load yourself.
- **[208 presets in 10 groups](#presets)**: military, Dutch air bases, baby monitors and licence-free radios.
- **[Bands and presets in the waterfall](#bands-and-presets-in-the-waterfall)**, with names you can click.

**Keeping them**
- **SAVE** and **RECALL** keys. Stored stations are kept automatically, also after the server stops.

**Running it**
- Starts with one command or a double-click on macOS, Windows and Linux; the `sdr-console` command on macOS, Windows and, with the [installer](#installation), Linux.
- **[Raspberry Pi server](#raspberry-pi)**: the dongle is in the Pi, and you listen on any computer, tablet or phone at home, or type commands over SSH.
- Can [start when you log in](#start-the-server-when-you-log-in).
- **[Sound check](#no-sound)** that says why it is silent, and an [event log](#event-log) for finding problems afterwards.
- Recovers by itself when the dongle drops out or the signal processing hangs.
- Compact touch layout for phones and tablets.

---

## Screenshots

These were made with the simulation and with the built-in fake dongle, so the signals are not real stations.

### Autoscan

<img src="v3/img/doc/autoscan.webp" alt="Autoscan running: two stations found, marked green in the waterfall, with the green autoscan bar at the bottom" width="760">

Start it with **Autoscan** at the top or the <kbd>A</kbd> key. It keeps scanning the current band, or all bands with *Alle banden*, until
you press **Stoppen**. Each station is stored once, right when it is found, in the group *scanned signals*, and is green in the waterfall.

### Antenna detector

Shows what your antenna receives. Connect the dongle, click **antenne freq detector** at the top and then **Start scan**. It goes through the
whole range of the dongle once, in about 7 minutes; there is no sound meanwhile.

| | |
|---|---|
| <img src="v3/img/doc/antenne-start.webp" alt="Start window of the antenna detector with Start scan and the options" width="400"> | <img src="v3/img/doc/antenne-scan.webp" alt="Progress of the scan: frequency, signals found and time left" width="400"> |
| **Before the scan.** *Meer opties*: your antenna, one or three rounds, how strong a signal must be, and the gain. | **During the scan.** *Scan annuleren* stops it. |

<img src="v3/img/doc/antenne-tabel.webp" alt="Table Antenna Scanned freq with frequency, modulation type, signal to noise ratio, signal strength and name" width="760">

Afterwards you get a table: click a frequency to listen, click a heading to sort, and give each one a name. **CSV exporteren** saves it for a
spreadsheet, **Opslaan als …** keeps the scan in your browser.

### Preset browser

<img src="v3/img/doc/presetbrowser.webp" alt="Preset browser with a search for EHAM, showing the Schiphol frequencies" width="760">

At the bottom of the page. Search by name, place, airport code, language or frequency; filter by source, band, language,
country or *nu in de lucht* (on the air now); click a line to tune. It contains all presets, your scanned signals and a built-in library of
about 15,000 stations: shortwave and medium wave, maritime, military and European air band, from [EiBi](http://www.eibispace.de/)
and [OurAirports](https://ourairports.com/data/).

You can add a station list of your own (CSV, dBASE, Excel or zip), such as the
[ILGRadio database](https://www.ilgradio.com/Download/databases/) with about 87,000 lines. That database is not included: you need
your own password from ILGRadio.

### Bands and presets in the waterfall

<img src="v3/img/doc/waterval.webp" alt="Waterfall with a coloured air band bar and the names of nearby presets" width="760">

The coloured bar names the band you are looking at. The marks at the bottom are presets (white) and stations found by autoscan (green).
In the IQ window you can click a name to tune to it, or click the previous or next band to jump there.
Switch it off with MENU › SCOPE › *Voorinstellingen in waterval*.

### Presets

<img src="v3/img/doc/voorinstellingen.webp" alt="Preset groups, with the frequencies of Gilze-Rijen air base opened" width="760">

Pick a group, then a frequency; the mode follows. The [manual](v3/handleiding.html) lists the source of each group.

### Panel, screen and menus

| | |
|---|---|
| <img src="v3/img/doc/paneel.webp" alt="Front panel with the SAVE, RECALL, NEXT GROUP and PREV GROUP keys" width="400"> | <img src="v3/img/doc/tft.webp" alt="TFT screen in LSB with spectrum, band bar and waterfall" width="400"> |
| **Front panel.** The keys and dials on the photo work: POWER, DIAL A (volume), DIAL B (squelch / RF gain), DIAL C (filter, shift, notch, NR), the main tuning dial, SCAN, PRIO, NEXT / PREV GROUP, RECALL, SAVE, MENU, QUICK, … | **The TFT screen.** Mode, filter, dBµ S-meter, frequency, spectrum scope and waterfall. Tap the mode, the filter, the frequency or the spectrum to change them. |
| <img src="v3/img/doc/tft-menu.webp" alt="MENU with storing stations, autoscan and signal source" width="400"> | <img src="v3/img/doc/tft-quick.webp" alt="QUICK menu with auto filter width" width="400"> |
| **MENU.** All settings, see [Settings](#settings). | **QUICK.** The settings you use most, including *Auto filterbreedte* (auto filter width), tuning step, AGC, noise reduction and squelch. |
| <img src="v3/img/doc/tft-function.webp" alt="FUNCTION screen with tiles" width="400"> | <img src="v3/img/doc/tft-p2.webp" alt="Soft-key page 2 with P.AMP/ATT" width="400"> |
| **FUNCTION.** Tap a tile to switch AGC, NB, NR, notch, squelch, tuning step, RF gain, de-emphasis or audio output. | **Soft keys** in four pages: SPAN, HOLD, CENT/FIX, EXPD/SET · MODE, FIL, TS, P.AMP/ATT · NB, NR, NOTCH, AGC · REF, SPEED, colour, CLR WF. |
| <img src="v3/img/doc/verbinden.webp" alt="Connect card: Verbind RTL-SDR or Simulatie gebruiken" width="400"> | <img src="v3/img/doc/compact.webp" alt="Compact layout on a phone" width="190"> |
| **Connect card** on start: *Verbind RTL-SDR* (connect the dongle) or *Simulatie gebruiken* (simulation). The browser only asks for USB access when you click. | **Phones and tablets** (below 900 px) get a compact touch layout with a quick bar and the panel in sections. |

---

## Settings

Press **MENU** under the screen. Choose a line with ▲ ▼ and change it with ◀ ▶, by tapping, or with the arrow keys. Settings are kept in your
browser. Two go back at every start: *Bias-T* to off, and *Zenders bewaren* to on.

| | |
|---|---|
| <img src="v3/img/doc/tft-menu.webp" alt="MENU, section GEHEUGEN" width="400"> | <img src="v3/img/doc/menu-bron.webp" alt="MENU, section BRON: signal source, dongle, tuner and range" width="400"> |
| **GEHEUGEN (memory).** Keep stored stations, start autoscan, and let it scan the current band or all bands. | **BRON (source).** Dongle or simulation, the dongle and tuner that were found, and their range. |
| <img src="v3/img/doc/menu-bron2.webp" alt="MENU, section BRON: sample rate, gain, PPM, bias-tee and direct sampling" width="400"> | <img src="v3/img/doc/menu-ontvanger.webp" alt="MENU, section ONTVANGER: filter width, step, AGC, NB and NR" width="400"> |
| **BRON, settings of the dongle.** Sample rate, tuner gain, PPM correction, *Bias-T*, *Direct sampling HF* (shortwave with a V3), offset tuning and USB transfers. | **ONTVANGER (receiver).** Auto filter width, modulation while scanning, tuning step, AGC, noise blanker and noise reduction. |
| <img src="v3/img/doc/menu-ontvanger2.webp" alt="MENU, section ONTVANGER: notch, squelch, CW pitch, de-emphasis and audio output" width="400"> | <img src="v3/img/doc/menu-scope.webp" alt="MENU, section SCOPE" width="400"> |
| **ONTVANGER, continued.** Notch, beat cancel, squelch, CW tone, de-emphasis, digital voice system (simulation) and left, right or both speakers. | **SCOPE.** Colours, waterfall speed, reference level, dynamic range, averaging, and the names in the waterfall. |
| <img src="v3/img/doc/menu-overig.webp" alt="MENU, section OVERIG" width="400"> | <img src="v3/img/doc/frequentie.webp" alt="Window Frequentie invoeren with examples of what you can type" width="400"> |
| **OVERIG (other).** Local time or UTC, keyboard shortcuts, key beep, the overlay for aligning the panel, and back to the default settings. | **Typing a frequency.** Tap the frequency on the screen, or press <kbd>g</kbd>. |

---

## What you need

| | Simulation only | With an RTL-SDR dongle |
|---|---|---|
| Browser | any modern browser | **Chrome or Edge** (also Brave / Chromium). Safari and Firefox have no WebUSB. |
| Hardware | none | RTL2832U dongle with an R820T, R820T2 or R828D tuner, e.g. RTL-SDR Blog V3 or V4 (USB id `0bda:2838` or `0bda:2832`) |
| Local web server | needed (browsers block workers and WebUSB on `file://`) | needed |
| Python 3.7 or newer | on Windows and Linux, for that web server; macOS uses its own Perl | the same |
| Antenna | none | a simple whip is enough for FM broadcast and strong signals; shortwave needs a long wire |

| Dongle | Without extra settings | Shortwave |
|---|---|---|
| RTL-SDR Blog V3 | 24 – 1766 MHz | 0.5 – 28.8 MHz with MENU › BRON › *Direct sampling HF* on |
| RTL-SDR Blog V4 | 0.5 – 1766 MHz | works by itself |
| Others with R820T / R820T2 | 24 – 1766 MHz | usually not |
| E4000, FC0012 or FC0013 tuner | not supported | not supported |

Because WebUSB only works on `https://` or `http://localhost`, always open the console through the
small local web server described below, not by double-clicking `index.html`.

With a [Raspberry Pi](#raspberry-pi) as the server, only the Pi needs the dongle and the software. The devices you listen on need just a browser.

---

<a id="automatic-installers"></a>
## Installation

| Your system | The dongle is in | Install with | You open the console with |
|---|---|---|---|
| [Raspberry Pi](#raspberry-pi) | the Pi | one line over SSH | `http://raspberrypi.local:8080`, on any device at home |
| [Windows 10 / 11](#windows-10--11) | the PC | one line in PowerShell, or a double-click | the shortcut *SDR Console* |
| [Windows, without installing](#one-exe-without-installing) | the PC | nothing to install: one `.exe` | a double-click on `SDR-Console.exe` |
| [macOS](#macos-catalina-1015-big-sur-monterey-ventura-sonoma-sequoia-tahoe) | the Mac | one line in Terminal, or a double-click | `sdr-console` in Terminal |
| [Ubuntu, Debian, Mint](#linux-ubuntu-debian-fedora-arch-) | the PC | one line in a terminal | *SDR Console* in the applications menu |
| [NixOS](#nixos) | the PC | one line in a terminal | *SDR Console* in the applications menu |
| [Other Linux](#by-hand-on-any-linux) | the PC | by hand | `sh v3/start-linux.sh` |
| [Android](#android) | the phone | nothing to install | an `https://` address |

The installers add what is missing and start the console. Run them as your normal user, without `sudo`, and run the same line again to update. Your
stored stations are kept. Options, folders and how to remove the console: [`installers/README.md`](installers/README.md).

The installer pictures below show real output of our automatic tests, run without a dongle and without questions (`--yes`), from a downloaded copy of the repo.
The Raspberry Pi one ran on an ARM computer with Ubuntu. User names, computer names, folders and addresses were replaced by examples.

---

## Raspberry Pi

The dongle is in the Pi, and the Pi sends the radio to every device in your home network. You get the same console in the browser, and a command
line in the browser or over SSH.

<img src="v3/img/doc/pi-console.webp" alt="The console in a browser, receiving from the dongle in the Raspberry Pi" width="760">

> **Not yet tried on a real Pi with a real dongle.** It is tested with a fake dongle, on ARM computers with Debian 12 and 13, the systems under
> Raspberry Pi OS. Please report what you find.

**You need** a Raspberry Pi 3, 4, 5 or Zero 2 W, a memory card of 16 GB or more, a good power supply, preferably a network cable, and the RTL-SDR dongle.
An RTL-SDR Blog V4 needs Raspberry Pi OS based on Debian 13 (trixie) or newer; for other dongles Debian 12 is enough.

### 1. Put Raspberry Pi OS on the card

Do this on your normal computer with [Raspberry Pi Imager](https://www.raspberrypi.com/software/). **It erases the whole card.**

| | |
|---|---|
| <img src="v3/img/doc/pi-imager-device.webp" alt="Raspberry Pi Imager, choosing the Raspberry Pi model" width="400"> | <img src="v3/img/doc/pi-imager-ssh.webp" alt="Raspberry Pi Imager, SSH authentication with the switch Enable SSH" width="400"> |
| **Device:** your model. **OS:** *Raspberry Pi OS (other)* › *Raspberry Pi OS Lite (64-bit)*. **Storage:** your card. | **Customisation:** hostname `raspberrypi`, your own user name and password (the examples below use `pi`), Wi-Fi if you don't use a cable, and under *Remote access* switch on **Enable SSH** with a password. |

### 2. Connect it

| | |
|---|---|
| <img src="v3/img/doc/pi-sd-card.webp" alt="Sliding the memory card into a Raspberry Pi" width="400"> | <img src="v3/img/doc/pi-network-cable.webp" alt="Plugging a network cable into a Raspberry Pi" width="400"> |
| Put the card in the Pi. | Connect the network cable and the dongle with its antenna, and the power last. |

Wait a few minutes: the first start takes longer.

### 3. Install the radio

On your computer, open Terminal (Mac, Linux) or PowerShell (Windows) and log in to the Pi:

```bash
ssh pi@raspberrypi.local
```

Then paste this line:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-raspberry-pi.sh)"
```

<img src="v3/img/doc/install-raspberry-pi.webp" alt="Output of the Raspberry Pi installer: packages, dongle, service, starting, and the addresses to open" width="760">

It installs `nodejs`, `rtl-sdr`, `curl` and `avahi-daemon`, keeps the TV driver away from the dongle, and adds the service `sdr-server`. The radio then starts
with the Pi and keeps running when you close SSH.

### 4. Listen

| In the browser | On a phone |
|---|---|
| <img src="v3/img/doc/pi-cli.webp" alt="Command line in the browser with spectrum, waterfall and the commands listen, find and status" width="520"> | <img src="v3/img/doc/pi-phone.webp" alt="The console from the Raspberry Pi on a phone" width="220"> |
| `http://raspberrypi.local:8080/cli`: command line with sound, spectrum and waterfall. Uses little data, so it suits weak Wi-Fi. | `http://raspberrypi.local:8080`: the console. Click **Verbind RTL-SDR**; that is now the dongle in the Pi. |

Name not found? Use the IP address that the installer shows. Type `http://`, not `https://`. The Pi reads the dongle, so the browser needs no WebUSB. We tested in
Chrome only.

| On the Pi, over SSH | What it does |
|---|---|
| `server-cli.sh` | command line of the radio; `quit` leaves it, the radio goes on |
| `server-cli.sh tune 100.1` | one command at once |
| `server-cli.sh status` / `address` | what it receives / the addresses for the browser |
| `server-cli.sh start` / `stop` / `restart` | the server |
| `server-cli.sh password` | ask for a password in the browser |
| `server-cli.sh doctor` / `log` | find problems, for example with the dongle |
| `server-cli.sh update` / `uninstall` | newest version / remove it; your stations stay |

**Good to know**

- **There is one receiver.** When one device tunes, the others follow. During a scan or the antenna detector on one device, the others lose the signal.
- **Everyone on your home network can operate it**, until you set a password. Don't open its port in your router; from outside, use a VPN or an SSH tunnel.
- **Network:** an open console uses about 33 Mbit/s at 2.048 MS/s and 16 Mbit/s at 1.024 MS/s, the command line 0.5 Mbit/s. Use a cable if you can.

All commands of the radio: [`server/README.md`](server/README.md).

---

## Windows 10 / 11

### Automatic installer

1. Plug in the dongle.
2. Open **PowerShell** from the Start menu, paste this line and press Enter:
   ```powershell
   irm https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-windows.ps1 | iex
   ```
   Downloaded the repo already? Then double-click `installers\install-windows.bat`.
3. If the dongle still has Windows' TV driver, the installer offers to open **Zadig**. Choose *Bulk-In, Interface (Interface 0)*, check that **WinUSB** is on
   the right of the green arrow, click **Replace Driver**, close Zadig, and unplug the dongle and plug it in again.
4. The console opens in your browser. Click **Verbind RTL-SDR** and pick your dongle.

<img src="v3/img/doc/install-windows.webp" alt="Output of the Windows installer: Python, installing, dongle, starting and finished" width="760">

It installs Python for your user if it is missing, copies the console to `%LOCALAPPDATA%\Programs\SDR-Console`, and adds the command `sdr-console` and the
shortcut *SDR Console* on the desktop and in the Start menu. No dongle plugged in yet? Run the installer once more later, for the driver.

<img src="v3/img/doc/verbinden.webp" alt="Connect card: Verbind RTL-SDR or Simulatie gebruiken" width="520">

### One .exe, without installing

`SDR-Console.exe` is the whole console in one file, for 64-bit Windows 10 and 11. It needs no Python and no administrator.

1. Double-click `SDR-Console.exe`. Windows may warn, because the file is not signed: **More info › Run anyway**.
2. Chrome or Edge opens the console. Click **Verbind RTL-SDR** and pick your dongle. A new dongle first needs the [WinUSB driver](#winusb-driver-with-zadig).
3. To stop, right-click the icon next to the clock (perhaps behind the arrow **^**) and choose **Stoppen**. Closing the browser does not stop it.

The same menu opens the console again, starts it when you log in, and switches the [event log](#event-log) on. Your stations and the log are in
`%LOCALAPPDATA%\SDR-Console`. If you used the automatic installer before, your stations are copied from it once. Use one of the two at a time: together they get
different addresses, and the browser keeps settings per address.

To update, double-click a newer `SDR-Console.exe`; it replaces the one that runs. To remove it, switch off *Starten bij aanmelden*, choose
*Stoppen*, and delete the file and that folder. Building it yourself: `bash windows/build.sh` (needs [Go](https://go.dev/dl/)), or take it from the
artifacts of the workflow *windows-exe* on GitHub.

### By hand on Windows

1. Download the repo (**Code › Download ZIP**) and unzip it, or `git clone` it.
2. Install Python once if you don't have it (any 3.x):
   ```powershell
   winget install Python.Python.3.12
   ```
   (or from [python.org](https://www.python.org/downloads/) or the Microsoft Store).
3. Open the `v3` folder and double-click **`start-windows.bat`**. It starts the local server and opens Chrome or Edge.
   The window stays open as a **command window**, with the same menu and commands as on a Mac.
   If SmartScreen warns about the downloaded file: **More info › Run anyway**.
4. Type `stop` to stop the server. It keeps running when you only close the window.

After the first start, `sdr-console` also works in every new Command Prompt or PowerShell window:

```
sdr-console start | stop | status | open | log | doctor | fix | autostart | update | uninstall
```

| Command | What it does on Windows |
|---|---|
| `sdr-console` | the command window with the menu |
| `sdr-console start` / `stop` / `restart` | start the server without a window and open Chrome or Edge / stop it / both |
| `sdr-console status` / `open` | is it running, and where / open the console in the browser |
| `sdr-console start log`, `log`, `log stop`, `log clear` | the [event log](#event-log): on, show, off, empty |
| `sdr-console doctor` | check Windows, Python, browsers, files, and whether the dongle has the WinUSB driver |
| `sdr-console fix` | remove the "downloaded from the internet" mark, make files writable, repair the command and the startup item |
| `sdr-console autostart on` / `off` | start the server when you log in, or stop doing that |
| `sdr-console update` | get the latest version (a git clone uses `git pull`); your stored stations are kept |
| `sdr-console uninstall` | stop the server and remove the startup item and the command; you delete the `v3` folder yourself |

The command is two small files, `sdr-console.cmd` and `sdr-console-run.ps1`, in `%LOCALAPPDATA%\Microsoft\WindowsApps`. Moved the `v3` folder? Start
`start-windows.bat` there once, or `sdr-console.bat fix`.

By hand: `python v3\tools\sdr-server.py --open`. Do not use `python -m http.server`: on some Windows PCs it sends
JavaScript with the wrong file type, and the USB driver and smooth audio then fail to load.

### WinUSB driver with Zadig

Needed once, for the automatic installer and by hand. Windows loads a TV driver for the
dongle, and the browser cannot open it until you replace it:

<img src="v3/img/doc/fout-zadig.webp" alt="The console's error card with the Zadig steps" width="420" align="right">

1. Plug in the dongle and download **Zadig** from [zadig.akeo.ie](https://zadig.akeo.ie/).
2. In Zadig: **Options › List All Devices**.
3. Choose **"Bulk-In, Interface (Interface 0)"** (not Interface 1).
4. Select **WinUSB** as the driver and click **Replace Driver** (or **Install Driver**).
5. Unplug the dongle, plug it back in and reload the console.

If you skip this, the console shows *"Geen toegang tot de RTL-SDR"* with these same steps.
Close other SDR programs (SDR#, SDR++, HDSDR, rtl_tcp) – only one program can use the dongle at a time.

<br clear="right">

---

## macOS (Catalina 10.15, Big Sur, Monterey, Ventura, Sonoma, Sequoia, Tahoe)

### Automatic installer

1. Open **Terminal** (<kbd>Cmd</kbd>+<kbd>Space</kbd>, type `Terminal`, press Enter), paste this line and press Enter:
   ```bash
   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-mac.command)"
   ```
   Downloaded the repo already? Then double-click `installers/install-mac.command`.
2. If you have no Chrome or Edge, it offers to install Google Chrome. Safari and Firefox can only run the simulation.
3. Plug in the dongle. No driver is needed. On Apple silicon, click **Allow** when macOS asks to connect the accessory.
4. Click **Verbind RTL-SDR** in the console and pick your dongle.

<img src="v3/img/doc/install-mac.webp" alt="Output of the macOS installer: browser, system check, installing, permissions, command, starting and done" width="760">

The console goes to `~/Applications/SDR-Console`. Later, type `sdr-console` in Terminal for the menu.

The options below do the same in other ways.

### Option A – one command in Terminal, with administrator rights

Open **Terminal** (<kbd>Cmd</kbd>+<kbd>Space</kbd>, type `Terminal`, press Enter), paste this line and press Enter:

```bash
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/v3/get-mac.sh)"
```

It asks for your Mac password (nothing is shown while you type), clones this repo, installs the console, opens it in
Chrome or Edge, and then **stays open with a menu**:

```
=== IC-R8600 SDR console: running at http://localhost:8765/index.html ===
  1) Open the console (starts it if needed)
  2) Stop
  3) Restart
  4) Status
  5) Doctor: check macOS, browser and RTL-SDR dongle
  6) Fix permissions
  7) Show the log
  8) Event log on/off (now off)
  9) Update to the latest version
  s) Start the SDR server when you log in: on/off (now off)
  u) Uninstall
  q) Quit this menu (a running console keeps running)
Or type a command: start | stop | status | open | log | doctor | fix | autostart | update | uninstall
sdr-console>
```

- **Commands:** type a number, or a command such as `status` or `sdr-console status`. Enter shows the menu again.
- **Menu again later:** type `sdr-console` in any Terminal window. All commands are listed under Option B.
- **Update:** choose `9`, or run `sdr-console update`. The installed copy does not update by itself.
- **Start with your Mac:** choose `s`, see [Start the server when you log in](#start-the-server-when-you-log-in).
- **What runs as administrator:** only putting the command in `/usr/local/bin` and repairing files left by an earlier
  `sudo` install. The console and the browser run as your normal user; as administrator, Chrome would not use your own
  profile and you could not update the files later.
- **No git on your Mac?** Then it downloads the same files as an archive instead of cloning; you don't have to install anything.
- **No administrator account?** Leave out `sudo` and press Enter three times at the password question. Everything works, but open a new
  Terminal window before you type `sdr-console`.

You can read the script first: [`v3/get-mac.sh`](v3/get-mac.sh).

### Option B – installer from a downloaded copy

Download the repo (**Code › Download ZIP**, then unzip) or clone it, open **Terminal** and run:

```bash
cd ~/Downloads/sdr-radio-dashboard-main/v3     # or wherever the v3 folder is
bash install-mac.sh
```

Starting it with `bash` means it works even if the download lost the execute bits, and Gatekeeper
does not get in the way. This installer (Option A runs it too):

1. checks macOS and the package, and refuses to run with `sudo` (that causes permission problems later);
2. copies the console to `~/Applications/SDR-Console` (an older install there is replaced);
3. **fixes permissions automatically**: execute bits on the scripts, the Gatekeeper quarantine flag
   from the download, Windows (CRLF) line endings, and – after asking – the ownership of files left by an
   earlier `sudo` install;
4. installs the command **`sdr-console`** in `~/.local/bin` and adds that folder to your PATH
   (`~/.zprofile`; also `~/.bash_profile` if you use bash);
5. starts a local web server on **127.0.0.1** only (first free port from 8765) and opens the console in
   Chrome or Edge.

Run this way, no administrator rights are needed and nothing is downloaded. Options: `--dir PATH`, `--port N`,
`--no-start`, `--no-browser`, `--no-path`, `--yes`, `--uninstall` (`bash install-mac.sh --help`).

Afterwards, in a new Terminal window:

| Command | What it does |
|---|---|
| `sdr-console` | menu with all options below; the window stays open |
| `sdr-console start` | start the server in the background and open Chrome/Edge |
| `sdr-console stop` / `restart` | stop / restart the server |
| `sdr-console status` | is it running, on which URL, with which backend |
| `sdr-console open` | open the console in the browser (starts the server if needed) |
| `sdr-console doctor` | check macOS version, browsers, server backends, permissions and whether the RTL-SDR dongle is plugged in |
| `sdr-console fix` | repair permissions again (execute bits, quarantine, ownership, line endings) |
| `sdr-console start log` | start with the **event log** on (see [Event log](#event-log)); also works while the console is running |
| `sdr-console log` | show the end of the event log and the server log |
| `sdr-console log stop` / `log clear` | switch the event log off / empty it |
| `sdr-console autostart on` / `off` | start the server when you log in to the Mac, or stop doing that |
| `sdr-console update` | download and install the latest version |
| `sdr-console uninstall` | remove the install folder, the command and the PATH lines |

**Which web server?** The console needs a small local web server. Every macOS from Catalina to Tahoe
ships Perl, so the console brings its own tiny server (`v3/tools/sdr-server.pl`, localhost only, correct
MIME types for JavaScript modules and the AudioWorklet). If Perl is missing it uses `python3` (Command Line
Tools or Homebrew) or the built-in Ruby. Force one with `SDR_SERVER=python sdr-console start`.

### Option C – double-click, without installing

Open the `v3` folder and double-click **`start-mac.command`**. It repairs the permissions in that folder,
starts the same local server and opens Chrome or Edge. The Terminal window then takes the same commands as `sdr-console`.
The server keeps running when you close the window; type `stop` first to stop it.

If macOS blocks the file the first time (downloaded from the internet):

| macOS | How to open it the first time |
|---|---|
| Catalina, Big Sur, Monterey, Ventura, Sonoma | Control-click (right-click) `start-mac.command` › **Open** › **Open** |
| Sequoia, Tahoe | click **Done**, then **System Settings › Privacy & Security**, scroll down, **Open Anyway** |
| any version | Terminal: type `bash ` (with a space), drag `start-mac.command` into the window, press Enter |

### Option D – by hand

```bash
cd sdr-radio-dashboard-main          # the folder that contains v3
python3 v3/tools/sdr-server.py --open     # or: perl v3/tools/sdr-server.pl v3 8765
# then open http://localhost:8765/index.html in Chrome or Edge
```

**Browsers on older macOS:** Google Chrome and Microsoft Edge no longer update on Catalina and Big Sur,
but the last versions available there still support WebUSB. Safari and Firefox (any version) have no
WebUSB: there the console runs as a simulation only.

**RTL-SDR on a Mac:** no driver is needed. On Apple-silicon Macs, answer **Allow** when macOS asks
*"Allow accessory to connect?"* (or set it in **System Settings › Privacy & Security › Allow accessories
to connect**). Use a plain USB-C to USB-A adapter; an unpowered hub may not give the dongle enough power.

---

## Linux (Ubuntu, Debian, Fedora, Arch, …)

### Automatic installer for Ubuntu, Debian and Mint

1. Paste this line in a terminal (no `curl`? First run `sudo apt install curl`):
   ```bash
   bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-ubuntu.sh)"
   ```
2. Unplug the dongle once and plug it in again.
3. Open **SDR Console** from the applications menu, click **Verbind RTL-SDR** and pick your dongle.

<img src="v3/img/doc/install-ubuntu.webp" alt="Output of the Ubuntu installer: python3 and curl, browser, dongle, installing, starting and finished" width="760">

It installs python3 if it is missing, offers Google Chrome (Chromium on ARM) if you have no suitable browser, allows access to the dongle and blocks the TV driver. The console goes to
`~/.local/share/sdr-console/app`, with the command `sdr-console`. If the command is not found, log out and in once.

### NixOS

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/installers/install-nixos.sh)"
```

It adds `./sdr-console` to the `imports` in `/etc/nixos/configuration.nix`. It shows the change and asks first, keeps a backup, and puts everything back if
`nixos-rebuild` fails. It also works with flakes. After that, use it as on Ubuntu.

### By hand on any Linux

Clone or download the repo, then in the repo folder:
```bash
sh v3/start-linux.sh
```
It starts the local server, opens **Chrome, Chromium or Edge** and tells you if the TV driver or missing USB
permission keeps the browser from using the dongle. Stop it with <kbd>Ctrl</kbd>+<kbd>C</kbd>.

**RTL-SDR on Linux – free the dongle from the TV driver and allow USB access (once):**

```bash
# stop the DVB-T kernel driver from grabbing the dongle
echo "blacklist dvb_usb_rtl28xxu" | sudo tee /etc/modprobe.d/blacklist-rtl.conf
sudo rmmod dvb_usb_rtl28xxu 2>/dev/null

# let your user (and the browser) open the dongle without root
printf '%s\n' \
 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0bda", ATTRS{idProduct}=="2838", MODE="0666"' \
 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0bda", ATTRS{idProduct}=="2832", MODE="0666"' \
 | sudo tee /etc/udev/rules.d/20-rtlsdr.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
```

Then unplug and replug the dongle.

- **Snap Chromium** (Ubuntu default) needs USB access: `sudo snap connect chromium:raw-usb`.
- **Flatpak Chrome / Chromium** needs device access, for example
  `flatpak override --user --device=all com.google.Chrome` (or `org.chromium.Chromium`).
- On **ChromeOS** no extra steps are needed.

---

## Android

Chrome on Android supports WebUSB. Connect the dongle with a **USB-OTG adapter** and confirm the
system prompt *"Allow Chrome to access this USB device?"*. The page must come from `https://` (a plain
`http://` address of your computer is not enough). The easiest way is to publish the repo with
**GitHub Pages** (Settings › Pages › branch `main`) and open `https://<user>.github.io/<repo>/v3/` on
the phone. iPhone and iPad have no WebUSB: simulation only.

---

## Using the console

**Your first station:** connect the dongle (or choose the simulation), click the band **FM-omroep** under the panel, press **SCAN**, and
turn up **DIAL A**. Press **SCAN** again for the next station.

1. Click **Verbind RTL-SDR** (connect) and pick your dongle, or **Simulatie gebruiken** (simulation).
   The click also starts the audio. A dongle you allowed before reconnects automatically next time.
2. Tune with the **main dial** (drag in a circle, or use the mouse wheel or trackpad; click the dial for fine tuning
   in 1/10 steps, shown as *FIJN*), by tapping the spectrum, or by
   tapping the frequency and typing it: a number up to 3000 is MHz, above that kHz (`100`, `7135`,
   `438.65 mhz`, `145.5 fm`).
3. **DIAL A** = volume (click = mute) · **DIAL B** = squelch or RF gain (click to switch) ·
   **DIAL C** = filter width, IF shift, notch or NR level (click to switch).
   **QUICK › Auto filterbreedte** (also in MENU) measures the signal and sets the filter width to fit; **SCAN** goes to
   the next signal and does this by itself, in the modulation that is usual on that frequency (switch off with
   MENU › ONTVANGER › *Scan: auto modulatie*); press it again for the next one. **EXIT** stops, holding SCAN scans the memories.
4. **SAVE** stores the current station. MENU › GEHEUGEN › *Zenders bewaren* is on **SAVE LOCAL** at every start: stored
   stations are kept automatically and are still there after the server stops. **RECALL** brings back a stored station; press it again to tune freely.
   **NEXT GROUP** / **PREV GROUP** jump 20 stations at a time.
   **Autoscan** (button at the top, or `A`) keeps scanning for hours and stores every station it finds, each one once,
   in the group *scanned signals* (under the presets and in the preset browser, apart from the memories),
   until you press **Stoppen**. *Alle banden* in the bar at the bottom takes all bands the tuner receives instead of
   only the current one. It needs the dongle; stations of the simulation are never stored by it.
   Stations it found are green in the waterfall, presets are white.
5. Range with the dongle: about **24 – 1766 MHz** (R820T/R820T2); HF 0.5 – 28.8 MHz with
   *Direct sampling* in MENU (RTL-SDR Blog V3) or directly on a Blog V4. Outside the range the screen
   shows *BUITEN BEREIK*.
6. Unplugging is safe: within about 1.5 s the console switches to the simulation without a reload and
   reconnects when you plug the dongle back in.
7. Only one tab can use the dongle. A second tab leaves it alone and offers **Hier gebruiken** (use it here).
8. **Sneltoetsen** at the top lists all keyboard shortcuts, see [Keyboard shortcuts](#keyboard-shortcuts).
9. **PRIO** guards a frequency: tune to it, press PRIO and listen elsewhere. Every 5 seconds the console checks it briefly, and
   stays there while there is a signal.
10. <kbd>t</kbd> switches between **VFO A** and **VFO B**, each with its own frequency, mode and filter. **M-CH DIAL** makes the main
    dial step through your stored stations.

**Try it without hardware:** open `http://localhost:8765/index.html?mock=rtl`. This loads a fake
RTL-SDR (`v3/test/mock-usb.js`) with test stations on 100.0, 100.3, 125.0, 145.5 and 433.92 MHz, so you
can see the whole RTL path, menus and error messages. See §12 of the manual for the error simulations.

### Which mode?

| Mode | Used for | FIL1 | FIL2 | FIL3 |
|---|---|---|---|---|
| WFM | FM broadcast, 87.5 – 108 MHz | 220 kHz | 180 kHz | 150 kHz |
| FM | marine VHF, handheld radios, amateurs on 2 m and 70 cm | 15 kHz | 12 kHz | 7 kHz |
| AM | air band (118 – 137 MHz), medium wave and shortwave broadcast | 9 kHz | 6 kHz | 3 kHz |
| USB | amateurs from 10 MHz up, military on shortwave | 3 kHz | 2.4 kHz | 1.8 kHz |
| LSB | amateurs below 10 MHz | 3 kHz | 2.4 kHz | 1.8 kHz |
| CW, CW-R | Morse | 1200 Hz | 500 Hz | 250 Hz |

---

## Better reception

Choose the right mode first, then the filter, and only then these extras.

| You hear or see | Use | Where |
|---|---|---|
| Noise when nobody talks | squelch | turn DIAL B up slowly until the noise just stops |
| Noise through the speech | NR (noise reduction) | soft-key page 3; level with DIAL C |
| Ticking or crackling | NB (noise blanker) | soft-key page 3, position 1 or 2 |
| One steady whistle | NOTCH | soft-key page 3; turn DIAL C until it is gone |
| Changing whistles | ANF | FUNCTION › ANF |
| A station right next to yours | narrower filter or IF shift | DIAL C; IF shift works in USB, LSB and CW |
| Red **OVF** label, distortion | less gain | P.AMP/ATT on soft-key page 2, or DIAL B set to RF gain |
| Red **BUF** label, stuttering | lower sample rate | MENU › BRON › *Samplerate RTL*: 1.024 MS/s |
| Everything slightly off frequency | PPM correction | tune to a station with a known frequency, then MENU › BRON › *PPM-correctie* |

**Careful with *Bias-T*:** it puts 5 V on the antenna input. Switch it on only for an antenna amplifier or active antenna; an antenna that
shorts direct current can damage the dongle. It is off again after every start.

---

## Keyboard shortcuts

Capital letters are typed with Shift. Switch the shortcuts off with MENU › OVERIG › *Sneltoetsen*.

| Key | Function | Key | Function |
|---|---|---|---|
| <kbd>←</kbd> <kbd>→</kbd> or <kbd>j</kbd> <kbd>k</kbd> | tune one step | <kbd>s</kbd> · <kbd>S</kbd> | SCAN · scan the memories |
| Shift · Ctrl · Alt + arrow | 10 · 100 · 1000 steps | <kbd>A</kbd> | autoscan on / off |
| <kbd>g</kbd> or <kbd>Enter</kbd> | type a frequency | <kbd>W</kbd> · <kbd>R</kbd> | SAVE · RECALL |
| <kbd>b</kbd> · <kbd>B</kbd> | next · previous band | <kbd>t</kbd> | VFO A / B |
| <kbd>u</kbd> <kbd>l</kbd> <kbd>c</kbd> <kbd>r</kbd> | USB, LSB, CW, CW-R | <kbd>z</kbd> · <kbd>Z</kbd> | zoom in · out |
| <kbd>a</kbd> <kbd>f</kbd> <kbd>w</kbd> <kbd>d</kbd> | AM, FM, WFM, DV | <kbd>h</kbd> · <kbd>x</kbd> | HOLD · M.SCOPE |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | filter wide, middle, narrow | <kbd>M</kbd> · <kbd>F</kbd> | MENU · FUNCTION |
| <kbd>[</kbd> · <kbd>]</kbd> | filter narrower · wider | <kbd>Esc</kbd> or <kbd>Backspace</kbd> | EXIT: close the menu, stop the scan |
| <kbd>v</kbd> · <kbd>V</kbd> | volume down · up | <kbd>n</kbd> · <kbd>o</kbd> | NR · notch |
| <kbd>q</kbd> · <kbd>Q</kbd> | DIAL B down · up | <kbd>L</kbd> · <kbd>e</kbd> | LOCK · speak the frequency |
| <kbd>m</kbd> | mute | <kbd>p</kbd> | POWER |

---

## Troubleshooting

### No sound?

<img src="v3/img/doc/geluidscontrole.webp" alt="Sound check window with test tone and diagnosis" width="420" align="right">

Click **Geluidscontrole** (sound check) at the top. It names the cause, such as muted, squelch closed, volume low or no data from the
dongle, and offers a button to fix it where it can.

- **Speel testtoon** plays a test tone, also without a dongle. If you don't hear it, check the volume and output of your computer.
- **Kopieer diagnose** copies a text you can add to a problem report.
- Browsers only start sound after a click, so click once on the page after a reload.

<br clear="right">

### Messages and solutions

| Message or problem | What to do |
|---|---|
| *Geen toegang tot de RTL-SDR* (no access) | Windows: [install the WinUSB driver with Zadig](#winusb-driver-with-zadig). Linux: [free the dongle from the TV driver](#by-hand-on-any-linux). Raspberry Pi: `server-cli.sh doctor`. |
| *RTL-SDR is bezet* (busy) | Close other tabs with the console and other SDR programs. If that doesn't help, quit the browser completely, unplug the dongle for 10 seconds and try again. `sdr-console doctor` shows on a Mac which program uses it. |
| In use in another tab | Go to that tab, or click **Hier gebruiken**. |
| The list of dongles is empty | Try another USB port, without a hub. Windows: Zadig. |
| *Tuner niet ondersteund* (not supported) | Use a dongle with an R820T, R820T2 or R828D tuner. |
| *BUITEN BEREIK* (out of range) | Choose another frequency. Shortwave with a V3: switch on *Direct sampling HF*. |
| Stuttering sound, **BUF** label | Choose 1.024 MS/s, set *USB-transfers tegelijk* to 12 and close heavy tabs. After 5 seconds of falling behind, the console goes to 1.024 MS/s by itself. |
| *RTL-SDR losgekoppeld* (disconnected) | The console tries again after 1.5, 5, 15 and 60 seconds. Otherwise plug the dongle in again or click **Opnieuw verbinden**. |
| *Verwerking staat stil* (processing stopped) | Wait a few seconds; the console restarts it. Otherwise reload the page. |
| Keys don't respond | **P.LOCK** or **LOCK** is on: press that key again. |
| Settings or your own station list are gone | The console runs on another port, which is a new address for the browser. Stop the other server on 8765 and start again. Stored stations are still there. |

A problem that keeps coming back: switch on the [event log](#event-log).

**Delete all stored stations:** you can't delete a single one. To remove them all, close the console, stop the server, delete
`.run/stations.json` in the console's folder, and clear the site data of `localhost` in your browser. This also resets your settings.

---

## Start the server when you log in

The server then runs in the background after every login, without opening a browser. Open the console at
`http://localhost:8765/index.html` (make a bookmark), or start it the usual way: that opens the console on the running server.

| System | Switch on | Switch off | Where your system lists it |
|---|---|---|---|
| macOS (automatic installer, Option A or B) | `sdr-console`, then `s` | `s` again | System Settings › General › Login Items, as *bash* |
| Windows | `sdr-console autostart on`, or double-click `v3\autostart-windows.bat`, then `Y` | `sdr-console autostart off`, or the same, then `N` | Task Manager › Startup apps |
| Linux (Ubuntu or NixOS installer) | `sdr-console autostart on` | `sdr-console autostart off` | Startup Applications / Autostart of your desktop |
| Linux (by hand) | `sh v3/start-linux.sh autostart` | `sh v3/start-linux.sh noautostart` | Startup Applications / Autostart of your desktop |

Without a menu: `sdr-console autostart on` or `off` (Mac and Windows). On Windows and Linux, switch it on
again after you move the `v3` folder. On Linux it needs a desktop
that starts `~/.config/autostart` programs (GNOME, KDE, Xfce, Cinnamon, MATE, …).

---

## Event log

For finding out afterwards why the sound stuttered, stopped, or the dongle dropped out:

| System | Switch on | Switch off |
|---|---|---|
| macOS | `sdr-console start log` | `sdr-console log stop` |
| Windows | `sdr-console start log` | `sdr-console log stop` |
| Linux (Ubuntu or NixOS installer) | `sdr-console start log` | `sdr-console log stop` |
| Linux (by hand) | `sh v3/start-linux.sh log` | `sh v3/start-linux.sh nolog` |

The log is `.run/console.log` in the console's folder (macOS install: `~/Applications/SDR-Console/.run/console.log`; Linux install: `~/.local/share/sdr-console/data/console.log`).
It records USB connections, drops and errors, sound interruptions, page freezes, script errors and a status line every
10 seconds. It works on a console that is already open, and then includes what happened since that page was loaded. It
stays on after a restart; above 5 MB the old part moves to `console.log.1`. The file never leaves your computer by
itself. It contains your browser version and the frequencies you tuned to; on macOS and Windows also the output of
`sdr-console doctor` (with your user name). Attach it when you report a problem.

---

## How it works

The dongle sends raw radio data (IQ samples) to the page, and the page does the rest: filtering, making sound, drawing the spectrum, finding
stations. A small web server on the same computer only delivers the files and stores your stations and the event log.
With a [Raspberry Pi](#raspberry-pi), the Pi reads the dongle and sends the IQ samples to the page over your network; the rest of this chapter is the same. It is all plain
JavaScript, without a build step, framework or WebAssembly: the files in the repo are what runs.

<img src="v3/img/doc/schema-overview.svg" alt="Schematic: the console page between the dongle, the speakers and the local web server, all on your computer" width="820">

### Threads

<img src="v3/img/doc/schema-threads.svg" alt="Schematic: main thread, station worker, USB worker, SIM worker, DSP worker and audio thread, with the messages between them" width="820">

USB, signal processing and playback each run in their own thread. IQ data and sound never pass through the main thread, so a slow or frozen
page doesn't interrupt the sound. Only one source is active at a time, the dongle or the simulator. Every queue has a limit: if the
computer can't keep up, data is skipped and counted, so the delay doesn't grow.

### Tuning inside the IQ window

<img src="v3/img/doc/schema-iq-window.svg" alt="Schematic: an IQ window of 2.048 MHz with the tuner 256 kHz beside the tuned frequency" width="820">

The dongle delivers a window as wide as the sample rate, 2.048 MHz by default. Within it the console tunes digitally; the dongle only
moves when the signal or the scope would leave the usable part. The tuner sits an eighth of the sample rate beside the signal, which keeps the dongle's own DC
spike out of your sound (coloured: the filter).

### Signal processing

<img src="v3/img/doc/schema-dsp.svg" alt="Schematic: listening path, scope path, wide path and width measurement in the DSP worker" width="820">

The listening path always goes first. The other paths are skipped while the computer is catching up.

### Sound buffer

<img src="v3/img/doc/schema-buffer.svg" alt="Schematic: the ring buffer starts at 0.20 s, aims for 0.22 s and jumps back above 0.6 s" width="820">

The clocks of the dongle and the sound card never run exactly alike. The console speeds the sound up or slows it down by at most 1.5 % to
stay at the target. Because of this buffer, you hear a change of volume or frequency about a quarter of a second later.

### Finding and storing stations

<img src="v3/img/doc/schema-stations.svg" alt="Schematic: SAVE and autoscan fill one stored list; the station worker searches presets, library, your own list and scanned signals" width="820">

| What is stored | Where | Available in |
|---|---|---|
| Settings | the browser's `localStorage` | that browser, at that address and port |
| Memories and scanned signals | `localStorage` and `.run/stations.json` | every browser and port on this computer |
| Your own station list | the browser's IndexedDB | that browser, at that address and port |

### Switching source and recovering

<img src="v3/img/doc/schema-source.svg" alt="Schematic: from simulation through opening to the dongle, and back when the dongle is gone" width="820">

The simulation is always there to fall back on. After a USB fault the console reconnects by itself (dashed line), but not when another tab took the
dongle. After unplugging, it connects when you plug the dongle back in. It also restarts signal processing that stopped, and lowers the
sample rate on a slow computer.

The source files are listed in [`v3/README.md`](v3/README.md).

---

## Limitations

- **Digital voice is simulated only.** D-STAR, P25, NXDN, dPMR and DCR are not decoded from a real signal. DRM, DAB, GSM and Wi-Fi show up in the
  spectrum but can't be heard.
- **FM broadcast is mono.**
- **Signal strength in dBm is an estimate** with a dongle; it is not calibrated.
- **One dongle, one tab** at a time. With a [Raspberry Pi](#raspberry-pi) several devices can listen, all to the same frequency.
- **The Raspberry Pi server is not yet tried** on a real Pi with a real dongle.
- **Autoscan can also store strong interference** as a station, and stations can't be deleted one by one. Start with one band.
- **The station library ages.** EiBi publishes a new season twice a year (now B26); `v3/tools/build-library.py` rebuilds the file.

---

## Testing

GitHub Actions opens the real console in Chrome on Linux, Windows and macOS for every pull request and every change of `main`, through the real start scripts
and server. Only the dongle is replaced by a fake one, which also imitates faults. Other tests cover the installers, the Windows
command and starting at login. Problems with real USB drivers don't show up in these tests.

To run the main test yourself, start the server with the [event log](#event-log) on, because that is tested too. Then, in the repo folder:

```bash
npm install --no-save playwright-core@1
node v3/test/smoke.mjs http://localhost:8765/index.html
```

---

## Privacy and security

- No analytics and no external requests. Settings (source, gain, PPM, sample rate, last frequency,
  memories) are stored in your browser's `localStorage`. The memories are also kept in `.run/stations.json` in the
  console's folder on your own computer.
- On Windows, macOS and Linux the server listens on `127.0.0.1` only, so other computers can't reach it. It has no password: other programs and users on the same
  computer can.
- The [Raspberry Pi server](#raspberry-pi) does listen on your home network, over plain `http` and without a password until you set one with
  `server-cli.sh password`. It only answers home network addresses. Don't open its port in your router.
- The browser asks for permission before the page can use a dongle, and the page only asks for RTL2832U devices.
- Other websites can't write to the event log or your stored stations: the server requires a header that browsers don't send across sites.

## Licences and notes

- **Listening rules differ per country.** Don't record or share conversations that are not meant for you.
- USB driver: [webrtlsdr](https://github.com/jtarrio/webrtlsdr) 3.0.7 by Jacobo Tarrio Barreiro,
  Apache-2.0, vendored in `v3/js/vendor/` with its LICENSE and NOTICE.
- Icom and IC-R8600 are trademarks of Icom Inc. The front-panel photo is used only as a background;
  this project is not affiliated with Icom.
- The photos of the Raspberry Pi and the screens of Raspberry Pi Imager are © Raspberry Pi Ltd, from the
  [Raspberry Pi documentation](https://github.com/raspberrypi/documentation), licensed under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) and converted to WebP. Raspberry Pi is a trademark of Raspberry Pi Ltd.
- Without a dongle all signals are synthetic and generated in the browser; the call signs are made up.

### Nederlands (kort)

Webconsole in de stijl van de Icom IC-R8600: echte ontvangst met een RTL-SDR-dongle via WebUSB in
Chrome/Edge, of een simulatie zonder dongle. De snelste manier is de [automatische installer](#installation) voor Windows, macOS, Ubuntu of NixOS. Met een [Raspberry Pi](#raspberry-pi) luister je via het thuisnetwerk op elk apparaat. Met de hand: Mac: plak de regel onder [macOS, Option A](#macos-catalina-1015-big-sur-monterey-ventura-sonoma-sequoia-tahoe) in Terminal, of dubbelklik `v3/start-mac.command`. Windows:
dubbelklik `v3/start-windows.bat`. Linux: `sh v3/start-linux.sh`. Driverstappen (Zadig, Linux, macOS, Android) en alle bediening
staan in [`v3/handleiding.html`](v3/handleiding.html).
