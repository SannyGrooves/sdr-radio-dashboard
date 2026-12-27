# IC-R8600 SDR-console v3

*Nederlands hieronder · English below*

---

## Nederlands

Een webconsole in de stijl van de Icom IC-R8600. Hij ontvangt echte signalen van een
RTL-SDR-dongle via WebUSB, of draait als simulator zonder dongle. Alles is statisch
(HTML/CSS/JS): geen build-stap, geen CDN; de lokale webserver levert bestanden en schrijft het logboek. Er verlaat geen data de browser.
Instellingen worden alleen in `localStorage` van de browser bewaard, geheugens ook in `.run/stations.json` op je eigen computer.

### Starten

**Automatisch installeren (Windows, macOS, Ubuntu, NixOS):** zie [`installers/`](../installers/README.md).

**macOS, met één opdracht:** plak dit in Terminal. Het kloont de repo, installeert, start de console en houdt een
menu open (later opnieuw: `sdr-console`). Alleen `/usr/local/bin/sdr-console` wordt als beheerder geplaatst.

```bash
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/v3/get-mac.sh)"
```

**macOS (Catalina 10.15 t/m Tahoe 26), installeren:** open Terminal in de map `v3` en typ
`bash install-mac.sh`. Dat installeert naar `~/Applications/SDR-Console`, herstelt de rechten
(uitvoerbaar, quarantaine-vlag, eigenaar, regeleinden), zet het commando `sdr-console`
(`start`, `stop`, `status`, `open`, `log`, `doctor`, `fix`, `uninstall`) in `~/.local/bin` en start de console.
De webserver is `tools/sdr-server.pl` (Perl zit in elke macOS); anders python3 of ruby.

**macOS zonder installeren:** dubbelklik `start-mac.command` in de map `v3`. Het script start een
webserver die alleen op deze Mac bereikbaar is (127.0.0.1, eerste vrije poort vanaf 8765) en opent
de console in Chrome of Edge. Komt de zip van internet, dan blokkeert Gatekeeper het script de eerste
keer: Systeeminstellingen → Privacy en beveiliging → **Open toch** (of in Terminal: `bash ` + het
bestand erin slepen + Enter). Zie handleiding.html, hoofdstuk 1.

**Windows:** dubbelklik `start-windows.bat` in de map `v3` (Python 3.7+ nodig). Het venster neemt daarna opdrachten aan (`sdr-console start`, `stop`, `status`, ...).
**Linux:** `sh start-linux.sh` in de map `v3`.

**Server starten bij het inloggen** (zonder browser): Mac: `sdr-console`, dan `s`. Windows: dubbelklik
`autostart-windows.bat`. Linux: `sh start-linux.sh autostart` (uit: `noautostart`).
**Met de hand, elk systeem:** `python3 tools/sdr-server.py --open` in de map `v3`, of open daarna zelf
**http://localhost:8765/index.html** in Chrome of Edge.

WebUSB werkt alleen via `https://` of `http://localhost`. Een `file://`-pagina of een
LAN-adres via `http://` werkt alleen in simulatie. Bij het laden verschijnt een
verbindingskaart. Kies **RTL-SDR verbinden** (de browser vraagt pas dan om het apparaat) of
**Simulatie**. Een dongle die al eens is toegestaan, wordt bij een volgend bezoek
automatisch weer verbonden.

Uitleg over bediening, frequentie-invoer, banden, mobiel gebruik en drivers (Zadig, Linux
udev, Android OTG) staat in **handleiding.html**.

### Logboek

`sdr-console start log` (Linux: `sh start-linux.sh log`) houdt in
`.run/console.log` bij wat er gebeurt: USB, geluid, haperingen, fouten en elke 10 s een statusregel. Het blijft
aan tot `sdr-console log stop` (Linux: `nolog`). Het bestand blijft op je computer.

### Vereisten

- **Simulatie:** elke moderne browser.
- **RTL-SDR:** een recente Chrome of Edge (Windows, macOS, Linux, ChromeOS, Android) en een dongle
  met RTL2832U (USB-id 0bda:2838 of 0bda:2832). Ondersteunde tuners: R820T/R820T2/R860 en
  R828D. Op Windows moet eerst de WinUSB-driver via Zadig worden geïnstalleerd
  (Interface 0).
- Firefox, Safari en iOS hebben geen WebUSB en draaien alleen in simulatie.

### Gebruikte bibliotheek

