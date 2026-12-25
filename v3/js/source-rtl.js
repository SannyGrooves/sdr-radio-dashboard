'use strict';
/* ===========================================================================
 * source-rtl.js - RtlSource: an RTL2832U dongle over WebUSB (SignalSource, see source-sim.js).
 * Tuner/demodulator programming: the vendored webrtlsdr driver (js/vendor/webrtlsdr.js, Apache-2.0),
 * loaded on first use. Bulk reading is done here so we can keep several transferIn() calls in
 * flight and handle 'stall' / 'babble' / unplug ourselves.
 * Every USB call has a timeout; a failure never leaves a half-open device behind (close()).
 * ========================================================================= */
const RTL_FILTERS = [{ vendorId: 0x0bda, productId: 0x2832 }, { vendorId: 0x0bda, productId: 0x2838 }];
/* R820T/R820T2 gain table (dB) as used by librtlsdr */
const RTL_GAINS = [0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7, 16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8, 36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6];
/* valid RTL2832U rates: 225-300 kS/s and 0.9-3.2 MS/s */
const RTL_RATES = [250000, 1024000, 1400000, 1800000, 1920000, 2048000, 2400000, 2560000, 2880000, 3200000];
const RTL_RATE_WARN = 2400000;
function rtlRateValid(r) { return (r > 225000 && r <= 300000) || (r > 900000 && r <= 3200000); }

class UsbTimeout extends Error { constructor(what, ms) { super(what + ': geen antwoord na ' + ms + ' ms'); this.name = 'TimeoutError'; } }
function withTimeout(p, ms, what) {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new UsbTimeout(what, ms)), ms); })]).finally(() => clearTimeout(t));
}

class RtlSource extends Emitter {
  constructor() {
    super();
    this.kind = 'rtl'; this.label = 'RTL';
    this.dev = null; this.rtl = null; this.lib = null; this.state = 'idle';
    this.rate = 2048000; this.center = 100e6; this.pending = null; this.want = null;
    this.gain = null; this.ppm = 0; this.biasTee = false; this.direct = false; this.offsetTune = true;
    this.inflight = 3; this.gen = 0; this.inFlightNow = 0; this.skip = 0; this.fail = 0;
    this.q = Promise.resolve(); this.tunerName = ''; this.v4 = false; this.onIQ = null;
    this.stats = { bytes: 0, t: 0, rate: 0, stalls: 0, babbles: 0, short: 0, lastData: 0 };
  }
  /* why WebUSB cannot be used here, or '' */
  static unsupportedReason() {
    if (location.protocol === 'file:') return 'file';
    if (!window.isSecureContext) return 'insecure';
    if (!('usb' in navigator)) return 'nousb';
    try {
      const pp = document.permissionsPolicy || document.featurePolicy;
      if (pp && typeof pp.allowsFeature === 'function' && !pp.allowsFeature('usb')) return 'policy';
    } catch (e) { /* ignore */ }
    return '';
  }
  /* serialise all control-transfer work (I2C repeater sequences must not interleave) */
  ctl(fn, ms, what) { const p = this.q.then(() => withTimeout(fn(), ms || 3000, what || 'USB')); this.q = p.catch(() => {}); return p; }
  bufBytes() { return Math.max(16384, Math.round(this.rate * 2 * 0.032 / 512) * 512); }

