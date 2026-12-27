'use strict';
/* ===========================================================================
 * radio.js - the receiver without a screen: settings, tuning, stations and the commands of the CLI.
 * The sound processing is dsp-worker.js of the console, in a thread of its own (thread.js).
 * Frequencies in the state and in the stations are kHz, as in the console; the sources and the DSP get Hz.
 * Events: 'state', 'meter' (m), 'wide' (m), 'audio' (Buffer: 16 bit, mono, AUDIO_RATE)
 * ========================================================================= */
const { EventEmitter } = require('events');
const { Worker } = require('worker_threads');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { RtlTcp, Sim } = require('./sources.js');

const AUDIO_RATE = 32000;      // enough for FM broadcast (15 kHz)
const JS = path.join(__dirname, '../v3/js');
const table = vm.createContext({});
for (const f of ['bands.js', 'presets.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), table, { filename: f });
const { BANDS, PRESETS, autoMode } = vm.runInContext('({ BANDS, PRESETS, autoMode })', table);

const MODES = { usb: 'USB', lsb: 'LSB', cw: 'CW', cwr: 'CW-R', am: 'AM', fm: 'FM', wfm: 'WFM' };
const STEP = { usb: 0.1, lsb: 0.1, cw: 0.01, cwr: 0.01, am: 5, fm: 12.5, wfm: 100 };
const GAINS = [0, 0.9, 1.4, 2.7, 3.7, 7.7, 8.7, 12.5, 14.4, 15.7, 16.6, 19.7, 20.7, 22.9, 25.4, 28, 29.7, 32.8, 33.8, 36.4, 37.2, 38.6, 40.2, 42.1, 43.4, 43.9, 44.5, 48, 49.6];
const RATES = [1024000, 1400000, 1800000, 2048000, 2400000];
const WIDTH = { wide: 0, normal: 1, narrow: 2 };
const F_MIN = 500, F_MAX = 1766000;
/* one FFT-heavy second costs about twice as much at 2 MS/s; a Pi stays cool at 1 MS/s, which is plenty for one station */
const RATE_DEFAULT = /^arm/.test(os.arch()) ? 1024000 : 2048000;

const DEF = {
  f: 100000, mode: 'wfm', fil: 1, lo: 50, hi: 90000, cwW: 500, shift: 0, pitch: 600, step: 0,      // step 0: the usual one
  sql: false, sqlDb: 8, notch: false, notchHz: 1000, nr: false, nrLevel: 0.5, nb: 0, bc: false, agc: 'M', deemph: 50,
  source: 'rtl', rate: RATE_DEFAULT, gain: null, ppm: 0, bias: false, password: ''
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const round = v => Math.round(v * 1000) / 1000;
const fmt = f => f < 30000 ? round(f) + ' kHz' : (f / 1000).toFixed(6).replace(/0{1,3}$/, '') + ' MHz';
const plain = t => String(t ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');      // names come from files: no terminal codes

class CommandError extends Error {}
const no = text => { throw new CommandError(text); };

/* '100.1' = MHz, '7135' = kHz; or with a unit: 7135k, 100.1M, 100100000Hz. -> kHz or NaN */
function parseFreq(t) {
  const m = /^(\d+(?:[.,]\d+)?|[.,]\d+)\s*(k|khz|m|mhz|g|ghz|hz)?$/i.exec(t.trim()); if (!m) return NaN;
  const v = +m[1].replace(',', '.'), u = (m[2] || '').toLowerCase()[0];
  return round(u === 'k' ? v : u === 'm' ? v * 1000 : u === 'g' ? v * 1e6 : u === 'h' ? v / 1000 : v <= F_MAX / 1000 ? v * 1000 : v <= F_MAX ? v : v / 1000);
}
function parseHz(t) { const m = /^(\d+(?:[.,]\d+)?)\s*(k|khz|hz)?$/i.exec(t.trim()); return m ? +m[1].replace(',', '.') * (/^k/i.test(m[2] || '') ? 1000 : 1) : NaN; }

const HELP = `Tuning
  100.1 | 7135 | 100.1M | 7135k   tune (a number alone: MHz, above 1766 kHz)
  + | - | up 5 | down 5           one or more steps
  step 12.5 | step auto           tuning step in kHz
  band | band 20m                 list the bands | go to one
  seek | seek down | seek stop    to the next signal in this band
Receiving
  mode am|fm|wfm|usb|lsb|cw|cwr|auto
  width 12k | wide | normal | narrow | auto      auto measures the signal
  squelch 8 | squelch off         dB above the noise
  gain 28 | gain auto             of the tuner, 0 to 49.6 dB
  nr 8 | nr off                   noise reduction, 1 to 15
  nb 1 | 2 | off                  noise blanker
  notch 1000 | auto | off         remove a whistle (Hz)
  agc fast|medium|slow|off
  deemph 50 | 75                  FM broadcast: 50 Europe, 75 America
Stations
  find volmet                     search 15,000 stations (name, country, frequency)
  go 3                            tune to number 3 of that list
  list                            your stored stations
  recall 3 | save name | delete 3
Dongle
  source rtl | sim | off          sim: simulator without a dongle; off: free the dongle
  ppm 2 | bias on|off | rate 1024 | rate 2048
  status | help`;

class Radio extends EventEmitter {
  constructor(dataDir) {
    super();
    this.dir = dataDir; this.file = path.join(dataDir, 'server-cli.json'); this.stationFile = path.join(dataDir, 'stations.json');
    this.S = { ...DEF, ...this.read(this.file, {}) };
    if (!MODES[this.S.mode] || !Number.isFinite(this.S.f)) Object.assign(this.S, { f: DEF.f, mode: DEF.mode, lo: DEF.lo, hi: DEF.hi });
    if (!(this.S.rate > 225000 && this.S.rate <= 3200000)) this.S.rate = RATE_DEFAULT;
    this.S.bias = false;      // voltage on the antenna cable only when asked for, as in the console
    this.meter = null; this.wide = null; this.found = new Map(); this.calls = new Map(); this.callId = 0; this.listeners_ = 0; this.watchers = 0; this.busyUntil = 0; this.queued = 0; this.dropped = 0; this.seeking = null; this.fit = null;
    this.own = true; this.by = '';      // own: the window follows the station; false: a console (panel) chooses it itself. by: who changed something last
    this.spawnDsp();
    this.timer = setInterval(() => this.watchDsp(), 2000);
    this.setSource(this.S.source);
  }
  read(file, none) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn(file + ': ' + e.message); return none; }
  }
  /* seldom and only after a change: an SD card wears out by writing */
  save(now) {
    clearTimeout(this.saveT);
    const write = () => { this.saveT = 0; try { this.write(this.file, this.S); } catch (e) { console.warn('settings not saved: ' + e.message); } };
    if (now) write(); else this.saveT = setTimeout(write, 5000);
  }
  write(file, v) { fs.writeFileSync(file + '.tmp', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); }

  /* ---------------------------------------------------------------- sound processing */
  spawnDsp() {
    const w = this.dsp = new Worker(path.join(__dirname, 'thread.js'), { workerData: { file: 'dsp-worker.js' } }); this.pong = Date.now(); this.queued = 0;
    w.on('message', m => { if (w === this.dsp) this.onDsp(m); });
    w.on('error', e => { console.error('sound processing', e); if (w === this.dsp) this.spawnDsp(); });
    w.postMessage({ type: 'audioOut', rate: AUDIO_RATE });
    w.postMessage({ type: 'visible', on: false });      // no spectrum for the console's own screen
    if (this.src) w.postMessage({ type: 'reset', src: this.src.kind });
    if (this.src) this.push();
  }
  watchDsp() {
    if (Date.now() - this.pong > 10000) { console.error('sound processing does not answer: started again'); this.dsp.terminate(); this.spawnDsp(); }
    this.dsp.postMessage({ type: 'ping' });
  }
  onDsp(m) {
    switch (m.type) {
      case 'ack': this.queued--; break;
      case 'pong': this.pong = Date.now(); break;
      case 'audio': this.emit('audio', Buffer.from(m.buf)); break;
      case 'meter': m.at = Date.now(); this.meter = m; this.emit('meter', m); break;
      case 'wide': m.at = Date.now(); this.wide = m; this.emit('wide', m); if (this.seeking) this.seekStep(m); break;
      case 'fit': if (this.fit) this.fit(m); break;
      case 'error': console.error('sound processing: ' + m.msg); break;
    }
  }
  /* nobody listens or looks: then the samples are not processed, and the Pi stays cool */
  active() { return this.watchers > 0 || this.listeners_ > 0 || !!this.seeking || Date.now() < this.busyUntil; }
  onIq(src, m) {
    if (src === this.src && src.kind === 'rtl') this.emit('iq', m);
    if (src !== this.src || !this.active()) return;
    if (this.queued > 10) { if (!(this.dropped++ % 500)) console.warn('this computer is too slow for ' + m.rate / 1e6 + ' MS/s: samples dropped'); return; }
    this.queued++; this.dsp.postMessage({ type: 'iq', src: src.kind, t: performance.timeOrigin + performance.now(), ...m }, [m.buf]);
  }
  audience(kind, d) { if (kind === 'audio') { this.listeners_ += d; this.push(); } else this.watchers += d; }

  setSource(kind) {
    const old = this.src; if (old && old.kind === kind) return Promise.resolve();
    this.S.source = kind; this.src = null; this.meter = this.wide = null;
    const stopped = old ? old.stop() : Promise.resolve();
    if (kind !== 'off') {
      const src = this.src = kind === 'sim' ? new Sim(1024000) : new RtlTcp({ rate: this.S.rate, gain: this.S.gain, ppm: this.S.ppm, bias: this.S.bias, direct: false }, this.dir);
      src.on('iq', m => this.onIq(src, m));
      src.on('state', () => { if (src === this.src) this.emit('state'); });
      src.on('open', () => { if (src !== this.src) return; if (src.v4 && src.s.direct) src.set('direct', false); this.push(); this.emit('state'); });
      this.dsp.postMessage({ type: 'reset', src: kind }); this.push();
      stopped.then(() => { if (src === this.src) src.start(); });
    }
    this.changed(); return stopped;
  }
  close() { this.save(true); clearInterval(this.timer); return this.src ? this.src.stop() : Promise.resolve(); }

  /* ---------------------------------------------------------------- tuning */
  bw() { const S = this.S; return ['am', 'fm', 'wfm'].includes(S.mode) ? 2 * S.hi : S.hi - S.lo; }
  /* the centre of the received window: the station is beside it, away from the interference in the middle */
  center(f) {
    const src = this.src, half = 0.45 * src.rate, w = src.kind === 'sim' ? 0 : this.bw() / 2, guard = src.kind === 'sim' ? 0 : w + 4000, d = Math.abs(f - src.center), limit = src.s && src.s.direct ? [0, 28.8e6] : [src.v4 ? 0 : 24e6, F_MAX * 1000];
    if (d >= guard && d + w + 5000 <= half && src.center >= limit[0] && src.center <= limit[1]) return src.center;
    const off = src.kind === 'sim' ? 0 : Math.max(Math.round(src.rate / 8000) * 1000, guard), c = Math.round((f - off) / 1000) * 1000;
    return c < limit[0] ? c + 2 * off : c;
  }
  push() {
    const S = this.S, src = this.src; if (!src) return;
    const f = S.f * 1000;
    if (src.kind === 'rtl' && this.own) {      // below 24 MHz the V3 receives without its tuner; the V4 converts by itself
      const direct = f < 24e6 && !src.v4; if (direct !== src.s.direct) src.set('direct', direct);
    }
    if (!this.seeking && this.own) src.tune(this.center(f));
    if (src.focus) src.focus(f);
    this.dsp.postMessage({ type: 'params', p: {
      f, mode: S.mode, lo: S.lo, hi: S.hi, pitch: S.pitch, agc: S.agc, sql: S.sql, sqlDb: S.sqlDb, vol: 0, nb: S.nb, nr: S.nr, nrLevel: S.nrLevel,
      notch: S.notch, notchHz: S.notchHz, bc: S.bc, deemph: S.deemph, rtlGain: S.gain, audio: this.listeners_ > 0, scMid: f, scSpan: 200e3 } });
  }
  changed() { this.own = true; this.by = ''; this.push(); this.save(); this.emit('state'); }
  filter(fil) {
    const S = this.S; S.fil = fil; S.shift = 0;
    switch (S.mode) {
      case 'usb': case 'lsb': S.lo = 300; S.hi = 300 + [3000, 2400, 1800][fil]; break;
      case 'cw': case 'cwr': this.cw([1200, 500, 250][fil]); break;
      case 'am': S.lo = 50; S.hi = [4500, 3000, 1500][fil]; break;
      case 'fm': S.lo = 100; S.hi = [7500, 6000, 3500][fil]; break;
      default: S.lo = 50; S.hi = [110000, 90000, 75000][fil];
    }
  }
  cw(w) { const S = this.S; S.cwW = w; S.lo = S.pitch - w / 2; S.hi = S.pitch + w / 2; }
  tune(f, mode) {
    if (!(f >= F_MIN && f <= F_MAX)) no('Frequency out of range: 500 kHz to 1766 MHz.');
    this.seekStop(); this.S.f = round(f);
    if (mode && mode !== this.S.mode) { this.S.mode = mode; this.filter(1); }
    this.changed();
  }
  step() { const S = this.S; return S.step || (S.mode === 'am' && S.f > 30000 ? 25 / 3 : STEP[S.mode]); }
  move(n) { const st = this.step(), k = this.S.f / st, on = Math.abs(k - Math.round(k)) < 1e-3; return (on ? Math.round(k) + n : (n > 0 ? Math.floor(k) : Math.ceil(k)) + n) * st; }

  /* ---------------------------------------------------------------- seek: the next signal in the band */
  seek(dir) {
    this.seekStop(); if (!this.src || this.src.state !== 'open') no('No reception: ' + this.reception());
    const S = this.S, band = this.band(), a = band ? band.a : F_MIN, b = band ? band.b : F_MAX, st = S.mode === 'wfm' ? 100 : S.mode === 'fm' ? 6.25 : S.mode === 'am' ? (S.f > 30000 ? 25 / 3 : S.f < 1700 ? 9 : 5) : 1;
    return new Promise(res => {
      const k = { dir, st, a, b, k: Math.round(S.f / st), left: Math.ceil((b - a) / st) + 1, wait: 0, acc: null, n: 0, res, t: setTimeout(() => this.seekStop('Nothing found in 60 seconds.'), 60000) };
      this.seeking = k; this.seekWindow();
    });
  }
  /* put the next channels in the window; the first spectra after that are still from the old one */
  seekWindow() {
    const q = this.seeking, usable = 0.4 * this.src.rate / 1000, f = (q.k + q.dir) * q.st;
    q.next = f > q.b ? q.a : f < q.a ? q.b : f; q.k = Math.round(q.next / q.st);
    if (this.src.kind === 'rtl') { const direct = q.next < 24000 && !this.src.v4; if (direct !== this.src.s.direct) this.src.set('direct', direct); }
    q.center = Math.round(q.next + q.dir * (usable - 2 * q.st)) * 1000; q.acc = null; q.n = 0;
    this.src.tune(q.center); q.from = Date.now() + 100;
  }
  seekStep(m) {
    const q = this.seeking; if (m.center !== q.center || Date.now() < q.from || q.n++ < 1) return;      // the first one can still have a part of the old window
    const N = m.db.length; if (!q.acc) q.acc = new Float64Array(N);
    for (let i = 0; i < N; i++) q.acc[i] += 10 ** (m.db[i] / 10);
    if (q.n < 5) return;
    const bin = m.rate / N, w = Math.max(1, Math.round((this.S.mode === 'wfm' ? 60000 : this.S.mode === 'fm' ? 5000 : 1200) / bin)), noise = Float64Array.from(q.acc).sort()[Math.floor(N * 0.3)];
    const power = k => { const c = Math.round((k * q.st * 1000 - m.center) / bin) + N / 2; let s = 0; for (let i = c - w; i <= c + w; i++) s += q.acc[i] || 0; return s / (2 * w + 1); };
    const last = 0.4 * m.rate / 1000;
    for (let k = q.k; ; k += q.dir) {
      const f = k * q.st;
      if (f < q.a - 1e-6 || f > q.b + 1e-6 || Math.abs(f - m.center / 1000) > last) { q.k = k - q.dir; break; }
      if (q.left-- <= 0) { this.seekStop('No signal found in this band.'); return; }
      const p = power(k), near = Math.max(1, Math.round(w * bin / 1000 / q.st));
      let top = p > 10 * noise; for (let j = -near; top && j <= near; j++) if (j && power(k + j) > p * (j * q.dir < 0 ? 1.001 : 1)) top = false;
      if (top && Math.abs(f - this.S.f) > q.st / 2) { const { res } = q; clearTimeout(q.t); this.seeking = null; this.S.f = round(f); this.changed(); res(this.where()); return; }
    }
    this.seekWindow();
  }
  seekStop(text = 'Seek stopped.') { const q = this.seeking; if (!q) return false; clearTimeout(q.t); this.seeking = null; this.push(); q.res(text); return true; }

  /* ---------------------------------------------------------------- automatic width */
  autoWidth() {
    const S = this.S, m = S.mode; if (!this.src || this.src.state !== 'open') no('No reception: ' + this.reception());
    if (this.fit) no('Already measuring.');
    this.busyUntil = Date.now() + 6000;
    const f = S.f, id = ++this.callId, kind = m === 'cwr' ? 'cw' : m === 'usb' || m === 'lsb' ? 'ssb' : m;
    return new Promise(res => {
      const end = text => { clearTimeout(t); this.fit = null; res(text); }, t = setTimeout(() => end('Measuring failed.'), 5000);
      this.fit = r => {
        if (r.id !== id) return;
        if (S.f !== f || S.mode !== m) return end('Tuned away while measuring.');
        if (!r.ok) return end('No signal to measure; the width is unchanged.');
        const fit = (v, st, a, b) => clamp(Math.round(v / st) * st, a, b), edge = Math.min(Math.max(r.lo, r.hi), 1.5 * Math.min(r.lo, r.hi));      // as in app.js
        if (m === 'wfm') S.hi = fit(edge, 1000, 60000, 110000); else if (m === 'fm') S.hi = fit(edge, 100, 3500, 8000); else if (m === 'am') S.hi = fit(edge, 100, 2000, 6000);
        else if (kind === 'cw') this.cw(fit(2.4 * Math.max(r.lo, r.hi), 10, 150, 800)); else S.hi = S.lo + fit((m === 'usb' ? r.hi : r.lo) - S.lo, 50, 1500, 3400);
        this.changed(); end('Width ' + this.width());
      };
      this.dsp.postMessage({ type: 'fit', id, kind, f: f * 1000, side: m === 'usb' ? 1 : m === 'lsb' ? -1 : 0 });
    });
  }

  /* ---------------------------------------------------------------- a console: it has its own sound processing and window */
  panel(v, by) {
    const S = this.S, src = this.src, num = (x, a, b) => typeof x === 'number' && x >= a && x <= b, keys = Object.keys(v); if (!keys.length) return;
    if (!src || src.kind !== 'rtl') no('The dongle is not in use here.');
    this.seekStop(); this.own = false; this.by = by;
    if (num(v.rate, 225001, 3200000) && (v.rate <= 300000 || v.rate > 900000) && v.rate !== S.rate) { S.rate = Math.round(v.rate); src.set('rate', S.rate); }
    if (v.gain === null || num(v.gain, 0, 50)) { S.gain = v.gain; src.set('gain', v.gain); }
    if (num(v.ppm, -200, 200) && Math.round(v.ppm) !== S.ppm) { S.ppm = Math.round(v.ppm); src.set('ppm', S.ppm); }
    if (typeof v.bias === 'boolean' && v.bias !== S.bias) { S.bias = v.bias; src.set('bias', v.bias); }
    if (typeof v.direct === 'boolean' && v.direct !== src.s.direct) src.set('direct', v.direct);
    if (num(v.f, 10, 3e6) && MODES[v.mode] && num(v.lo, 0, 2e5) && num(v.hi, 1, 2e5)) Object.assign(S, { f: round(v.f), mode: v.mode, lo: v.lo, hi: v.hi, fil: [0, 1, 2].includes(v.fil) ? v.fil : 1, cwW: num(v.cwW, 10, 5000) ? v.cwW : 500, shift: num(v.shift, -5000, 5000) ? v.shift : 0 });
    if (num(v.center, 1e5, 1766e6)) src.tune(Math.round(v.center));
    this.push(); this.save(); this.emit('state');
  }

  /* ---------------------------------------------------------------- texts */
  width() { const b = this.bw(); return b >= 1000 ? round(b / 1000) + ' kHz' : Math.round(b) + ' Hz'; }
  band() { let best = null; for (const b of BANDS) if (this.S.f >= b.a && this.S.f <= b.b && (!best || b.b - b.a < best.b - best.a)) best = b; return best; }
  name() {
    const f = this.S.f, near = this.S.mode === 'wfm' ? 20 : 1, own = this.stations().find(m => m.name && Math.abs(m.f - f) <= near); if (own) return plain(own.name);
    for (const g of PRESETS) for (const c of g.c) if (Math.abs(c[1] - f) <= near) return (g.s ? g.s + ' ' : '') + c[0];
    return '';
  }
  where() { const n = this.name(), b = this.band(); return fmt(this.S.f) + '  ' + MODES[this.S.mode] + '  ' + this.width() + (n ? '  ' + n : b ? '  (' + b.n + ')' : ''); }
  reception() { const s = this.src; return !s ? 'the source is off (source rtl)' : s.state === 'open' ? (s.kind === 'sim' ? 'simulator' : 'RTL-SDR, ' + s.rate / 1e6 + ' MS/s') : s.state === 'opening' ? 'opening the dongle ...' : s.problem || 'the source is off'; }
  state() {
    const S = this.S;
    return { by: this.by, lo: S.lo, hi: S.hi, fil: S.fil, cwW: S.cwW, shift: S.shift, center: this.src ? this.src.center : 0, rate: this.src ? this.src.rate : S.rate, ppm: S.ppm, bias: S.bias, direct: !!(this.src && this.src.s && this.src.s.direct), v4: !!(this.src && this.src.v4),
      tuner: this.src && this.src.v4 ? 'R828D (RTL-SDR Blog V4)' : { 1: 'E4000', 2: 'FC0012', 3: 'FC0013', 4: 'FC2580' }[this.src && this.src.tuner] || 'R820T/R820T2',
      f: S.f, freq: fmt(S.f), mode: S.mode, modeName: MODES[S.mode], width: this.width(), bw: this.bw(), name: this.name(), band: (this.band() || {}).n || '', step: round(this.step()), sql: S.sql ? S.sqlDb : null, gain: S.gain, nr: S.nr ? Math.round(S.nrLevel * 15) : 0,
      source: S.source, open: !!this.src && this.src.state === 'open', reception: this.reception(), seeking: !!this.seeking };
  }
  async status() {
    const S = this.S, since = Date.now(); this.busyUntil = since + 3000;
    while (this.src && this.src.state === 'open' && !(this.meter && this.meter.at > since && this.wide && this.wide.at > since) && Date.now() - since < 1500) await new Promise(r => setTimeout(r, 50));
    const m = this.meter && this.meter.at > since ? this.meter : null;
    return [this.where(), 'Signal     ' + (m ? Math.round(m.dbm) + ' dBm, ' + Math.max(0, Math.round(m.snr)) + ' dB above the noise' + (m.ovf > 0.01 ? ', TOO STRONG: lower the gain' : '') : '-'),
      'Squelch    ' + (S.sql ? S.sqlDb + ' dB' : 'off') + '   Gain ' + (S.gain == null ? 'auto' : S.gain + ' dB') + '   NR ' + (S.nr ? Math.round(S.nrLevel * 15) : 'off') + '   NB ' + (S.nb || 'off') + '   Step ' + round(this.step()) + ' kHz',
      'Source     ' + this.reception(), 'Listening  ' + this.listeners_ + (this.listeners_ === 1 ? ' device' : ' devices')].join('\n');
  }

  /* ---------------------------------------------------------------- stations: the same file as the console */
  stations() {
    let at = 0; try { at = fs.statSync(this.stationFile).mtimeMs; } catch (e) { return []; }
    if (at !== this.stAt) { const l = this.read(this.stationFile, []); this.st = Array.isArray(l) ? l.filter(m => m && Number.isFinite(m.f) && Number.isFinite(m.lo) && Number.isFinite(m.hi) && MODES[m.mode]) : []; this.stAt = at; }
    return this.st;
  }
  library(call, arg) {
    if (!this.lib) {      // only when it is needed: it takes some memory
      const w = this.lib = new Worker(path.join(__dirname, 'thread.js'), { workerData: { file: 'stations-worker.js' } });
      w.on('message', m => { const c = this.calls.get(m.id); this.calls.delete(m.id); if (c) m.error ? c.rej(new Error(m.error)) : c.res(m.ok); });
      w.on('error', e => { this.lib = null; for (const c of this.calls.values()) c.rej(e); this.calls.clear(); });
      this.library('init', PRESETS.flatMap(g => g.c.map(c => ({ f: c[1], n: (g.s ? g.s + ' ' : '') + c[0], m: c[2], mod: '', t0: -1, t1: -1, d: 0, a: 0, b: 0, st: '', lang: '', tgt: '', loc: '', cty: '', adm: '', pw: 0, call: '', rem: c[3], g: g.n })))).catch(e => console.error('stations', e));
    }
    return new Promise((res, rej) => { const id = ++this.callId; this.calls.set(id, { res, rej }); this.lib.postMessage({ id, call, arg }); });
  }
  async find(q, client) {
    if (!q) no('What are you looking for? Example: find volmet');
    const time = Date.now(), query = this.library('query', { q, src: '', lang: '', cty: '', now: false, lo: 0, hi: 0, sort: 'f', desc: false, time }), rows = this.library('rows', { from: 0, n: 30, time });      // sent together: another device can't get in between
    const { count } = await query, list = await rows;
    this.found.delete(client); this.found.set(client, list); if (this.found.size > 50) this.found.delete(this.found.keys().next().value);
    if (!count) return 'Nothing found.';
    return list.map((r, i) => String(i + 1).padStart(3) + '  ' + fmt(r.f).padStart(14) + '  ' + plain([r.n, r.loc, r.cty, r.on === false ? '(not on the air now)' : ''].filter(Boolean).join(', '))).join('\n') + (count > 30 ? '\n... and ' + (count - 30) + ' more; add a word to search closer' : '') + '\nType: go NUMBER';
  }
  pick(list, t, what) { const n = +t; if (!/^\d+$/.test(t) || !list[n - 1]) no(list.length ? 'Give a number from 1 to ' + list.length + '.' : what); return list[n - 1]; }

  /* ---------------------------------------------------------------- commands */
  async command(line, client) {
    line = line.trim().replace(/\s+/g, ' ');
    if (!line) return '';
    const f = parseFreq(line); if (f) { this.tune(f, autoMode(f)); return this.where(); }
    const m = /^([+-])\s?(\d{0,4})$/.exec(line); if (m) return this.command((m[1] === '+' ? 'up ' : 'down ') + (m[2] || 1), client);
    const k = line.indexOf(' '), cmd = (k < 0 ? line : line.slice(0, k)).toLowerCase(), arg = k < 0 ? '' : line.slice(k + 1), low = arg.toLowerCase(), S = this.S;
    const set = (o, text) => { Object.assign(S, o); this.changed(); return typeof text === 'function' ? text() : text; };
    const num = (a, b, text) => { const v = +low.replace(',', '.'); if (low === '' || !(v >= a && v <= b)) no(text); return v; };
    switch (cmd) {
      case 'help': case '?': return HELP;
      case 'status': return this.status();
      case 'tune': case 'f': { const v = parseFreq(arg); if (!v) no('Give a frequency, for example: tune 100.1'); this.tune(v, autoMode(v)); return this.where(); }
      case 'up': case 'down': { const n = arg ? num(1, 9999, 'How many steps? Example: up 5') : 1; this.tune(this.move(Math.round(n) * (cmd === 'up' ? 1 : -1))); return this.where(); }
      case 'step': return low === 'auto' ? set({ step: 0 }, 'Step automatic') : set({ step: num(0.01, 10000, 'Give the step in kHz, for example: step 12.5') }, () => 'Step ' + S.step + ' kHz');
      case 'mode': { const v = low === 'auto' ? autoMode(S.f) : low.replace('-', ''); if (!MODES[v]) no('Modes: am fm wfm usb lsb cw cwr auto'); S.mode = v; this.filter(1); this.changed(); return this.where(); }
      case 'width': {
        if (low === 'auto') return this.autoWidth();
        if (Object.hasOwn(WIDTH, low)) this.filter(WIDTH[low]);
        else {
          const w = parseHz(low); if (!(w > 0)) no('Give a width, for example: width 12k, or: wide, normal, narrow, auto');
          const lim = { am: [1600, 24000], fm: [4000, 24000], wfm: [80000, 260000], cw: [50, 2400], cwr: [50, 2400] }[S.mode] || [200, 5000], v = clamp(w, ...lim);
          if (S.mode === 'cw' || S.mode === 'cwr') this.cw(v); else if (S.mode === 'usb' || S.mode === 'lsb') S.hi = S.lo + v; else S.hi = v / 2;
        }
        this.changed(); return 'Width ' + this.width();
      }
      case 'squelch': case 'sql': return low === 'off' ? set({ sql: false }, 'Squelch off') : set({ sqlDb: num(1, 60, 'Give 1 to 60 dB, or: squelch off'), sql: true }, () => 'Squelch ' + S.sqlDb + ' dB above the noise');
      case 'gain': {
        const v = low === 'auto' ? null : num(0, 50, 'Give 0 to 49.6 dB, or: gain auto'), g = v == null ? null : GAINS.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
        S.gain = g; if (this.src) this.src.set('gain', g); return set({}, 'Gain ' + (g == null ? 'automatic' : g + ' dB'));
      }
      case 'nr': return low === 'off' ? set({ nr: false }, 'Noise reduction off') : set({ nrLevel: num(1, 15, 'Give 1 to 15, or: nr off') / 15, nr: true }, 'Noise reduction ' + low);
      case 'nb': return set({ nb: low === 'off' ? 0 : Math.round(num(1, 2, 'Give 1, 2 or off')) }, 'Noise blanker ' + low);
      case 'notch': return low === 'off' ? set({ notch: false, bc: false }, 'Notch off') : low === 'auto' ? set({ bc: true, notch: false }, 'Automatic notch on') : set({ notchHz: num(100, 5000, 'Give 100 to 5000 Hz, auto or off'), notch: true, bc: false }, 'Notch at ' + low + ' Hz');
      case 'agc': { const v = { fast: 'F', medium: 'M', slow: 'S', off: 'OFF' }[low]; if (!v) no('Give fast, medium, slow or off'); return set({ agc: v }, 'AGC ' + low); }
      case 'deemph': if (low !== '50' && low !== '75') no('Give 50 or 75'); return set({ deemph: +low }, 'De-emphasis ' + low + ' us');
      case 'band': {
        if (!arg) return BANDS.filter(b => b.b <= F_MAX && b.b >= F_MIN).sort((a, b) => a.a - b.a).map(b => b.n.padEnd(12) + fmt(b.a).padStart(14) + ' - ' + fmt(b.b)).join('\n');
        const b = BANDS.find(x => x.n.toLowerCase() === low && x.f <= F_MAX) || BANDS.find(x => x.n.toLowerCase().startsWith(low) && x.f <= F_MAX); if (!b) no('Unknown band. Type band for the list.');
        this.tune(Math.max(b.f, F_MIN), b.m); return b.n + ': ' + this.where();
      }
      case 'seek': if (low === 'stop') return this.seekStop() ? 'Seek stopped.' : 'Not seeking.'; if (low && low !== 'up' && low !== 'down') no('Use: seek, seek down or seek stop'); return this.seek(low === 'down' ? -1 : 1);
      case 'find': return this.find(arg, client);
      case 'go': { const r = this.pick(this.found.get(client) || [], arg, 'Search first, for example: find volmet'), mode = r.m && MODES[r.m] ? r.m : autoMode(r.f); this.tune(r.f, mode); return this.where() + '  ' + plain(r.n); }
      case 'list': { const l = this.stations(); return l.length ? l.map((s, i) => String(i + 1).padStart(3) + '  ' + fmt(s.f).padStart(14) + '  ' + MODES[s.mode].padEnd(4) + '  ' + plain(s.name || (s.auto ? '(autoscan)' : ''))).join('\n') : 'No stations stored yet. Type: save NAME'; }
      case 'recall': { const s = this.pick(this.stations(), arg, 'No stations stored yet.'); this.seekStop(); Object.assign(S, { mode: s.mode, fil: s.fil ?? 1, lo: s.lo, hi: s.hi, cwW: s.cwW || 500, shift: s.shift || 0 }); this.tune(s.f); return this.where(); }
      case 'save': {
        const { f: fr, mode, fil, lo, hi, cwW, shift } = S, l = this.stations().concat({ f: fr, mode, dv: 'dstar', fil, lo, hi, cwW, shift, name: plain(arg).slice(0, 60) || this.name() });
        this.write(this.stationFile, l); this.emit('state'); return 'Stored as number ' + l.length + ': ' + this.where();
      }
      case 'delete': { const l = this.stations(), s = this.pick(l, arg, 'No stations stored yet.'); this.write(this.stationFile, l.filter(x => x !== s)); this.emit('state'); return 'Deleted: ' + fmt(s.f) + ' ' + MODES[s.mode] + ' ' + plain(s.name); }
      case 'source': if (!['rtl', 'sim', 'off'].includes(low)) no('Use: source rtl, source sim or source off'); this.seekStop(); await this.setSource(low); return low === 'off' ? 'Source off; other programs can use the dongle now.' : low === 'sim' ? 'Simulator on.' : 'Opening the dongle ... (type status)';
      case 'ppm': { const v = num(-200, 200, 'Give -200 to 200'); S.ppm = Math.round(v); if (this.src) this.src.set('ppm', S.ppm); return set({}, 'Correction ' + S.ppm + ' ppm'); }
      case 'bias': if (low !== 'on' && low !== 'off') no('Use: bias on (4.5 V on the antenna cable, for an amplifier) or bias off'); S.bias = low === 'on'; if (this.src) this.src.set('bias', S.bias); return set({}, 'Bias tee ' + low);
      case 'rate': { const v = Math.round(num(1000, 2400, 'Rates: 1024 1400 1800 2048 2400 (kS/s)') * 1000); if (!RATES.includes(v)) no('Rates: 1024 1400 1800 2048 2400 (kS/s)'); this.seekStop(); S.rate = v; if (this.src) this.src.set('rate', v); return set({}, 'Sample rate ' + v / 1e6 + ' MS/s'); }
      default: no('Unknown command: ' + plain(cmd) + '. Type help.');
    }
  }
}

module.exports = { Radio, CommandError, AUDIO_RATE };