| | |
|---|---|
| Naam | webrtlsdr (npm `@jtarrio/webrtlsdr`), Jacobo Tarrio Barreiro |
| Versie | 3.0.7 |
| Licentie | Apache-2.0 (`js/vendor/LICENSE-webrtlsdr.txt`) |
| Bestand | `js/vendor/webrtlsdr.js`, 62.963 bytes, lokaal meegeleverd (geen CDN) |
| Wijzigingen | alleen de driverbestanden, samengevoegd tot één ES-module; zie `js/vendor/NOTICE-webrtlsdr.txt` |

De foto van het frontpaneel (`img/ic-r8600.webp`) dient alleen als achtergrond. Icom en
IC-R8600 zijn merken van Icom Inc. Dit project is niet verbonden aan Icom.

### Bestanden

```
v3/
  index.html                  de console
  start-mac.command           macOS-starter (dubbelklik): rechten herstellen, lokale server, Chrome/Edge openen
  get-mac.sh                  macOS: online installer met één opdracht (kloont, start install-mac.sh, opent het menu)
  install-mac.sh              macOS-installer (bash install-mac.sh): kopie, rechten, commando sdr-console, PATH
  tools/sdr-console.sh        het commando sdr-console: menu, start, stop, status, open, log, doctor, fix, autostart, update, uninstall
  start-windows.bat           Windows-starter (dubbelklik): start de server en opent het opdrachtvenster
  sdr-console.bat             Windows: het commando sdr-console (opdrachtvenster zonder commando)
  tools/sdr-console.ps1       Windows: de uitvoering van dat commando, zelfde opdrachten als sdr-console.sh
  autostart-windows.bat       Windows: server starten bij het inloggen, aan of uit (dubbelklik)
  start-linux.sh              Linux-starter; meldt ook TV-driver en USB-rechten
  tools/sdr-server.py         mini-webserver voor Windows en Linux (juiste bestandstypen, geen oude cache)
  tools/sdr-server.pl         mini-webserver (alleen 127.0.0.1) in Perl, zit standaard in macOS
  handleiding.html            Nederlandse handleiding (met schermafbeeldingen)
  README.md                   dit bestand
  css/ic.css                  opmaak: paneel, dialogen, compacte weergave
  img/ic-r8600.webp           frontpaneel (1046×426)
  img/doc/*.webp              schermafbeeldingen voor de handleiding (o.a. kalibratie.webp = kalibratiebewijs)
  img/doc/schema-*.svg        schema's voor de README van de repository
  js/app.js                   status, afstemmen, geheugens, scan, bronwissel, verbindingskaart
  js/antscan.js, antscan-ui.js   antenne freq detector: het hele bereik afzoeken, tabel, CSV-export en opgeslagen scans
  js/sdr-devices.js, ant-bands.js   gegevens van ontvangers en antennes voor de detector
  js/autoscan.js              autoscan: uren zoeken en gevonden zenders bewaren in de groep 'scanned signals'
  js/bands.js                 banden en de gebruikelijke modulatie per frequentie
  js/bandplan.js              banden en voorinstellingen in de waterval
  js/presets.js               voorinstellingen: militair, vliegbases, babyfoons, vrije porto's
  js/stations.js              presetbrowser onderaan de pagina: zoeken, filteren, eigen lijst (ILGRadio) inlezen
  js/stations-worker.js       leest CSV, dBASE, Excel en zip, en doorzoekt de lijst los van het scherm
  data/library.csv            zenderbibliotheek: omroep, scheepvaart, militair en luchtvaart (EiBi, OurAirports)
  tools/build-library.py      maakt data/library.csv opnieuw uit de bronbestanden (nieuw EiBi-seizoen: eind maart en eind oktober)
  tools/countries.json        landnamen voor build-library.py
  js/rig.js                   hotspots, draaiknoppen, LED's op de foto
  js/tft.js                   het TFT-scherm: meter, frequentie, scope, waterval, MENU, QUICK
  js/mobile.js                compacte weergave (< 900 px) en snelbalk
  js/log.js                   logboek voor foutzoeken; naar .run/console.log als het aan staat
  js/sound.js                 geluidscontrole: waarom is het stil, testtoon, diagnose
  js/source-sim.js            SignalSource: simulator (stuurt sim-worker.js aan)
  js/sim-worker.js            worker die simulatie-IQ in echte tijd maakt
  js/engine.js                gedeelde DSP-bouwstenen (FFT, FIR, halfband) en de simulatiemotor
  js/source-rtl.js            SignalSource: RTL-SDR via WebUSB (fouten, watchdog, transfers)
  js/usb-worker.js            worker die de RTL-SDR leest, los van het scherm (WebUSB in een worker)
  js/dsp-worker.js            gedeelde DSP: DDC, filters, demodulatie, NB/NR, spectrum, resampling
  js/audio-worklet.js         AudioWorklet-speler (met ScriptProcessor als terugval)
  js/scene.js                 de gesimuleerde 'ether': fictieve stations van 10 kHz tot 3 GHz
  js/scope.js                 kleurenschalen en het brede IQ-venster onder het paneel
  js/vendor/webrtlsdr.js      RTL2832U/R820T-driver (Apache-2.0)
  js/vendor/LICENSE-webrtlsdr.txt
  js/vendor/NOTICE-webrtlsdr.txt
  test/smoke.mjs              test in Chrome met de nep-dongle; draait via GitHub op macOS, Windows en Linux
  test/windows-command.test.py  test van het commando sdr-console op Windows; draait via GitHub
  test/mock-usb.js            nep-RTL-SDR voor tests; alleen geladen met index.html?mock=... (zie handleiding §12)
```

