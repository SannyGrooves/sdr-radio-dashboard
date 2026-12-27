'use strict';
/* ===========================================================================
 * source-rtl.js - RtlSource: an RTL2832U dongle over WebUSB (SignalSource, see source-sim.js).
 * Tuner/demodulator programming: the vendored webrtlsdr driver (js/vendor/webrtlsdr.js, Apache-2.0),
 * loaded on first use. Bulk reading is done here so we can keep several transferIn() calls in
 * flight and handle 'stall' / 'babble' / unplug ourselves.
 * The app uses RtlUsb (below): RtlSource in usb-worker.js, or on the main thread if that is impossible.
 * Every USB call has a timeout; a failure never leaves a half-open device behind (close()).
 * ========================================================================= */
const RTL_FILTERS = [{ vendorId: 0x0bda, productId: 0x2832 }, { vendorId: 0x0bda, productId: 0x2838 }];
/* R820T/R820T2 gain table (dB) as used by librtlsdr */
const RTL_GAINS = [0.0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7, 16.6, 19.7, 20.7, 22.9, 25.4, 28.0, 29.7, 32.8, 33.8, 36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48.0, 49.6];
/* valid RTL2832U rates: 225-300 kS/s and 0.9-3.2 MS/s */
const RTL_RATES = [250000, 1024000, 1400000, 1800000, 1920000, 2048000, 2400000, 2560000, 2880000, 3200000];
const RTL_RATE_WARN = 2400000;
const RTL_RATE_SAFE = 1024000;
const RTL_CLAIM_WAIT = [400, 800, 1500];     // ms between attempts while the dongle is still held
const RTL_MAX_QUEUE = 8;      // blocks of 32 ms waiting for the DSP
function rtlRateValid(r) { return (r > 225000 && r <= 300000) || (r > 900000 && r <= 3200000); }

class UsbTimeout extends Error { constructor(what, ms) { super(what + ': geen antwoord na ' + ms + ' ms'); this.name = 'TimeoutError'; } }
function withTimeout(p, ms, what) {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new UsbTimeout(what, ms)), ms); })]).finally(() => clearTimeout(t));
}

/* somebody else (or a page that is just closing) holds the USB interface */
function isClaimError(e) { return /claim/i.test(String(e && e.message) + ' ' + String(e && e.cause && (e.cause.message || e.cause))); }

