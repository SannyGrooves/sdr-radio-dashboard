'use strict';
/* ===========================================================================
 * test/mock-usb.js - a fake navigator.usb with a fake RTL2832U + R820T dongle.
 *
 * For testing the RTL-SDR path without hardware. It is loaded ONLY when the page URL contains
 * ?mock=... (see index.html); normal visits never load it.
 *
 * The fake device answers the vendor control transfers the real driver (js/vendor/webrtlsdr.js)
 * sends: USB/SYS/demodulator registers and I2C to the tuner. It decodes the R820T PLL registers
 * and the RTL2832U resampler/IF registers to know the tuned centre frequency and sample rate,
 * and streams 8-bit unsigned IQ in real time with a few test signals:
 *   100.000 MHz WFM (1 kHz tone)   100.300 MHz WFM (440 Hz)   125.000 MHz AM (400 Hz)
 *   145.500 MHz NFM (800 Hz)       433.920 MHz pulsed carrier   7.290 MHz AM (600 Hz, direct sampling)
 *
 * Options, comma separated:  ?mock=rtl  (normal)
 *   v4          device reports "RTLSDRBlog / Blog V4" with an R828D tuner
 *   e4000       unknown tuner (no R82xx chip id)        cancel   the chooser is cancelled
 *   denied      open() fails: SecurityError Access denied (Windows without WinUSB)
 *   busy        claimInterface() fails: NetworkError (another program uses the dongle)
 *   stall:N     every N-th bulk read returns status 'stall'
 *   babble:N    every N-th bulk read returns status 'babble'
 *   unplug:S    after S seconds: 'disconnect' event and pending reads reject (NotFoundError)
 *   hang:S      after S seconds: bulk reads never finish and no event fires (watchdog test)
 *   slowctl     control transfers never answer (timeout test)
 *   held:S      claimInterface() fails until S seconds after loading (a closing tab still holds the dongle)
 *   wbusy       claimInterface() fails in the USB worker only
 *   noworker    no WebUSB in the worker: tests the fallback on the main thread
 *   paired      act as if the user already allowed the device (getDevices() returns it)
 * ========================================================================= */