  async open(device) {
    let stage = 'open';
    this.dev = device; this.state = 'opening'; this.emit('status', 'opening');
    try {
      if (!device.opened) await withTimeout(device.open(), 5000, 'open()');
      stage = 'config';
      if (!device.configuration) await withTimeout(device.selectConfiguration(1), 3000, 'selectConfiguration()');
      stage = 'lib';
      if (!this.lib) this.lib = await import('./vendor/webrtlsdr.js');
      stage = 'claim';
      this.rtl = await withTimeout(this.lib.RTL2832U.open(device), 10000, 'RTL2832U.open()');
      stage = 'tuner';
      const t = this.rtl.tuner;
      this.v4 = !!(t && t.isRtlSdrBlogV4);
      this.tunerName = t instanceof this.lib.R828D ? (this.v4 ? 'R828D (RTL-SDR Blog V4)' : 'R828D') : 'R820T/R820T2';
      stage = 'setup';
      this.rate = await this.ctl(() => this.rtl.setSampleRate(this.rate), 3000, 'setSampleRate');
      if (this.ppm) await this.ctl(() => this.rtl.setFrequencyCorrection(this.ppm), 4000, 'setFrequencyCorrection');
      await this.ctl(() => this.rtl.setGain(this.gain), 3000, 'setGain');
      await this.ctl(() => this.rtl.setDirectSamplingMethod(this.direct ? this.lib.DirectSampling.Q : this.lib.DirectSampling.Off), 3000, 'directSampling');
      if (this.biasTee) await this.ctl(() => this.rtl.enableBiasTee(true), 3000, 'biasTee');
      if (this.want != null) this.center = this.want;
      await this.ctl(() => this.rtl.setCenterFrequency(this.center), 3000, 'setCenterFrequency');
      await this.ctl(() => this.rtl.resetBuffer(), 3000, 'resetBuffer');
      this.state = 'open';
      this.startLoop();
      this.emit('status', 'open');
    } catch (e) {
      e.stage = e.stage || stage;
      console.error('RTL-SDR openen mislukt (' + stage + ')', e);
      await this.close(true);
      this.state = 'idle'; this.emit('status', 'idle');
      throw e;
    }
  }
  startLoop() {
    this.running = true; const gen = ++this.gen;
    this.fail = 0; this.skip = 1; this.stats.lastData = performance.now(); this.stats.t = performance.now(); this.stats.bytes = 0;
    for (let i = 0; i < this.inflight; i++) this.issue(gen);
    clearInterval(this.wd); this.wd = setInterval(() => this.watchdog(), 250);
  }
  issue(gen) {
    if (!this.running || gen !== this.gen || !this.dev) return;
    this.inFlightNow++;
    let p;
    try { p = this.dev.transferIn(1, this.bufBytes()); } catch (e) { this.inFlightNow--; this.onXferError(gen, e); return; }
    p.then(r => { this.inFlightNow--; this.onResult(gen, r); }, e => { this.inFlightNow--; this.onXferError(gen, e); });
  }
  onResult(gen, r) {
    if (gen !== this.gen || !this.running) return;
    if (r.status === 'ok') {
      this.fail = 0;
      const d = r.data; if (!d || !d.byteLength) { this.issue(gen); return; }
      this.stats.lastData = performance.now(); this.stats.bytes += d.byteLength;
      if (d.byteLength < this.bufBytes()) this.stats.short++;
      if (this.skip > 0) this.skip--;
      else if (this.onIQ) {
        const buf = (d.byteOffset === 0 && d.byteLength === d.buffer.byteLength) ? d.buffer : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
        this.onIQ(buf, { rate: this.rate, center: this.center });
      }
      this.issue(gen);
    } else if (r.status === 'stall') {
      this.stats.stalls++; this.fail++; console.warn('RTL-SDR: transferIn stall -> clearHalt');
      withTimeout(this.dev.clearHalt('in', 1), 2000, 'clearHalt').then(() => this.issue(gen), e => this.onXferError(gen, e));
    } else {   // 'babble': the device sent more than asked; reset its FIFO and go on
      this.stats.babbles++; this.fail++; console.warn('RTL-SDR: transferIn ' + r.status + ' -> resetBuffer');
      this.ctl(() => this.rtl.resetBuffer(), 2000, 'resetBuffer').then(() => this.issue(gen), e => this.onXferError(gen, e));
    }
    if (this.fail > 8) this.lost('fail');
  }
  onXferError(gen, e) {
    if (gen !== this.gen || !this.running) return;
    const msg = String(e && (e.message || e));
    console.warn('RTL-SDR transferIn fout', e);
    if ((e && e.name === 'NotFoundError') || /disconnect|no device|not found/i.test(msg)) { this.lost('unplug'); return; }
    if (++this.fail > 8) { this.lost('fail'); return; }
    setTimeout(() => this.issue(gen), 30 * this.fail);
  }
  watchdog() {
    if (!this.running) return;
    const now = performance.now();
    if (now - this.stats.lastData > 1500) { this.lost('watchdog'); return; }
    if (now - this.stats.t >= 1000) {
      this.stats.rate = this.stats.bytes / 2 / ((now - this.stats.t) / 1000);
      this.stats.bytes = 0; this.stats.t = now;
      this.emit('stats', { rate: this.stats.rate, nominal: this.rate, stalls: this.stats.stalls, babbles: this.stats.babbles });
    }
  }
  async lost(reason) {
    if (this.state === 'lost' || this.state === 'idle') return;
    this.state = 'lost'; this.running = false; this.gen++;
    clearInterval(this.wd);
    console.warn('RTL-SDR verloren:', reason);
    await this.close(true);
    this.state = 'idle';
    this.emit('lost', reason);
  }
  async close(quiet) {
    this.running = false; this.gen++; clearInterval(this.wd);
    const rtl = this.rtl, dev = this.dev; this.rtl = null;
    if (rtl) { try { await withTimeout(rtl.close(), 2500, 'close'); } catch (e) { if (!quiet) console.warn('RTL close', e); } }
    if (dev && dev.opened) { try { await withTimeout(dev.close(), 2000, 'device.close'); } catch (e) { if (!quiet) console.warn('USB close', e); } }
    this.dev = null; this.pending = null; this.q = Promise.resolve();
    if (this.state !== 'lost') this.state = 'idle';
  }
  start() { return Promise.resolve(); }
  stop() { return this.close(); }
  isOpen() { return this.state === 'open' && !!this.rtl; }
  /* coalescing retune: only the latest request is executed */
  tune(c) {
    this.want = c; this.pending = c;
    if (!this.isOpen()) return Promise.resolve();
    if (this.tuning) return this.tuning;
    this.tuning = (async () => {
      try {
        while (this.isOpen() && this.want !== this.center) {
          const c2 = this.want;
          await this.ctl(() => this.rtl.setCenterFrequency(c2), 3000, 'setCenterFrequency');
          this.center = c2; this.skip = this.inFlightNow + 1;     // samples already in flight are from the old frequency
          this.emit('tuned', c2);
        }
      } catch (e) { console.error('RTL tune', e); this.emit('error', e); }
      finally { this.tuning = null; if (this.want === this.center) this.pending = null; }
    })();
    return this.tuning;
  }
  async setRate(r) {
    if (!rtlRateValid(r)) throw new Error('ongeldige samplerate ' + r);
    this.rate = r;
    if (this.isOpen()) { this.rate = await this.ctl(() => this.rtl.setSampleRate(r), 3000, 'setSampleRate'); this.skip = this.inFlightNow + 1; }
    return this.rate;
  }
  async setGain(g) { this.gain = g; if (this.isOpen()) await this.ctl(() => this.rtl.setGain(g), 3000, 'setGain'); }
  async setPpm(p) { this.ppm = p | 0; if (this.isOpen()) { await this.ctl(() => this.rtl.setFrequencyCorrection(this.ppm), 5000, 'setFrequencyCorrection'); this.skip = this.inFlightNow + 1; } }
  async setBiasTee(on) { this.biasTee = !!on; if (this.isOpen()) await this.ctl(() => this.rtl.enableBiasTee(this.biasTee), 3000, 'biasTee'); }
  async setDirect(on) {
    this.direct = !!on;
    if (this.isOpen()) await this.ctl(() => this.rtl.setDirectSamplingMethod(on ? this.lib.DirectSampling.Q : this.lib.DirectSampling.Off), 3000, 'directSampling');
  }
  ranges() {
    const r = [];
    if (this.v4) r.push([500e3, 1766e6]);
    else { if (this.direct) r.push([500e3, 28.8e6]); r.push([24e6, 1766e6]); }
    return r;
  }
  inRange(f) { return this.ranges().some(([a, b]) => f >= a && f <= b); }
  halfUsable() { return 0.45 * this.rate; }
  offset() { return this.offsetTune ? Math.round(this.rate / 8 / 1000) * 1000 : 0; }
  info() {
    const d = this.dev;
    return { name: d ? ((d.manufacturerName || '') + ' ' + (d.productName || '')).trim() || 'RTL2832U' : '', serial: d && d.serialNumber || '',
      tuner: this.tunerName, rate: this.rate, gain: this.gain, ppm: this.ppm, biasTee: this.biasTee, direct: this.direct, v4: this.v4 };
  }
}