class RtlSource extends Emitter {
  constructor() {
    super();
    this.kind = 'rtl'; this.label = 'RTL';
    this.dev = null; this.rtl = null; this.lib = null; this.state = 'idle';
    this.rate = 2048000; this.center = 100e6; this.pending = null; this.want = null;
    this.gain = null; this.ppm = 0; this.biasTee = false; this.direct = false; this.offsetTune = true;
    this.inflight = 8; this.gen = 0; this.inFlightNow = 0; this.skip = 0; this.fail = 0;
    this.q = Promise.resolve(); this.tunerName = ''; this.v4 = false; this.port = null; this.queued = 0; this.wdAt = 0;
    this.stats = { bytes: 0, t: 0, rate: 0, stalls: 0, babbles: 0, dropped: 0, lastData: 0 };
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
  ctl(fn, ms, what) {
    let real = null;
    const p = this.q.then(() => { real = fn(); return withTimeout(real, ms || 3000, what || 'USB'); });
    // a timed-out call cannot be cancelled: give it time to finish, or its transfers mix with the next call
    this.q = p.catch(e => e instanceof UsbTimeout ? withTimeout(real, 4000, what).catch(() => {}) : undefined);
    return p;
  }
  bufBytes() { return Math.max(16384, Math.round(this.rate * 2 * 0.032 / 512) * 512); }

  async open(device, waits = RTL_CLAIM_WAIT) {
    let stage = 'open';
    this.dev = device; this.state = 'opening'; this.emit('status', 'opening');
    try {
      for (let n = 0; !this.rtl; n++) {
        stage = 'open';
        if (!device.opened) await withTimeout(device.open(), 5000, 'open()');
        stage = 'config';
        if (!device.configuration) await withTimeout(device.selectConfiguration(1), 3000, 'selectConfiguration()');
        else if (n > 1) await withTimeout(device.selectConfiguration(1), 3000, 'selectConfiguration()').catch(e => console.warn('selectConfiguration', e));
        stage = 'lib';
        if (!this.lib) this.lib = await import('./vendor/webrtlsdr.js');
        stage = 'claim';
        try { this.rtl = await withTimeout(this.lib.RTL2832U.open(device), 10000, 'RTL2832U.open()'); }
        catch (e) {      // a reloaded or closing tab needs a moment to let go of the dongle: start again with a fresh handle
          if (!isClaimError(e) || n >= waits.length) throw e;
          console.warn('RTL-SDR bezet, nieuwe poging over ' + waits[n] + ' ms');
          await withTimeout(device.close(), 2000, 'device.close').catch(() => {});
          await new Promise(r => setTimeout(r, waits[n]));
        }
      }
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
  /* IQ blocks go to the DSP worker over this port; every block is acknowledged when it is processed */
  setPort(port) { this.port = port; this.queued = 0; port.onmessage = e => { if (port === this.port && e.data && e.data.ack) this.queued = Math.max(0, this.queued - 1); }; }
  deliver(buf) {
    if (!this.port) return;
    if (this.queued >= RTL_MAX_QUEUE) { this.stats.dropped++; return; }   // the DSP is behind: drop, never pile up memory and delay
    this.queued++;
    this.port.postMessage({ type: 'iq', buf, fmt: 'u8', rate: this.rate, center: this.center, src: 'rtl', t: performance.timeOrigin + performance.now() }, [buf]);
  }
  startLoop() {
    this.running = true; this.recovering = false; this.fail = 0;
    this.stats.lastData = this.stats.t = this.wdAt = performance.now(); this.stats.bytes = 0;
    this.issueAll();
    clearInterval(this.wd); this.wd = setInterval(() => this.watchdog(), 250);
  }
  /* new generation of reads: results of older reads are ignored */
  issueAll() { const gen = ++this.gen; this.skip = 1; for (let i = 0; i < this.inflight; i++) this.issue(gen); }
  issue(gen) {
    if (!this.running || gen !== this.gen || !this.dev) return;
    this.inFlightNow++;
    let p;
    try { p = this.dev.transferIn(1, this.bufBytes()); } catch (e) { this.inFlightNow--; this.onXferError(gen, e); return; }
    p.then(r => { this.inFlightNow--; this.onResult(gen, r); }, e => { this.inFlightNow--; this.onXferError(gen, e); });
  }
  onResult(gen, r) {
    if (gen !== this.gen || !this.running) return;
    if (r.status !== 'ok') {   // 'stall', or 'babble': the device sent more than asked
      if (r.status === 'stall') this.stats.stalls++; else this.stats.babbles++;
      console.warn('RTL-SDR: transferIn ' + r.status);
      this.recover(r.status); return;
    }
    this.fail = 0;
    this.issue(gen);             // queue the next read first
    const d = r.data; if (!d || !d.byteLength) return;
    this.stats.lastData = performance.now(); this.stats.bytes += d.byteLength;
    if (this.skip > 0) { this.skip--; return; }
    this.deliver((d.byteOffset === 0 && d.byteLength === d.buffer.byteLength) ? d.buffer : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
  }
  onXferError(gen, e) {
    if (gen !== this.gen || !this.running) return;
    const msg = String(e && (e.message || e));
    console.warn('RTL-SDR transferIn fout', e);
    if ((e && e.name === 'NotFoundError') || /disconnect|no device|not found/i.test(msg)) { this.lost('unplug'); return; }
    this.recover('error');
  }
  /* one repair for all reads in flight: a stall fails every one of them at the same time */
  recover(kind) {
    if (++this.fail > 8) { this.lost('fail'); return; }
    const gen = ++this.gen;
    const fix = kind === 'stall' ? withTimeout(this.dev.clearHalt('in', 1), 2000, 'clearHalt')
      : kind === 'error' ? new Promise(r => setTimeout(r, 30 * this.fail))
        : this.ctl(() => this.rtl.resetBuffer(), 2000, 'resetBuffer');
    fix.then(() => { if (gen === this.gen && this.running) this.issueAll(); }, e => this.onXferError(gen, e));
  }
  watchdog() {
    if (!this.running) return;
    const now = performance.now(), late = now - this.wdAt; this.wdAt = now;
    if (late > 800) this.stats.lastData = now;     // this thread itself was blocked: that is not the dongle's fault
    if (now - this.stats.lastData > 1500) { this.lost('watchdog'); return; }
    if (now - this.stats.t >= 1000) {
      const s = this.stats;
      s.rate = s.bytes / 2 / ((now - s.t) / 1000); s.bytes = 0; s.t = now;
      this.emit('stats', { rate: s.rate, nominal: this.rate, stalls: s.stalls, babbles: s.babbles, dropped: s.dropped, queued: this.queued });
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
    // already there: the loop below would end before 'this.tuning' is set, and that would block all later tuning
    if (c === this.center) { this.pending = null; return Promise.resolve(); }
    this.tuning = (async () => {
      try {
        while (this.isOpen() && this.want !== this.center) {
          const c2 = this.want;
          await this.ctl(() => this.rtl.setCenterFrequency(c2), 3000, 'setCenterFrequency');
          this.locked = this.rtl.directSampling !== this.lib.DirectSampling.Off || this.rtl.tuner.hasPllLock !== false;      // the driver does not report this as an error
          this.center = c2; this.skip = this.inFlightNow + 1;     // samples already in flight are from the old frequency
          this.emit('tuned', c2);
        }
      } catch (e) { console.error('RTL tune', e); this.want = this.center; this.emit('error', e); }
      finally { this.tuning = null; if (this.want === this.center) this.pending = null; }
    })();
    return this.tuning;
  }
  async setRate(r) {
    if (!rtlRateValid(r)) throw new Error('ongeldige samplerate ' + r);
    if (!this.isOpen()) { this.rate = r; return r; }
    this.rate = await this.ctl(() => this.rtl.setSampleRate(r), 3000, 'setSampleRate'); this.skip = this.inFlightNow + 1;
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

/* ------------------------------------------------------------------ remote control for usb-worker.js */
/* newPort(): makes a MessageChannel to the DSP worker and returns our end */
class RtlUsb extends RtlSource {
  constructor(newPort) { super(); this.newPort = newPort; this.mode = ''; this.w = null; this.calls = new Map(); this.callId = 0; this.wPort = false; }
  get remote() { return this.mode === 'worker'; }
  call(op, args, transfer) {
    return new Promise((res, rej) => { const id = ++this.callId; this.calls.set(id, { res, rej }); this.w.postMessage({ id, op, args: args || [] }, transfer || []); });
  }
  sync(st) { if (st && this.remote) { this.rate = st.rate; this.center = st.center; this.tunerName = st.tunerName; this.v4 = st.v4; this.locked = st.locked; if (st.state !== 'opening') this.state = st.state; } }
  onMsg(m) {
    if (m.log) { LOG.add(m.log, 'USB-worker:', ...m.args); return; }
    if (m.id) {
      const c = this.calls.get(m.id); this.calls.delete(m.id); this.sync(m.st); if (!c) return;
      if (m.err) c.rej(Object.assign(new Error(m.err.message), m.err)); else c.res(m.val);
      return;
    }
    if (!this.remote) return;
    if (m.ev === 'stats' && !this.isOpen()) return;
    this.sync(m.st);
    if (m.ev === 'tuned') { if (this.want === m.arg) this.pending = null; }
    else if (m.ev === 'error') { this.want = this.center; this.pending = null; }
    else if (m.ev === 'lost') { this.state = 'idle'; this.dev = null; this.pending = null; }
    this.emit(m.ev, m.ev === 'error' ? Object.assign(new Error(m.arg.message), m.arg) : m.arg);
  }
  /* can the worker open this device? ('usb' in workers: Chrome / Edge 70+) */
  async probe(device) {
    try {
      if (!this.w) {
        const mock = /[?&]mock=[^&#]*/.exec(location.search);
        this.w = new Worker('js/usb-worker.js' + (mock ? '?' + mock[0].slice(1) : ''));
        this.w.onmessage = e => this.onMsg(e.data);
        this.w.onerror = e => { console.warn('USB worker', e.message); for (const c of this.calls.values()) c.rej(new Error('USB worker: ' + e.message)); this.calls.clear(); };
      }
      const same = (await navigator.usb.getDevices()).filter(d => d.vendorId === device.vendorId && d.productId === device.productId && (d.serialNumber || '') === (device.serialNumber || ''));
      return await withTimeout(this.call('find', [{ vendorId: device.vendorId, productId: device.productId, serial: device.serialNumber || '', nth: Math.max(0, same.indexOf(device)) }]), 4000, 'USB worker');
    } catch (e) { console.warn('USB-worker niet beschikbaar, terugval op de hoofdthread', e); return false; }
  }
  async open(device) {
    this.dev = device; this.state = 'opening';
    this.mode = await this.probe(device) ? 'worker' : 'main';
    if (!this.remote) { if (!this.port) this.setPort(this.newPort()); return super.open(device); }
    if (!this.wPort) { const p = this.newPort(); this.wPort = true; await this.call('port', [p], [p]); }
    const { rate, center, want, gain, ppm, biasTee, direct, offsetTune, inflight } = this;
    try { await this.call('open', [{ rate, center, want, gain, ppm, biasTee, direct, offsetTune, inflight }]); }
    catch (e) {
      this.state = 'idle'; this.dev = null;
      if (!isClaimError(e)) throw e;
      console.warn('USB-worker kan de dongle niet claimen: laatste poging op de hoofdthread', e);
      this.mode = 'main'; if (!this.port) this.setPort(this.newPort());
      return super.open(device, []);
    }
    if (this.want !== this.center) this.tune(this.want == null ? this.center : this.want);
  }
  /* the DSP worker was replaced: give both possible readers a new link */
  reattach() {
    if (this.wPort) { const p = this.newPort(); this.call('port', [p], [p]).catch(e => console.warn('USB worker port', e)); }
    if (this.port) this.setPort(this.newPort());
  }
  async close(quiet) {
    if (!this.remote) return super.close(quiet);
    this.state = 'idle'; this.dev = null; this.pending = null;
    await this.call('close');
  }
  async lost(reason) { return this.remote ? this.call('lost', [reason]) : super.lost(reason); }
  isOpen() { return this.remote ? this.state === 'open' : super.isOpen(); }
  tune(c) {
    if (!this.remote) return super.tune(c);
    this.want = c; this.pending = c;
    return this.isOpen() ? this.call('tune', [c]) : Promise.resolve();
  }
  setInflight(n) { this.inflight = n; if (this.remote) this.call('inflight', [n]); else if (this.isOpen()) this.startLoop(); }
  /* send a setting to the open device; a closed one gets it from the next open() */
  async set(op, v) { if (this.remote && this.isOpen()) return this.call(op, [v]); return super[op](v); }
  async setRate(r) { if (!rtlRateValid(r)) throw new Error('ongeldige samplerate ' + r); return this.set('setRate', r); }
  setGain(g) { this.gain = g; return this.set('setGain', g); }
  setPpm(p) { this.ppm = p | 0; return this.set('setPpm', p); }
  setBiasTee(on) { this.biasTee = !!on; return this.set('setBiasTee', on); }
  setDirect(on) { this.direct = !!on; return this.set('setDirect', on); }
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
const SERVE_URL = 'http://localhost:8765/index.html';
/* every system has a launcher in the v3 folder; it serves v3 itself on 127.0.0.1 */
function serveHint() {
  const cmd = { mac: 'Dubbelklik start-mac.command in de map v3', windows: 'Dubbelklik start-windows.bat in de map v3', linux: 'sh start-linux.sh   (in de map v3)' }[usbPlatform()];
  return { cmd: cmd || 'python3 tools/sdr-server.py   (in de map v3)', url: SERVE_URL };
}
function unsupportedInfo(reason) {
  const sh = serveHint();
  switch (reason) {
    case 'file': return { title: 'Geopend als bestand (file://)', text: 'Workers en WebUSB werken niet vanaf file://. Start de console zo:', cmd: sh.cmd, url: sh.url };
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
    const other = 'Sluit eerst alle andere tabbladen en vensters met deze console (ook van een oudere versie) en andere SDR-programma\'s (SDR#, SDR++, HDSDR, rtl_tcp, dump1090).';
    const again = 'Helpt dat niet: sluit de browser helemaal af' + (plat === 'mac' ? ' (Cmd+Q)' : '') + ', haal de dongle er 10 seconden uit, steek hem terug en open de console in één tabblad.';
    if (busy) steps.push(other, again);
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
      steps.push('macOS: er is geen driver nodig; typ in Terminal sdr-console doctor om te zien welk programma de dongle vasthoudt.');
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