(function () {
  const m = /[?&]mock=([^&#]*)/.exec(location.search);
  if (!m) return;
  const OPT = {};
  decodeURIComponent(m[1]).split(',').forEach(s => { const [k, v] = s.split(':'); if (k) OPT[k.trim()] = v === undefined ? true : Number(v); });
  const inWorker = typeof window === 'undefined';      // js/usb-worker.js loads this file too
  if (inWorker && OPT.noworker) { Object.defineProperty(WorkerNavigator.prototype, 'usb', { configurable: true, get() { return undefined; } }); return; }
  const XTAL = 28800000;
  const PAIR_KEY = 'mock-usb-paired';
  const bitrev = b => { let r = 0; for (let i = 0; i < 8; i++) r |= ((b >> i) & 1) << (7 - i); return r; };
  const dex = (name, msg) => new DOMException(msg, name);
  const LNA = [0, 9, 13, 40, 38, 13, 31, 22, 26, 31, 26, 14, 19, 5, 35, 13];
  const MIX = [0, 5, 10, 10, 19, 9, 10, 25, 17, 10, 8, 16, 13, 6, 3, -8];

  /* sine lookup table for cheap signal generation */
  const LUT_N = 4096, LUT = new Float32Array(LUT_N + 1);
  for (let i = 0; i <= LUT_N; i++) LUT[i] = Math.sin(2 * Math.PI * i / LUT_N);
  const sinc = ph => { ph -= Math.floor(ph); return LUT[(ph * LUT_N) | 0]; };   // ph in cycles

  const SIGNALS = [
    { f: 100.000e6, kind: 'wfm', tone: 1000, dev: 60000, amp: 0.30 },
    { f: 100.300e6, kind: 'wfm', tone: 440, dev: 50000, amp: 0.08 },
    { f: 125.000e6, kind: 'am', tone: 400, depth: 0.8, amp: 0.15 },
    { f: 145.500e6, kind: 'nfm', tone: 800, dev: 3000, amp: 0.12 },
    { f: 433.920e6, kind: 'ook', amp: 0.20 },
    { f: 7.290e6, kind: 'am', tone: 600, depth: 0.7, amp: 0.20 }
  ];

  class FakeRtl extends EventTarget {
    constructor() {
      super();
      this.vendorId = 0x0bda; this.productId = 0x2838;
      this.manufacturerName = OPT.v4 ? 'RTLSDRBlog' : 'Realtek';
      this.productName = OPT.v4 ? 'Blog V4' : 'RTL2838UHIDIR';
      this.serialNumber = '00000001';
      this.opened = false; this.configuration = null; this.claimed = false;
      this.configurations = [{ configurationValue: 1, interfaces: [{ interfaceNumber: 0 }, { interfaceNumber: 1 }] }];
      this.tunerAddr = OPT.v4 ? 0x74 : 0x34;
      this.i2c = new Uint8Array(256);      // tuner registers
      this.demod = [new Uint8Array(256), new Uint8Array(256)];
      this.sys = {}; this.usb = {};
      this.gone = false; this.hung = false; this.reads = 0;
      this.t0 = 0; this.nextT = 0; this.chain = Promise.resolve();
      this.ph = SIGNALS.map(() => ({ c: 0, m: 0, n: 0 }));
      this.seed = 12345;
    }
    /* ---------------- standard USBDevice API */
    async open() {
      if (this.gone) throw dex('NotFoundError', 'The device was disconnected.');
      if (OPT.denied) throw dex('SecurityError', 'Access denied.');
      this.opened = true;
    }
    async close() { this.opened = false; await this.releaseInterface(0); this.chain = Promise.resolve(); }      // closing aborts pending reads
    async selectConfiguration(v) { this.configuration = this.configurations[0]; }
    async claimInterface(n) {
      if (OPT.busy) throw dex('NetworkError', 'Unable to claim interface.');
      if (!this.opened) throw dex('InvalidStateError', 'The device must be opened first.');
      if ((OPT.held && performance.now() < OPT.held * 1000) || (OPT.wbusy && inWorker) || !await this._lock()) throw dex('NetworkError', "Failed to execute 'claimInterface' on 'USBDevice': Unable to claim interface.");
      this.claimed = true;
    }
    /* like the real dongle: one owner over all tabs and workers */
    _lock() {
      if (this.unlock) return true;
      return new Promise(res => navigator.locks.request('mock-dongle', { ifAvailable: true }, l => { res(!!l); return l ? new Promise(r => { this.unlock = r; }) : null; }));
    }
    async releaseInterface(n) { this.claimed = false; if (this.unlock) { this.unlock(); this.unlock = null; } }
    async clearHalt(dir, ep) { this.halts = (this.halts || 0) + 1; }
    async reset() { }
    _check() {
      if (this.gone) throw dex('NotFoundError', 'The device was disconnected.');
      if (!this.opened) throw dex('InvalidStateError', 'The device must be opened first.');
    }
    async controlTransferOut(setup, data) {
      this._check();
      if (OPT.slowctl) return new Promise(() => { });
      const b = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer, data.byteOffset || 0, data.byteLength);
      const idx = setup.index, val = setup.value;
      if ((idx & 0xff00) === 0x0600) {                  // I2C write: [reg, values...]
        if (val === this.tunerAddr) for (let i = 1; i < b.length; i++) this.i2c[(b[0] + i - 1) & 0xff] = b[i];
      } else if ((idx & 0xff00) === 0x0100) { this.usb[val] = b; }
      else if ((idx & 0xff00) === 0x0200) { this.sys[val] = b[0]; }
      else if ((val & 0xff) === 0x20) {                 // demodulator write, big-endian
        const page = idx & 0x0f, addr = val >> 8;
        for (let i = 0; i < b.length; i++) this.demod[page & 1][(addr + i) & 0xff] = b[i];
      }
      return { status: 'ok', bytesWritten: b.length };
    }
    async controlTransferIn(setup, len) {
      this._check();
      if (OPT.slowctl) return new Promise(() => { });
      const out = new Uint8Array(len), idx = setup.index, val = setup.value;
      if ((idx & 0xff00) === 0x0600) {                  // I2C read: R82xx always reads from register 0
        if (val === this.tunerAddr && !OPT.e4000) {
          const st = [0x69, 0x00, 0x02 /* bitrev(0x40): PLL locked */, 0x00,
            bitrev((OPT.v4 ? 0x10 : 0x20) | 0x05) /* vco fine tune = power ref, filter cal 5 */];
          for (let i = 0; i < len; i++) out[i] = i < st.length ? st[i] : 0;
        }
      } else if ((idx & 0xff00) === 0x0200) { out[0] = this.sys[val] || 0; }
      return { status: 'ok', data: new DataView(out.buffer) };
    }
    transferIn(ep, len) {
      if (this.gone) return Promise.reject(dex('NotFoundError', 'The device was disconnected.'));
      if (!this.opened) return Promise.reject(dex('InvalidStateError', 'The device must be opened first.'));
      const n = ++this.reads;
      const p = this.chain.then(() => this._read(n, len));
      this.chain = p.catch(() => { });
      return p;
    }
    async _read(n, len) {
      if (this.hung) return new Promise(() => { });
      if (OPT.stall && n % OPT.stall === 0) return { status: 'stall' };
      if (OPT.babble && n % OPT.babble === 0) return { status: 'babble', data: new DataView(new ArrayBuffer(0)) };
      const st = this.state();
      const ns = len >> 1;
      const now = performance.now();
      if (!this.t0 || now - this.nextT > 500) { this.t0 = now; this.nextT = now; }
      this.nextT += ns / st.rate * 1000;
      const wait = this.nextT - now;
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (this.gone) throw dex('NotFoundError', 'The device was disconnected.');
      if (this.hung) return new Promise(() => { });
      return { status: 'ok', data: new DataView(this.gen(ns, st).buffer) };
    }
    /* ---------------- decode what the driver programmed */
    state() {
      const d1 = this.demod[1], d0 = this.demod[0];
      const ratio = (d1[0x9f] * 256 + d1[0xa0]) * 65536 + (d1[0xa1] * 256 + d1[0xa2]);
      const rate = ratio ? XTAL * 4194304 / ratio : 2048000;
      let ifm = ((d1[0x19] & 0x3f) << 16) | (d1[0x1a] << 8) | d1[0x1b];
      if (ifm & 0x200000) ifm -= 0x400000;              // 22-bit two's complement
      const ifFreq = -ifm * XTAL / 4194304;
      const direct = d0[0x06] === 0x90;   // the console uses Q-branch direct sampling
      const r = this.i2c;
      const mixDiv = 2 << ((r[0x10] >> 5) & 7), ni = r[0x14] & 0x3f, si = r[0x14] >> 6;
      const nint = 13 + 4 * ni + si, sdm = (r[0x16] << 8) | r[0x15];
      const lo = 2 * XTAL * (nint + sdm / 65536) / mixDiv;
      const center = direct ? ifFreq : lo - 3570000;
      let gainDb = 30;
      if (r[0x05] & 0x10) { gainDb = 0; for (let i = 1; i <= (r[0x05] & 15); i++) gainDb += LNA[i] / 10; for (let i = 1; i <= (r[0x07] & 15); i++) gainDb += MIX[i] / 10; }
      return { rate, center, direct, gainDb, bias: !!((this.sys[0x3001] || 0) & 1) };
    }
    gen(ns, st) {
      const out = new Uint8Array(ns * 2);
      const g = Math.pow(10, (st.gainDb - 30) / 20);
      const live = [];
      SIGNALS.forEach((s, i) => { const off = s.f - st.center; if (Math.abs(off) < st.rate * 0.5) live.push([s, this.ph[i], off / st.rate]); });
      const noise = 0.02 * Math.max(0.3, g);
      let seed = this.seed;
      const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
      for (let k = 0; k < ns; k++) {
        let I = noise * (rnd() + rnd()), Q = noise * (rnd() + rnd());
        for (const [s, p, fo] of live) {
          let a = s.amp * g, inst = fo;
          if (s.kind === 'am') { p.m += s.tone / st.rate; a *= 1 + s.depth * sinc(p.m); }
          else if (s.kind === 'wfm' || s.kind === 'nfm') { p.m += s.tone / st.rate; inst += s.dev * sinc(p.m) / st.rate; }
          else if (s.kind === 'ook') { p.n += 1 / st.rate; if ((p.n * 4 | 0) % 2) a = 0; }
          p.c += inst; if (p.c > 1e6 || p.c < -1e6) p.c -= Math.trunc(p.c);
          I += a * sinc(p.c + 0.25); Q += a * sinc(p.c);
        }
        const i8 = Math.round(127.5 + 127 * I), q8 = Math.round(127.5 + 127 * Q);
        out[2 * k] = i8 < 0 ? 0 : i8 > 255 ? 255 : i8;
        out[2 * k + 1] = q8 < 0 ? 0 : q8 > 255 ? 255 : q8;
      }
      this.seed = seed;
      for (const [, p] of live) { p.m -= Math.floor(p.m); }
      return out;
    }
  }

  const dev = new FakeRtl();
  const usb = new EventTarget();
  usb.getDevices = async () => (inWorker || OPT.paired || localStorage.getItem(PAIR_KEY)) && !dev.gone ? [dev] : [];
  usb.requestDevice = async opts => {
    if (navigator.userActivation && !navigator.userActivation.isActive)
      throw dex('SecurityError', "Failed to execute 'requestDevice' on 'USB': Must be handling a user gesture to show a permission request.");
    const f = (opts && opts.filters) || [];
    if (!f.some(x => x.vendorId === dev.vendorId && (x.productId == null || x.productId === dev.productId))) throw dex('NotFoundError', 'No device selected.');
    if (OPT.cancel || dev.gone) throw dex('NotFoundError', 'No device selected.');
    localStorage.setItem(PAIR_KEY, '1');
    return dev;
  };
  usb.onconnect = null; usb.ondisconnect = null;
  Object.defineProperty((inWorker ? WorkerNavigator : Navigator).prototype, 'usb', { configurable: true, get() { return usb; } });

  const fire = type => { const e = new Event(type); e.device = dev; usb.dispatchEvent(e); const h = usb['on' + type]; if (typeof h === 'function') h.call(usb, e); };
  /* the page is in charge; the worker's fake device follows */
  const bc = new BroadcastChannel('mock-usb');
  const ACT = { unplug() { dev.gone = true; dev.opened = false; dev.releaseInterface(0); fire('disconnect'); }, hang() { dev.hung = true; }, unhang() { dev.hung = false; }, replug() { dev.gone = false; dev.hung = false; fire('connect'); } };
  if (inWorker) { bc.onmessage = e => ACT[e.data](); return; }
  const act = a => { bc.postMessage(a); ACT[a](); };
  if (OPT.unplug) setTimeout(() => act('unplug'), OPT.unplug * 1000);
  if (OPT.hang) setTimeout(() => act('hang'), OPT.hang * 1000);
  /* re-plug from the console or a test: __mockUsb.replug() */
  window.__mockUsb = { dev, opt: OPT, state: () => dev.state(), unplug: () => act('unplug'), replug: () => act('replug') };
  console.info('[mock-usb] nep-RTL-SDR actief (' + decodeURIComponent(m[1]) + ')');
})();