### Privacy

Geen analytics, geen externe verzoeken, geen fonts of scripts van andere servers.
Opgeslagen worden alleen instellingen, geheugenkanalen en de laatste bron, onder de sleutel
`ic-r8600-sdr-console-v3` in `localStorage`. De geheugenkanalen staan ook in `.run/stations.json` op je eigen computer
(MENU › GEHEUGEN › *Zenders bewaren: SAVE LOCAL*).

---

## English

A web console styled after the Icom IC-R8600. It receives real signals from an RTL-SDR
dongle over WebUSB, or runs as a simulator without one. Everything is static (HTML/CSS/JS):
no build step, no CDN; the local web server serves files and writes the event log and the stored stations. No data leaves your computer.
Settings are stored only in the browser's `localStorage`, memories also in `.run/stations.json`. The user interface is in Dutch.

### Running

**Automatic installers (Windows, macOS, Ubuntu, NixOS):** see [`installers/`](../installers/README.md).

**macOS, one command:** paste this in Terminal. It clones the repo, installs, starts the console and keeps a menu
open (again later: `sdr-console`). Only `/usr/local/bin/sdr-console` is placed as administrator.

```bash
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/SannyGrooves/sdr-radio-dashboard/main/v3/get-mac.sh)"
```

**macOS (Catalina 10.15 to Tahoe 26), install:** open Terminal in the `v3` folder and run
`bash install-mac.sh`. It installs to `~/Applications/SDR-Console`, repairs permissions (execute bits,
quarantine flag, ownership, line endings), adds the `sdr-console` command (`start`, `stop`, `status`,
`open`, `log`, `doctor`, `fix`, `uninstall`) in `~/.local/bin` and starts the console. The web server is
`tools/sdr-server.pl` (Perl ships with every macOS), with python3 or ruby as fallback.

**macOS without installing:** double-click `start-mac.command` in the `v3` folder. It starts a web server
reachable only from this Mac (127.0.0.1, first free port from 8765) and opens the console in Chrome or
Edge. If the zip came from the internet, Gatekeeper blocks the script the first time: System Settings →
Privacy & Security → **Open Anyway** (or in Terminal: type `bash `, drag the file in, press Enter).

**Windows:** double-click `start-windows.bat` in the `v3` folder (needs Python 3.7+). The window then takes commands, and
`sdr-console` works in every new Command Prompt or PowerShell window.

**Commands (Mac and Windows):** `sdr-console start | stop | status | open | log | doctor | fix | autostart | update | uninstall`.
The command window also opens with `start-mac.command`; the server keeps running when you close it, until `stop`.

**Linux:** `sh start-linux.sh` in the `v3` folder.

**Start the server at login** (without a browser): Mac: `sdr-console`, then `s`. Windows: double-click
`autostart-windows.bat`. Linux: `sh start-linux.sh autostart` (off: `noautostart`).
**By hand, any system:** `python3 tools/sdr-server.py --open` in the `v3` folder, or open
**http://localhost:8765/index.html** in Chrome or Edge yourself.