/* ------------------------------------------------------------------ Dutch error explanations */
function usbPlatform() {
  const ua = navigator.userAgent || '', p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  if (/Android/i.test(ua)) return 'android';
  if (/Win/i.test(p) || /Windows/i.test(ua)) return 'windows';
  if (/CrOS/i.test(ua)) return 'chromeos';
  if (/Linux/i.test(p) || /Linux/i.test(ua)) return 'linux';
  if (/Mac/i.test(p)) return 'mac';
  return 'other';
}
const SERVE_CMD = 'python -m http.server 8765';
const SERVE_URL = 'http://localhost:8765/v3/index.html';
/* macOS: the double-click launcher in the v3 folder (start-mac.command) serves v3 itself on 127.0.0.1 */
function serveHint() {
  if (usbPlatform() === 'mac') return { cmd: 'Dubbelklik start-mac.command in de map v3\n(of in Terminal, in de map sdr-console: python3 -m http.server 8765 --bind 127.0.0.1)', url: SERVE_URL };
  return { cmd: SERVE_CMD, url: SERVE_URL };
}
function unsupportedInfo(reason) {
  const sh = serveHint();
  switch (reason) {
    case 'file': return { title: 'Geopend als bestand (file://)', text: 'Workers en WebUSB werken niet vanaf file://. Start een lokale webserver in de map die v3 bevat:', cmd: sh.cmd, url: sh.url };
    case 'insecure': return { title: 'Geen beveiligde verbinding', text: 'WebUSB werkt alleen via https:// of via http://localhost. Start lokaal een server en open de localhost-link:', cmd: sh.cmd, url: sh.url };
    case 'nousb': return { title: 'Geen WebUSB in deze browser', text: 'Deze browser ondersteunt geen WebUSB; gebruik Chrome of Edge (Windows, macOS, Linux, ChromeOS of Android). Firefox, Safari en iOS kunnen geen USB-dongle aansturen. De simulatie blijft werken.' + (usbPlatform() === 'mac' ? ' Op een Mac: installeer Chrome of Edge; start-mac.command opent de console daar automatisch in.' : '') };
    case 'policy': return { title: 'USB geblokkeerd door de pagina-instellingen', text: 'Deze pagina draait in een frame zonder toestemming voor USB (Permissions Policy). Open de console in een eigen tabblad, of geef het iframe allow="usb".' };
    default: return null;
  }
}
/* -> { title, text, steps: [], kind } */
function rtlErrorInfo(e, stage) {
  const name = e && e.name || '', msg = String(e && (e.message || e) || ''), cause = e && e.cause, cmsg = String(cause && (cause.message || cause) || ''), all = msg + ' ' + cmsg;
  const plat = usbPlatform(), steps = [];
  if (name === 'NotFoundError' && stage === 'request') return null;      // chooser cancelled: no toast
  if (name === 'SecurityError' && /permissions policy|disallowed/i.test(all)) return Object.assign({ kind: 'policy' }, unsupportedInfo('policy'), { steps });
  if (e && e.type === 2 /* UnsupportedDevice */ || /unsupported tuner/i.test(all))
    return { kind: 'tuner', title: 'Tuner niet ondersteund', text: 'Deze dongle heeft een tuner die de driver niet kent. Ondersteund: R820T, R820T2, R828D en RTL-SDR Blog V3/V4. E4000-, FC0012- en FC0013-dongles werken hier niet.', steps };
  if (name === 'TimeoutError') steps.push('De dongle reageerde niet op tijd (' + msg + '). Haal hem uit de USB-poort, wacht 3 seconden en steek hem terug; probeer een andere poort (geen USB-hub).');
  const accessDenied = /access denied|unable to claim|claim interface|another application|in use|busy/i.test(all) || name === 'SecurityError' || name === 'NetworkError' || name === 'InvalidStateError';
  if (accessDenied || stage === 'open' || stage === 'claim') {
    // "Unable to claim interface" (NetworkError) mostly means: something else holds the dongle
    const busy = /claim interface|another application|in use|busy/i.test(all);
    const other = 'Elk systeem: een ander programma (SDR#, SDR++, HDSDR, rtl_tcp, dump1090) of een ander tabblad met deze console gebruikt de dongle. Sluit dat en probeer opnieuw.';
    if (busy) steps.push(other);
    if (plat === 'windows') {
      steps.push('Windows: de WinUSB-driver is (nog) niet geïnstalleerd. Download Zadig (zadig.akeo.ie) en start het.');
      steps.push('Zadig: menu Options → List All Devices aanvinken.');
      steps.push('Kies in de lijst "Bulk-In, Interface (Interface 0)" (niet "Interface 1").');
      steps.push('Kies als driver WinUSB en klik Replace Driver (of Install Driver). Steek de dongle daarna opnieuw in en laad deze pagina opnieuw.');
    } else if (plat === 'linux') {
      steps.push('Linux: de kernelmodule dvb_usb_rtl28xxu heeft de dongle geclaimd. Tijdelijk: sudo rmmod dvb_usb_rtl28xxu');
      steps.push('Blijvend: echo "blacklist dvb_usb_rtl28xxu" | sudo tee /etc/modprobe.d/blacklist-rtl.conf');
      steps.push('Toegang zonder root (udev): echo \'SUBSYSTEM=="usb", ATTRS{idVendor}=="0bda", ATTRS{idProduct}=="2838", MODE="0666"\' | sudo tee /etc/udev/rules.d/20-rtlsdr.rules (en idem voor 2832)');
      steps.push('Daarna: sudo udevadm control --reload-rules && sudo udevadm trigger, dongle opnieuw insteken.');
    } else if (plat === 'android') {
      steps.push('Android: gebruik een USB-OTG-adapter (USB-C/micro-USB naar USB-A) en Chrome.');
      steps.push('Bevestig de systeemmelding "Toestaan dat Chrome toegang heeft tot dit USB-apparaat?". Verscheen die niet: dongle opnieuw insteken.');
      steps.push('Sluit andere SDR-apps (zoals de RTL-SDR-driver-app) die de dongle vasthouden.');
    } else if (plat === 'mac') {
      steps.push('macOS: er is geen driver nodig; controleer dat geen ander programma (SDR++, GQRX, CubicSDR, rtl_tcp) de dongle gebruikt.');
      steps.push('Mac met Apple-chip (macOS Sequoia/Sonoma/Ventura): kreeg je de melding "Accessoire toestaan om verbinding te maken?" en koos je Sta niet toe? Steek de dongle opnieuw in en kies Sta toe, of zet dit in Systeeminstellingen → Privacy en beveiliging → Accessoires toestaan om verbinding te maken.');
      steps.push('Gebruik bij een USB-C-Mac een gewone USB-C-naar-USB-A-adapter; een passieve hub zonder voeding kan de dongle te weinig stroom geven.');
    }
    if (!busy) steps.push(other);
    return { kind: busy ? 'busy' : 'access', title: busy ? 'RTL-SDR is bezet' : 'Geen toegang tot de RTL-SDR', text: 'De dongle kon niet worden geopend (' + (name || 'fout') + ': ' + (cmsg || msg) + ').', steps };
  }
  if (plat === 'android') steps.push('Android: controleer de USB-OTG-adapter en de toestemmingsmelding van het systeem.');
  steps.push('Haal de dongle eruit en steek hem opnieuw in; laad de pagina opnieuw.');
  return { kind: 'other', title: 'RTL-SDR-fout', text: (name ? name + ': ' : '') + (cmsg || msg), steps };
}
