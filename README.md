# SDR radio dashboard · IC-R8600-style console

A browser console styled after the Icom IC-R8600 receiver. It receives real signals from an
**RTL-SDR USB dongle** over WebUSB (Chrome/Edge), or runs as a **simulator** when no dongle is
connected. Static HTML/CSS/JS: no build step, no CDN, no data leaves the browser. UI in Dutch.

**The current version is in [`v3/`](v3/)** — see [`v3/README.md`](v3/README.md) and the Dutch
manual [`v3/handleiding.html`](v3/handleiding.html).

## Run

- **macOS (Sequoia 15):** double-click `v3/start-mac.command` (opens Chrome/Edge on a local server).
- **Any OS:** in this folder run `python -m http.server 8765` (macOS: `python3 -m http.server 8765 --bind 127.0.0.1`)
  and open http://localhost:8765/v3/index.html in Chrome or Edge.
- **Test without hardware:** http://localhost:8765/v3/index.html?mock=rtl loads a fake RTL-SDR.

## Nederlands

Webconsole in de stijl van de Icom IC-R8600. Ontvangt echte signalen met een RTL-SDR-dongle via
WebUSB (Chrome/Edge) of draait als simulatie zonder dongle. Start met `v3/start-mac.command` (Mac)
of `python -m http.server 8765` en open http://localhost:8765/v3/index.html. Alles staat in
[`v3/handleiding.html`](v3/handleiding.html).

## Notes

- USB driver: [webrtlsdr](https://github.com/jtarrio/webrtlsdr) 3.0.7 by Jacobo Tarrio Barreiro,
  Apache-2.0, vendored in `v3/js/vendor/` with its LICENSE and NOTICE.
- Icom and IC-R8600 are trademarks of Icom Inc. The front-panel photo is used only as a background;
  this project is not affiliated with Icom.
- Without a dongle all signals are synthetic and generated in the browser.