WebUSB needs `https://` or `http://localhost`. On a `file://` page or a plain-`http://`
LAN address the console runs in simulation only. A connect card appears on load: choose
**RTL-SDR verbinden** (the browser asks for the device only then) or **Simulatie**. A
dongle you allowed before reconnects automatically on later visits.

The full manual (Dutch) is **handleiding.html**. It covers the controls, frequency entry,
bands, mobile use and drivers (Zadig, Linux udev, Android OTG).

### Event log

`sdr-console start log` (Linux: `sh start-linux.sh log`) records USB events, sound,
freezes, errors and a status line every 10 s in `.run/console.log`, until `sdr-console log stop` (Linux:
`nolog`). The file stays on your computer.

### Requirements

- **Simulation:** any modern browser.
- **RTL-SDR:** a recent Chrome or Edge (Windows, macOS, Linux, ChromeOS, Android) and an
  RTL2832U dongle (USB id 0bda:2838 or 0bda:2832). Supported tuners: R820T/R820T2/R860
  and R828D. On Windows, install the WinUSB driver with Zadig first (Interface 0).
- Firefox, Safari and iOS have no WebUSB and run in simulation only.

### Library

| | |
|---|---|
| Name | webrtlsdr (npm `@jtarrio/webrtlsdr`) by Jacobo Tarrio Barreiro |
| Version | 3.0.7 |
| Licence | Apache-2.0 (`js/vendor/LICENSE-webrtlsdr.txt`) |
| File | `js/vendor/webrtlsdr.js`, 62,963 bytes, vendored (no CDN) |
| Changes | driver files only, concatenated into one ES module; see `js/vendor/NOTICE-webrtlsdr.txt` |

The front-panel photo (`img/ic-r8600.webp`) is used only as a background. Icom and
IC-R8600 are trademarks of Icom Inc. This project is not affiliated with Icom.

### Files

See the Dutch file list above. In short:
- `index.html` is the console.
- `handleiding.html` is the manual.
- `start-mac.command` is the macOS double-click launcher; `install-mac.sh` the command-line installer;
  `tools/sdr-console.sh` the `sdr-console` command and `tools/sdr-server.pl` the localhost web server.
- `test/mock-usb.js` is a fake WebUSB RTL-SDR for testing, loaded only with `index.html?mock=...`.
- `js/` holds the app, the two SignalSource implementations (SIM and RTL), the shared DSP
  worker and the vendored driver.
- `img/` holds the faceplate photo and the manual's screenshots.

### Privacy

No analytics and no external requests: no fonts or scripts are loaded from other servers.
Only settings, memory channels and the last source are stored, under the
`ic-r8600-sdr-console-v3` key in `localStorage`. The memory channels are also kept in `.run/stations.json` on your own
computer (MENU › GEHEUGEN › *Zenders bewaren: SAVE LOCAL*).

---

## Wat is getest / What was verified

Getest in **headless Microsoft Edge op Windows** (geen echte hardware):

- Laden zonder dongle bij 360, 390, 820, 1180, 1700 px (en telefoon liggend): geen consolefouten, geen horizontale overloop.
- Alle toetsen, de vier draaiknoppen, de softkeys en het aanraakscherm in SIM; de RTL-instellingen (gain, P.AMP/ATT, PPM, samplerate, bias-T, direct sampling) met de nep-dongle.
- Het hele RTL-pad met `test/mock-usb.js`: verbinden vanuit een klik, afstemmen (de nep-dongle leest de echte R820T-PLL- en RTL2832U-registers terug), buiten bereik, automatisch opnieuw verbinden na herladen, loskoppelen → simulatie zonder herladen, opnieuw insteken.
- Foutgevallen: geen toegang (Zadig-stappen), bezet, geannuleerd, onbekende tuner, time-out, stall, babble, watchdog (geen samples), disconnect-event, Blog V4; geen WebUSB, onveilige verbinding, Permissions Policy.
- Kalibratie van alle toetsen en knoppen op de foto (img/doc/kalibratie.webp).

**Niet getest:** een echte RTL-SDR, echte Windows/Linux-driverstanden, Android, een echte Mac (install-mac.sh, sdr-console en start-mac.command zijn getest in een nagebootste macOS-shell op Windows met Git Bash 5 en Perl 5.42, niet met de bash 3.2 en Perl van macOS zelf; de Perl-server is wel met de echte console getest), Safari/Firefox (alleen de melding nagebootst) en Chrome buiten headless Edge.
