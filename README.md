# SDR radio dashboard · IC-R8600-style console

A browser console styled after the Icom IC-R8600 receiver. It receives **real signals from an
RTL-SDR USB dongle** over WebUSB (Chrome / Edge), or runs as a **simulator** with about 1,100
synthetic stations from 10 kHz to 3 GHz when no dongle is connected.
Static HTML/CSS/JS: no build step, no CDN, no account, and no data leaves your computer.
The user interface is in Dutch.

<p align="center">
  <img src="v3/img/doc/rtl.webp" alt="The console with an RTL-SDR connected: IC-R8600 faceplate, live TFT screen and the IQ window" width="820">
</p>

The current version is in [`v3/`](v3/). Full Dutch manual: [`v3/handleiding.html`](v3/handleiding.html) ·
technical notes: [`v3/README.md`](v3/README.md).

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
- **Antenna detector** (*antenne freq detector*) scans the whole tuner range once, shows on which frequencies your antenna
  receives something, and exports the table as CSV.
- **[Autoscan](#autoscan)** keeps searching for hours and stores every station it finds.
- **[Preset browser](#preset-browser)** with about 15,000 stations, plus a list you load yourself.
- **[208 presets in 10 groups](#presets)**: military, Dutch air bases, baby monitors and licence-free radios.
- **[Bands and presets in the waterfall](#bands-and-presets-in-the-waterfall)**, with names you can click.

**Keeping them**
- **SAVE** and **RECALL** keys. Stored stations are kept automatically, also after the server stops.

**Running it**
- Starts with one command or a double-click on macOS, Windows and Linux; the `sdr-console` command on macOS and Windows.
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
| **MENU.** Storing stations, autoscan, signal source, sample rate, tuner gain, PPM correction, bias-tee, direct sampling (HF) and all receiver and scope settings. | **QUICK.** The settings you use most, including *Auto filterbreedte* (auto filter width), tuning step, AGC, noise reduction and squelch. |
| <img src="v3/img/doc/tft-function.webp" alt="FUNCTION screen with tiles" width="400"> | <img src="v3/img/doc/tft-p2.webp" alt="Soft-key page 2 with P.AMP/ATT" width="400"> |
| **FUNCTION.** Tap a tile to switch AGC, NB, NR, notch, squelch, tuning step, RF gain, de-emphasis or audio output. | **Soft keys** in four pages: SPAN, HOLD, CENT/FIX, EXPD/SET · MODE, FIL, TS, P.AMP/ATT · NB, NR, NOTCH, AGC · REF, SPEED, colour, CLR WF. |
| <img src="v3/img/doc/verbinden.webp" alt="Connect card: Verbind RTL-SDR or Simulatie gebruiken" width="400"> | <img src="v3/img/doc/compact.webp" alt="Compact layout on a phone" width="190"> |
| **Connect card** on start: *Verbind RTL-SDR* (connect the dongle) or *Simulatie gebruiken* (simulation). The browser only asks for USB access when you click. | **Phones and tablets** (below 900 px) get a compact touch layout with a quick bar and the panel in sections. |

---

## What you need

| | Simulation only | With an RTL-SDR dongle |
|---|---|---|
| Browser | any modern browser | **Chrome or Edge** (also Brave / Chromium). Safari and Firefox have no WebUSB. |
| Hardware | none | RTL2832U dongle with an R820T, R820T2 or R828D tuner, e.g. RTL-SDR Blog V3 or V4 (USB id `0bda:2838` or `0bda:2832`) |
| Local web server | needed (browsers block workers and WebUSB on `file://`) | needed |

Because WebUSB only works on `https://` or `http://localhost`, always open the console through the
small local web server described below, not by double-clicking `index.html`.

---

## macOS (Catalina 10.15, Big Sur, Monterey, Ventura, Sonoma, Sequoia, Tahoe)

### Option A – one command in Terminal (recommended)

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

## Windows 10 / 11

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

**RTL-SDR on Windows – install the WinUSB driver once with Zadig.** Windows loads a TV driver for the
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

## Linux (Ubuntu, Debian, Fedora, Arch, …)

Clone or download the repo, then in the repo folder:
```bash
sh v3/start-linux.sh
```
It starts the local server, opens **Chrome, Chromium or Edge** and tells you if the TV driver or missing USB
permission keeps the browser from using the dongle.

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
8. **Sneltoetsen** at the top lists all keyboard shortcuts, such as `g` to type a frequency, `s` for SCAN and `m` to mute.

**Try it without hardware:** open `http://localhost:8765/index.html?mock=rtl`. This loads a fake
RTL-SDR (`v3/test/mock-usb.js`) with test stations on 100.0, 100.3, 125.0, 145.5 and 433.92 MHz, so you
can see the whole RTL path, menus and error messages. See §12 of the manual for the error simulations.

### No sound?

<img src="v3/img/doc/geluidscontrole.webp" alt="Sound check window with test tone and diagnosis" width="420" align="right">

Click **Geluidscontrole** (sound check) at the top. It names the cause, such as muted, squelch closed, volume low or no data from the
dongle, and offers a button to fix it where it can.

- **Speel testtoon** plays a test tone, also without a dongle. If you don't hear it, check the volume and output of your computer.
- **Kopieer diagnose** copies a text you can add to a problem report.
- Browsers only start sound after a click, so click once on the page after a reload.

<br clear="right">

---

## Start the server when you log in

The server then runs in the background after every login, without opening a browser. Open the console at
`http://localhost:8765/index.html` (make a bookmark), or start it the usual way: that opens the console on the running server.

| System | Switch on | Switch off | Where your system lists it |
|---|---|---|---|
| macOS (installed with Option A or B) | `sdr-console`, then `s` | `s` again | System Settings › General › Login Items, as *bash* |
| Windows | `sdr-console autostart on`, or double-click `v3\autostart-windows.bat`, then `Y` | `sdr-console autostart off`, or the same, then `N` | Task Manager › Startup apps |
| Linux | `sh v3/start-linux.sh autostart` | `sh v3/start-linux.sh noautostart` | Startup Applications / Autostart of your desktop |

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
| Linux | `sh v3/start-linux.sh log` | `sh v3/start-linux.sh nolog` |

The log is `.run/console.log` in the console's folder (macOS install: `~/Applications/SDR-Console/.run/console.log`).
It records USB connections, drops and errors, sound interruptions, page freezes, script errors and a status line every
10 seconds. It works on a console that is already open, and then includes what happened since that page was loaded. It
stays on after a restart; above 5 MB the old part moves to `console.log.1`. The file never leaves your computer by
itself. It contains your browser version and the frequencies you tuned to; on macOS and Windows also the output of
`sdr-console doctor` (with your user name). Attach it when you report a problem.

---

## Privacy, licences and notes

- No analytics and no external requests. Settings (source, gain, PPM, sample rate, last frequency,
  memories) are stored in your browser's `localStorage`. The memories are also kept in `.run/stations.json` in the
  console's folder on your own computer.
- USB driver: [webrtlsdr](https://github.com/jtarrio/webrtlsdr) 3.0.7 by Jacobo Tarrio Barreiro,
  Apache-2.0, vendored in `v3/js/vendor/` with its LICENSE and NOTICE.
- Icom and IC-R8600 are trademarks of Icom Inc. The front-panel photo is used only as a background;
  this project is not affiliated with Icom.
- Without a dongle all signals are synthetic and generated in the browser; the call signs are made up.

### Nederlands (kort)

Webconsole in de stijl van de Icom IC-R8600: echte ontvangst met een RTL-SDR-dongle via WebUSB in
Chrome/Edge, of een simulatie zonder dongle. Mac: plak de regel onder [macOS, Option A](#macos-catalina-1015-big-sur-monterey-ventura-sonoma-sequoia-tahoe) in Terminal, of dubbelklik `v3/start-mac.command`. Windows:
dubbelklik `v3/start-windows.bat`. Linux: `sh v3/start-linux.sh`. Driverstappen (Zadig, Linux, macOS, Android) en alle bediening
staan in [`v3/handleiding.html`](v3/handleiding.html).
