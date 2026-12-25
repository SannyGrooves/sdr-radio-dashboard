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

## Screenshots

| | |
|---|---|
| <img src="v3/img/doc/paneel.webp" alt="Numbered front panel" width="400"> | <img src="v3/img/doc/tft.webp" alt="TFT screen in LSB with spectrum and waterfall" width="400"> |
| **Front panel.** Every key, dial and LED on the photo is live: POWER, DIAL A (volume), DIAL B (squelch / RF gain), DIAL C (filter, shift, notch, NR), the main tuning dial, SCAN, PRIO, V/M, MW, MENU, QUICK, … | **The TFT screen.** Mode, filter, dBµ S-meter, frequency, spectrum scope and waterfall. Tap the mode, the filter, the frequency or the spectrum to change them. |
| <img src="v3/img/doc/tft-menu.webp" alt="MENU with the RTL-SDR settings" width="400"> | <img src="v3/img/doc/tft-p2.webp" alt="Soft-key page 2 with P.AMP/ATT" width="400"> |
| **MENU.** Signal source, detected tuner, sample rate, tuner gain, PPM correction, bias-tee, direct sampling (HF) and all receiver and scope settings. | **Soft keys** in four pages: SPAN, HOLD, CENT/FIX, EXPD/SET · MODE, FIL, TS, P.AMP/ATT · NB, NR, NOTCH, AGC · REF, SPEED, colour, CLR WF. |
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

## macOS (Sequoia 15 and newer)

1. Download the repo (**Code › Download ZIP**) and unzip it, or `git clone` it.
2. Open the `v3` folder and double-click **`start-mac.command`**.
   It starts a web server reachable only from this Mac (`127.0.0.1`, first free port from 8765) and
   opens the console in Chrome or Edge.
3. **First time only (Gatekeeper):** if macOS says the file *cannot be opened*, click **Done**, then go to
   **System Settings › Privacy & Security**, scroll down and click **Open Anyway** next to
   `start-mac.command`. (Control-click › Open no longer works for this on Sequoia.)
   Alternative: open Terminal, type `bash ` (with a space), drag `start-mac.command` into the window and press Enter.
4. Close the Terminal window (or press <kbd>Ctrl</kbd>+<kbd>C</kbd>) to stop the server.

The launcher uses `python3` from the Xcode Command Line Tools (or Homebrew) and falls back to the
built-in Ruby. Without either it offers to install the tools (`xcode-select --install`).
By hand, in the repo folder:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
# then open http://localhost:8765/v3/index.html in Chrome or Edge
```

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
3. Open PowerShell **in the repo folder** (the folder that contains `v3`) and start the server:
   ```powershell
   python -m http.server 8765 --bind 127.0.0.1
   ```
   If `python` is not found, try `py -m http.server 8765 --bind 127.0.0.1`.
4. Open **http://localhost:8765/v3/index.html** in **Chrome or Edge**. Press <kbd>Ctrl</kbd>+<kbd>C</kbd> in PowerShell to stop.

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

1. Clone or download the repo, then in the repo folder:
   ```bash
   python3 -m http.server 8765 --bind 127.0.0.1
   ```
2. Open **http://localhost:8765/v3/index.html** in **Chrome, Chromium or Edge**.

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
2. Tune with the **main dial** (drag in a circle or use the mouse wheel), by tapping the spectrum, or by
   tapping the frequency and typing it: a number up to 3000 is MHz, above that kHz (`100`, `7135`,
   `438.65 mhz`, `145.5 fm`).
3. **DIAL A** = volume (click = mute) · **DIAL B** = squelch or RF gain (click to switch) ·
   **DIAL C** = filter width, IF shift, notch or NR level (click to switch).
4. Range with the dongle: about **24 – 1766 MHz** (R820T/R820T2); HF 0.5 – 28.8 MHz with
   *Direct sampling* in MENU (RTL-SDR Blog V3) or directly on a Blog V4. Outside the range the screen
   shows *BUITEN BEREIK*.
5. Unplugging is safe: within about 1.5 s the console switches to the simulation without a reload and
   reconnects when you plug the dongle back in.

**Try it without hardware:** open `http://localhost:8765/v3/index.html?mock=rtl`. This loads a fake
RTL-SDR (`v3/test/mock-usb.js`) with test stations on 100.0, 100.3, 125.0, 145.5 and 433.92 MHz, so you
can see the whole RTL path, menus and error messages. See §12 of the manual for the error simulations.

---

## Privacy, licences and notes

- No analytics and no external requests. Settings (source, gain, PPM, sample rate, last frequency,
  memories) are stored only in your browser's `localStorage`.
- USB driver: [webrtlsdr](https://github.com/jtarrio/webrtlsdr) 3.0.7 by Jacobo Tarrio Barreiro,
  Apache-2.0, vendored in `v3/js/vendor/` with its LICENSE and NOTICE.
- Icom and IC-R8600 are trademarks of Icom Inc. The front-panel photo is used only as a background;
  this project is not affiliated with Icom.
- Without a dongle all signals are synthetic and generated in the browser; the call signs are made up.

### Nederlands (kort)

Webconsole in de stijl van de Icom IC-R8600: echte ontvangst met een RTL-SDR-dongle via WebUSB in
Chrome/Edge, of een simulatie zonder dongle. Mac: dubbelklik `v3/start-mac.command`. Windows/Linux:
`python -m http.server 8765 --bind 127.0.0.1` in deze map en open
http://localhost:8765/v3/index.html. Driverstappen (Zadig, Linux, macOS, Android) en alle bediening
staan in [`v3/handleiding.html`](v3/handleiding.html).
