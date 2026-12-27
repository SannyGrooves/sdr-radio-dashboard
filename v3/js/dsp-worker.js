'use strict';
/* ===========================================================================
 * dsp-worker.js - the receiver. Both signal sources (SIM and RTL) feed this worker the same way:
 *   { type:'iq', buf:ArrayBuffer (transferred), fmt:'u8'|'f32', rate, center, src:'sim'|'rtl' }
 * Chain per block:
 *   IQ -> (DC removal, RTL) -> channel NCO -> half-band decimators -> noise blanker -> channel FIR
 *      -> demodulator (WFM with 50/75 us de-emphasis, FM, AM, USB/LSB/CW/CW-R, simulated DV)
 *      -> resampler (IQ-derived rate -> AudioContext rate, trimmed by the player's buffer level)
 *      -> AGC, NR, beat cancel (auto notch), manual notch, squelch, volume -> AudioWorklet (MessagePort)
 *   IQ -> scope NCO -> half-band decimators -> 1024-point FFT -> spectrum for the TFT (dBm)
 *   IQ -> 2048-point FFT of the whole IQ window (wide spectrum panel)
 * Messages to the main thread: 'meter' (~15/s), 'spec' (~25/s), 'wide' (~12/s), 'stat', 'fit' (answer to 'fit').
 * ========================================================================= */
importScripts('engine.js', 'scene.js');

const P = {
  f: 100e6, mode: 'wfm', lo: 50, hi: 90000, pitch: 600, agc: 'M', rf: 1, sql: false, sqlDb: 10, vol: 0, mute: false,
  nb: 0, nr: false, nrLevel: 0.5, notch: false, notchHz: 1000, bc: false, deemph: 50, stereo: 'B',
  scMid: 100e6, scSpan: 200e3, avg: 2, audio: false, dv: 'dstar', oor: false, rtlGain: 30, simDb: 0, dcBlock: true
};
let OUT_RATE = 48000, audioPort = null;
let activeSrc = 'sim', visible = true, fillAvg = 0;
const FILL = 0.22;              // seconds of audio to keep in the player
const ST = { inSamples: 0, tIn: 0, rateMeas: 0, ovf: 0, ovfN: 0, blocks: 0, lastCenter: 0, lastRate: 0, src: 'sim', fill: 0.1, under: 0, corr: 1 };

/* ------------------------------------------------------------------ helpers */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function pow2db(p) { return 10 * Math.log10(p + 1e-30); }
function calDb(src) { return src === 'rtl' ? -(P.rtlGain == null ? 30 : P.rtlGain) - 5 : SIM_CAL; }

/* ------------------------------------------------------------------ channel (demodulator) chain */
class Channel {
  constructor() { this.fs = 0; this.key = ''; this.ph = 0; this.res = new Resampler(); this.lmsNR = new Lms(48, 2); this.lmsBC = new Lms(32, 24); this.notchF = new Biquad();
    this.hp = new Biquad(); this.lp1 = new Biquad(); this.lp2 = new Biquad(); this.env = 1e-4; this.hangN = 0; this.gain = 1; this.sqG = 0; this.vg = 0; this.sqOpen = false;
    this.pAcc = 0; this.pN = 0; this.prevR = 1; this.prevI = 0; this.de = 0; this.dcA = 0; this.nbAvg = 1e-12; this.nbHold = 0; this.dvPh = new Float64Array(48); this.dvList = []; this.dvT = 0; }
  configure(fs) {
    const m = P.mode, wide = m === 'wfm';
    const edge = wide ? P.hi : (m === 'am' || m === 'fm' || m === 'dv') ? P.hi : Math.max(Math.abs(P.lo), Math.abs(P.hi));
    const target = Math.max(6000, (wide ? 2.2 : 2.6) * edge);
    let k = 0; while (fs / (1 << (k + 1)) >= target && k < 10) k++;
    const key = fs + '|' + k + '|' + m + '|' + P.lo + '|' + P.hi;
    if (key === this.key) return;
    const rebuildDec = fs !== this.fs || k !== this.k;
    this.key = key; this.fs = fs; this.k = k; this.fch = fs / (1 << k);
    if (rebuildDec) { this.dec = []; for (let i = 0; i < k; i++) this.dec.push(new HalfBand()); }
    // channel filter (complex band-pass in Hz relative to the NCO)
    let f1, f2;
    switch (m) {
      case 'usb': case 'cw': f1 = P.lo; f2 = P.hi; break;
      case 'lsb': case 'cwr': f1 = -P.hi; f2 = -P.lo; break;
      case 'dv': f1 = -6250; f2 = 6250; break;
      default: f1 = -P.hi; f2 = P.hi;
    }
    const bw = f2 - f1, tw = Math.max(wide ? 15000 : 90, 0.12 * bw);
    let L = Math.round(4.3 * this.fch / tw) | 1; L = clamp(L, 15, 255) | 1;
    this.fir = firBandpass(L, f1 / this.fch, f2 / this.fch, 7);
    this.fir.re.reverse(); this.fir.im.reverse();      // stored reversed: y[i] = sum h[L-1-k] x[i+k]
    this.L = L; this.hr = new Float64Array(L - 1); this.hi = new Float64Array(L - 1);
    this.bw = bw;
    this.res.setRates(this.fch, OUT_RATE);
    // audio filters (at the output rate)
    if (m === 'wfm') { this.lp1.set('lp', 15000, 0.54, OUT_RATE); this.lp2.set('lp', 15000, 1.31, OUT_RATE); }
    else if (m === 'fm' || m === 'dv') { this.lp1.set('lp', 3400, 0.707, OUT_RATE); this.lp2.set('lp', 3400, 0.707, OUT_RATE); }
    else { this.lp1.set('lp', Math.min(OUT_RATE * 0.45, Math.max(Math.abs(f1), Math.abs(f2)) + 200), 0.707, OUT_RATE); this.lp2.set('lp', OUT_RATE * 0.45, 0.707, OUT_RATE); }
    this.hp.set('hp', m === 'fm' || m === 'dv' ? 250 : 60, 0.707, OUT_RATE);
    this.notchF.set('notch', P.notchHz, 10, OUT_RATE);
  }
  /* start again with clean filters */
  repair() {
    console.warn('DSP: ongeldig geluid, filters opnieuw gestart (' + this.key + ')');
    this.res = new Resampler(); this.lmsNR = new Lms(48, 2); this.lmsBC = new Lms(32, 24); this.notchF = new Biquad(); this.hp = new Biquad(); this.lp1 = new Biquad(); this.lp2 = new Biquad();
    this.env = 1e-4; this.gain = 1; this.hangN = 0; this.sqG = this.vg = this.de = this.dcA = this.prevI = this.ph = 0; this.prevR = 1; this.nbAvg = 1e-12; this.fs = 0; this.key = '';
  }
  /* NCO frequency for the current mode (Hz, relative to RF) */
  ncoHz() { return P.mode === 'cw' ? P.f - P.pitch : P.mode === 'cwr' ? P.f + P.pitch : P.f; }
  process(re, im, n, center, rate, src, scratch) {
    this.configure(rate);
    const fo = this.ncoHz() - center, inWin = !P.oor && Math.abs(fo) + this.bw / 2 < rate * 0.5;
    // 1. NCO mix
    const w = -TWO_PI * fo / rate, cw = Math.cos(w), sw = Math.sin(w);
    let c = Math.cos(this.ph), s = Math.sin(this.ph);
    const xr = scratch.r1, xi = scratch.i1;
    for (let i = 0; i < n; i++) { const a = re[i], b = im[i]; xr[i] = a * c - b * s; xi[i] = a * s + b * c; const t = c * cw - s * sw; s = c * sw + s * cw; c = t; }
    this.ph = Math.atan2(s, c);
    // 2. decimate
    let m = n, ar = xr, ai = xi, br = scratch.r2, bi = scratch.i2;
    for (const d of this.dec) { m = d.process(ar, ai, m, br, bi); const tr = ar, ti = ai; ar = br; ai = bi; br = tr; bi = ti; }
    // 3. noise blanker (impulses well above the average level are blanked)
    if (P.nb) {
      const thr = P.nb === 2 ? 6 : 14; let avg = this.nbAvg, pm = 0;
      for (let i = 0; i < m; i++) pm += ar[i] * ar[i] + ai[i] * ai[i];
      pm /= Math.max(1, m);
      // (re)seed the running average: at start-up, after a retune or a gain step it may be far off,
      // and an average that is too low would blank every sample forever
      if (!(avg > pm * 0.02 && avg < pm * 50)) avg = pm;
      for (let i = 0; i < m; i++) {
        const p = ar[i] * ar[i] + ai[i] * ai[i], lim = thr * avg;
        if (p > lim) this.nbHold = 4;
        avg += ((p < lim ? p : lim) - avg) * 0.002;          // impulses are clipped, never ignored
        if (this.nbHold > 0) { this.nbHold--; ar[i] = 0; ai[i] = 0; }
      }
      this.nbAvg = avg;
    }
    // 4. channel FIR (complex taps; history kept)
    const L = this.L, H = L - 1, fr = this.fir.re, fi = this.fir.im, real = this.fir.real;
    const wr = scratch.w1, wi = scratch.w2; wr.set(this.hr); wi.set(this.hi);
    for (let i = 0; i < m; i++) { wr[H + i] = ar[i]; wi[H + i] = ai[i]; }
    const yr = scratch.r3, yi = scratch.i3; let pw = 0;
    for (let i = 0; i < m; i++) {
      let sr = 0, si = 0;
      if (real) for (let k = 0; k < L; k++) { const h = fr[k]; sr += h * wr[i + k]; si += h * wi[i + k]; }
      else for (let k = 0; k < L; k++) { const hr = fr[k], hi = fi[k], u = wr[i + k], v = wi[i + k]; sr += hr * u - hi * v; si += hr * v + hi * u; }
      yr[i] = sr; yi[i] = si; pw += sr * sr + si * si;
    }
    for (let i = 0; i < H; i++) { this.hr[i] = wr[m + i]; this.hi[i] = wi[m + i]; }
    if (inWin) { this.pAcc += pw; this.pN += m; } else { this.pAcc += 1e-30 * m; this.pN += m; }
    // 5. demodulate to audio at fch
    const a = scratch.a1, mode = P.mode, fch = this.fch;
    if (!inWin) a.fill(0, 0, m);
    else if (mode === 'usb' || mode === 'lsb' || mode === 'cw' || mode === 'cwr') { for (let i = 0; i < m; i++) a[i] = yr[i]; }
    else if (mode === 'am') { let dc = this.dcA; for (let i = 0; i < m; i++) { const e = Math.sqrt(yr[i] * yr[i] + yi[i] * yi[i]); dc += (e - dc) * 0.0015; a[i] = e - dc; } this.dcA = dc; }
    else {
      const dev = mode === 'wfm' ? 75000 : 4000, k = fch / (TWO_PI * dev);
      let pr = this.prevR, pi = this.prevI;
      for (let i = 0; i < m; i++) { const r = yr[i], q = yi[i]; a[i] = Math.atan2(q * pr - r * pi, r * pr + q * pi) * k; pr = r; pi = q; }
      this.prevR = pr; this.prevI = pi;
      if (mode === 'wfm') { const al = 1 - Math.exp(-1 / (fch * P.deemph * 1e-6)); let de = this.de; for (let i = 0; i < m; i++) { de += (a[i] - de) * al; a[i] = de; } this.de = de; }
    }
    // 6. resample to the output rate (with rate trim from the player buffer)
    this.res.trim(ST.corr);
    const out = scratch.o1, no = this.res.process(a, m, out);
    // 7. audio processing at OUT_RATE
    return this.audio(out, no, src, fch);
  }
  audio(x, n, src, fch) {
    const mode = P.mode, ssbLike = mode === 'usb' || mode === 'lsb' || mode === 'cw' || mode === 'cwr' || mode === 'am';
    const sr = OUT_RATE;
    // squelch decision on the latest channel power vs. the noise reference
    const snr = this.snr == null ? 99 : this.snr;
    if (P.sql) { const thr = P.sqlDb; if (this.sqOpen) { if (snr < thr - 2) this.sqOpen = false; } else if (snr > thr + 1) this.sqOpen = true; } else this.sqOpen = true;
    // simulated DV voice (SIM only)
    let dvOn = false;
    if (mode === 'dv') dvOn = this.dvVoice(x, n, src, snr);
    const atk = 1 - Math.exp(-1 / (sr * 0.003)), dec = 1 - Math.exp(-1 / (sr * ({ F: 0.08, M: 0.35, S: 1.2 }[P.agc] || 0.35)));
    const hangS = Math.floor(sr * ({ F: 0, M: 0.15, S: 0.5 }[P.agc] || 0));
    const gMax = Math.pow(10, (src === 'rtl' ? 95 : 25 + 75 * P.rf) / 20), target = 0.28;
    const vT = P.mute ? 0 : Math.pow(10, P.vol / 20), sqT = this.sqOpen ? 1 : 0;
    const nrMu = 0.004 + 0.03 * P.nrLevel, nrMix = 0.5 + 0.5 * P.nrLevel, fmLike = mode === 'fm' || mode === 'wfm' || mode === 'dv';
    let env = this.env, g = this.gain;
    for (let i = 0; i < n; i++) {
      let y = x[i] + 1e-18;                                                   // idem in the filters during silence
      y = this.lp2.run(this.lp1.run(y));
      if (!ssbLike || mode === 'am') y = this.hp.run(y);
      if (ssbLike && !dvOn) {
        const ax = Math.abs(y);
        if (P.agc === 'OFF') g = gMax * 0.003;
        else {
          if (ax > env) { env += (ax - env) * atk; this.hangN = hangS; }
          else if (this.hangN > 0) this.hangN--; else env += (ax - env) * dec;
          g = Math.min(gMax, target / (env + 1e-12));
        }
        y *= g;
      } else if (fmLike && !dvOn) y *= mode === 'wfm' ? 0.55 : 0.5;
      if (P.nr) { const p = this.lmsNR.run(y, nrMu); y = (1 - nrMix) * y + nrMix * p; }
      if (P.bc) { const p = this.lmsBC.run(y, 0.01); y -= p; }
      if (P.notch) y = this.notchF.run(y);
      this.sqG += (sqT - this.sqG) * 0.004; this.vg += (vT - this.vg) * 0.002;
      if (this.sqG < 1e-7) this.sqG = 0; if (this.vg < 1e-7) this.vg = 0;      // no denormals (very slow) while squelched or muted
      y *= this.sqG * this.vg;
      x[i] = Math.tanh(y * 1.2) * 0.9;
    }
    this.env = env; this.gain = g;
    // one invalid number would stay in the filters forever: silence until a reload
    let sum = env; for (let i = 0; i < n; i++) sum += x[i];
    if (!Number.isFinite(sum)) { x.fill(0, 0, n); this.repair(); }
    return n;
  }
  /* DV is not decoded from the IQ: in SIM the worker knows which fictional DV station is on the channel
     and synthesises its voice when the signal is strong enough. With a real dongle DV stays silent. */
  dvVoice(x, n, src, snr) {
    if (src !== 'sim' || snr < 12) { x.fill(0, 0, n); return true; }
    if (!DV_LIST) DV_LIST = buildScene().filter(s => s.dig);
    let st = null; for (const s of DV_LIST) if (s.dig === P.dv && Math.abs(s.f * 1000 - P.f) < 6250) st = s;
    if (!st) { x.fill(0, 0, n); this.dvLock = 0; return true; }
    this.dvLock = 1;
    const t = Date.now() / 1000, L = Prog.speech(st, t, this.dvList, 30), sr = OUT_RATE;
    x.fill(0, 0, n);
    for (let j = 0; j < L.length; j++) { const w = TWO_PI * L[j].a / sr; let ph = this.dvPh[j]; for (let i = 0; i < n; i++) { x[i] += L[j].A * 0.3 * Math.sin(ph); ph += w; } this.dvPh[j] = ph % TWO_PI; }
    for (let i = 0; i < n; i++) x[i] = Math.round(x[i] * 12) / 12;      // vocoder-like quantisation
    return true;
  }
  takePower() { const p = this.pN ? this.pAcc / this.pN : 1e-30; this.pAcc = 0; this.pN = 0; return p; }
}
let DV_LIST = null;

/* ------------------------------------------------------------------ scope chain (TFT spectrum) */
const SCOPE_N = 1024;
class Scope {
  /* view: { scMid, scSpan } in Hz; the TFT scope follows the settings P */
  constructor(view) { this.view = view || P; this.key = ''; this.ph = 0; this.dec = []; this.ring = new Float64Array(SCOPE_N * 2); this.rp = 0; this.filled = 0;
    this.win = blackmanHarris(SCOPE_N); let s = 0; for (const v of this.win) s += v; this.wsum = s; this.acc = new Float64Array(SCOPE_N); this.accN = 0; this.re = new Float64Array(SCOPE_N); this.im = new Float64Array(SCOPE_N); this.avgP = null; }
  configure(rate) {
    let k = 0; while (rate / (1 << (k + 1)) >= this.view.scSpan / 0.8 && k < 12) k++;
    const key = rate + '|' + k;
    if (key !== this.key) { this.key = key; this.k = k; this.fd = rate / (1 << k); this.dec = []; for (let i = 0; i < k; i++) this.dec.push(new HalfBand()); this.filled = 0; this.avgP = null; }
  }
  process(re, im, n, center, rate, scratch) {
    this.configure(rate);
    const fo = this.view.scMid - center, w = -TWO_PI * fo / rate, cw = Math.cos(w), sw = Math.sin(w);
    let c = Math.cos(this.ph), s = Math.sin(this.ph);
    const xr = scratch.s1, xi = scratch.s2;
    for (let i = 0; i < n; i++) { const a = re[i], b = im[i]; xr[i] = a * c - b * s; xi[i] = a * s + b * c; const t = c * cw - s * sw; s = c * sw + s * cw; c = t; }
    this.ph = Math.atan2(s, c);
    let m = n, ar = xr, ai = xi, br = scratch.s3, bi = scratch.s4;
    for (const d of this.dec) { m = d.process(ar, ai, m, br, bi); const tr = ar, ti = ai; ar = br; ai = bi; br = tr; bi = ti; }
    const ring = this.ring;
    for (let i = 0; i < m; i++) { ring[2 * this.rp] = ar[i]; ring[2 * this.rp + 1] = ai[i]; this.rp = (this.rp + 1) % SCOPE_N; if (++this.filled >= SCOPE_N) { this.frame(); this.filled = SCOPE_N / 2; } }
    this.center = center; this.rate = rate;
  }
  frame() {   // FFT of the last SCOPE_N samples (50 % overlap), accumulate power
    const re = this.re, im = this.im, w = this.win;
    for (let i = 0; i < SCOPE_N; i++) { const j = (this.rp + i) % SCOPE_N; re[i] = this.ring[2 * j] * w[i]; im[i] = this.ring[2 * j + 1] * w[i]; }
    getFFT(SCOPE_N).run(re, im, false);
    for (let k = 0; k < SCOPE_N; k++) this.acc[k] += re[k] * re[k] + im[k] * im[k];
    this.accN++;
  }
  /* -> Float32Array(1024) in dBm over [scMid - span/2, scMid + span/2] */
  take(src) {
    if (!this.accN) return null;
    const N = SCOPE_N, inv = 1 / (this.accN * this.wsum * this.wsum), cal = calDb(src);
    if (!this.avgP) this.avgP = new Float64Array(N);
    const a = 1 / clamp(P.avg, 1, 8);
    for (let k = 0; k < N; k++) { const p = this.acc[k] * inv; this.avgP[k] = this.avgP[k] ? this.avgP[k] + (p - this.avgP[k]) * a : p; this.acc[k] = 0; }
    this.accN = 0;
    const out = new Float32Array(1024), span = P.scSpan, fd = this.fd, half = this.rate * 0.5;
    for (let i = 0; i < 1024; i++) {
      const off = (i + 0.5) / 1024 * span - span / 2, f = P.scMid + off;
      if (Math.abs(f - this.center) > half * (src === 'rtl' ? 0.92 : 1) || P.oor) { out[i] = -200; continue; }
      const b = off / fd * N, b0 = Math.floor(b), fr = b - b0;
      const k0 = (b0 + N) % N, k1 = (b0 + 1 + N) % N;
      out[i] = pow2db(this.avgP[k0] * (1 - fr) + this.avgP[k1] * fr) + cal;
    }
    return out;
  }
}

/* ------------------------------------------------------------------ automatic filter width */
/* Looks at the spectrum around the tuned frequency for FIT_SEC of signal and finds where the signal ends on both sides.
 * span: analysed width; smooth: averaging over neighbouring bins; gap: a hole this wide still belongs to the signal;
 * drop: the edge is this many dB below the strongest part (or just above the noise); near: where the signal must be;
 * skip: leave out the carrier when looking for the strongest part; valley: a dip of 8 dB beyond 'near' is the border
 * with a neighbouring station; core, reach: half the window to find the middle of a station, and how far to look
 * (all in Hz, drop in dB). */
const FIT_SEC = 0.8, FIT_PARTS = 8, FIT_RANK = 3;
const FIT = {
  wfm: { span: 480e3, smooth: 12e3, gap: 15e3, drop: 30, near: 75e3, skip: 0, valley: true, core: 60e3, reach: 120e3 },
  fm: { span: 40e3, smooth: 500, gap: 1500, drop: 25, near: 3500, skip: 0, core: 3000, reach: 13e3 },
  am: { span: 24e3, smooth: 200, gap: 800, drop: 35, near: 2000, skip: 250 },
  ssb: { span: 10e3, smooth: 100, gap: 500, drop: 30, near: 2000, skip: 0 },
  cw: { span: 4e3, smooth: 24, gap: 60, drop: 25, near: 250, skip: 0 }
};
class WidthFit {
  constructor(m) {
    this.id = m.id; this.kind = m.kind; this.side = m.side || 0; this.c = FIT[m.kind]; this.sc = new Scope({ scMid: m.f, scSpan: this.c.span });
    this.parts = []; this.n = 0; this.key = '';
  }
  /* true when ready; the answer is then in this.result */
  process(re, im, n, center, rate, scratch) {
    const key = center + '|' + rate, sc = this.sc;
    if (key !== this.key) { this.key = key; this.n = 0; this.parts = []; sc.key = ''; sc.acc.fill(0); sc.accN = 0; }      // retuned: start again
    sc.process(re, im, n, center, rate, scratch); this.n += n;
    if (sc.accN && this.n >= (this.parts.length + 1) * rate * FIT_SEC / FIT_PARTS) { this.parts.push(this.smooth()); sc.acc.fill(0); sc.accN = 0; }
    if (this.parts.length < FIT_PARTS) return false;
    // per frequency the 3rd highest of 8 short averages: speech pauses and Morse gaps do not make the signal look narrow,
    // and one or two clicks do not hide it
    this.p = new Float64Array(SCOPE_N); for (let i = 0; i < SCOPE_N; i++) this.p[i] = this.parts.map(a => a[i]).sort((a, b) => b - a)[FIT_RANK - 1];
    this.result = this.edges(center, rate); return true;
  }
  /* spectrum with 0 Hz in the middle, averaged over neighbouring bins */
  smooth() {
    const N = SCOPE_N, a = this.sc.acc, inv = 1 / this.sc.accN, r = Math.max(1, Math.round(this.c.smooth / (this.sc.fd / N) / 2)), out = new Float64Array(N);
    for (let i = 0; i < N; i++) { let s = 0; for (let j = -r; j <= r; j++) s += a[(i + j + N + N / 2) % N]; out[i] = s * inv / (2 * r + 1); }
    return out;
  }
  /* { ok, lo, hi }: distance in Hz from the tuned frequency to the lower and the upper edge; mid: 0, or when tuned beside
   * a station: how far away its middle is, so that a scan can go there */
  edges(center, rate) {
    const N = SCOPE_N, c = this.c, bin = this.sc.fd / N, p = this.p, mid = this.sc.view.scMid - center;
    const lim = Math.floor(c.span / 2 / bin), at = k => Math.abs(k) <= lim && Math.abs(mid + k * bin) < rate * 0.46 ? p[N / 2 + k] : 0;
    const all = []; for (let k = -lim; k <= lim; k++) { const v = at(k); if (v > 0) all.push(v); }
    if (all.length < 32) return { ok: false };
    all.sort((a, b) => a - b); const noise = all[Math.floor(all.length * 0.15)];
    let peak = 0, top = 0, kp = 0;                         // top: with the carrier, only to see if there is a signal
    for (let k = -lim; k <= lim; k++) {
      const f = Math.abs(k * bin); if (f > c.near || k * this.side < 0) continue;
      const v = at(k); if (v > top) { top = v; kp = k; } if (f >= c.skip && v > peak) peak = v;
    }
    if (top < noise * 4) return { ok: false };
    const thr = Math.max(noise * 2.5, peak * Math.pow(10, -c.drop / 10)), gap = Math.max(2, Math.round(c.gap / bin));
    const walk = (d, from) => {
      let last = -1, low = Infinity, kLow = 0;
      for (let k = 0; k <= lim && k - Math.max(last, 0) <= gap; k++) {
        const v = at(from + d * k); if (v > thr) last = k;
        if (c.valley && k * bin > c.near) { if (v < low) { low = v; kLow = k; } else if (v > low * 6.3) return Math.min(last, kLow) * bin; }
      }
      return last * bin;
    };
    const lo = walk(-1, 0), hi = walk(1, 0);
    let mid0 = 0;
    if (this.kind === 'cw') mid0 = kp * bin;
    else if (this.kind === 'am') {      // the carrier, if it stands out here and nothing nearby is 20 dB stronger (then it is only a faint spur), otherwise the strongest one nearby
      const around = []; let best = 0, kn = 0;
      for (let k = -lim; k <= lim; k++) { const f = Math.abs(k * bin), v = at(k); if (f <= c.near && Math.abs(k - kp) * bin > 300) around.push(v); if (f <= 7000 && v > best) { best = v; kn = k; } }
      mid0 = (top > 6 * around.sort((a, b) => a - b)[around.length >> 1] && best < 100 * top ? kp : kn) * bin;
    } else if (c.core) {                // FM: where a window as wide as a station holds the most power
      const w = Math.round(c.core / bin), r = Math.round(c.reach / bin); let best = 0, kb = 0, here = 0;
      for (let k = -r; k <= r; k++) { let v = 0; for (let j = -w; j <= w; j++) v += at(k + j); if (v > best) { best = v; kb = k; } if (!k) here = v; }
      if (Math.abs(kb) > 0.25 * r && best > 1.25 * here) mid0 = kb * bin;
    }
    return { ok: (this.side < 0 ? lo : this.side > 0 ? hi : Math.max(lo, hi)) >= 0, lo: Math.max(0, lo), hi: Math.max(0, hi), mid: mid0, snr: pow2db(top / noise) };
  }
}
let fit = null;

/* ------------------------------------------------------------------ one window for the antenna detector */
class Sweep {
  constructor(m) { this.id = m.id; this.center = m.center; this.ms = m.ms; this.n = 0; const N = this.N = m.n; this.max = new Float64Array(N); this.sum = new Float64Array(N); this.re = new Float64Array(N); this.im = new Float64Array(N);
    if (!Sweep.win || Sweep.win.length !== N) { Sweep.win = blackmanHarris(N); Sweep.wsum = Sweep.win.reduce((a, v) => a + v, 0); } this.ovf = 0; this.ovfN = 0; }
  /* average per block, and of all blocks the highest: a short transmission does not drown in the pauses */
  process(re, im, n, rate) {
    const N = this.N, R = this.re, I = this.im, w = Sweep.win, k = Math.floor(n / N); if (!k) return false;
    this.sum.fill(0);
    for (let j = 0; j < k; j++) {
      for (let i = 0; i < N; i++) { R[i] = re[j * N + i] * w[i]; I[i] = im[j * N + i] * w[i]; }
      getFFT(N).run(R, I, false);
      for (let i = 0; i < N; i++) this.sum[i] += R[i] * R[i] + I[i] * I[i];
    }
    const q = 1 / (k * Sweep.wsum * Sweep.wsum); for (let i = 0; i < N; i++) this.max[i] = Math.max(this.max[i], this.sum[i] * q);
    this.n += n; return this.n >= rate * this.ms / 1000;
  }
  result(rate) { const N = this.N; return { type: 'sweep', id: this.id, rate, ovf: this.ovfN ? this.ovf / this.ovfN : 0, p: Float32Array.from(this.max, (_, i) => this.max[(i + N / 2) % N]) }; }
}
let sweep = null, sweeping = false;

/* ------------------------------------------------------------------ wide FFT (whole IQ window) */
const WN = 2048;
const WIDE = { win: blackmanHarris(WN), wsum: 0, acc: new Float64Array(WN), n: 0, re: new Float64Array(WN), im: new Float64Array(WN), skip: 0 };
for (const v of WIDE.win) WIDE.wsum += v;
function wideFrame(re, im, n) {
  if (n < WN) return;
  if (--WIDE.skip > 0) return; WIDE.skip = 3;
  for (let i = 0; i < WN; i++) { WIDE.re[i] = re[i] * WIDE.win[i]; WIDE.im[i] = im[i] * WIDE.win[i]; }
  getFFT(WN).run(WIDE.re, WIDE.im, false);
  for (let k = 0; k < WN; k++) WIDE.acc[k] += WIDE.re[k] * WIDE.re[k] + WIDE.im[k] * WIDE.im[k];
  WIDE.n++;
}
function wideTake(src) {
  if (!WIDE.n) return null;
  const out = new Float32Array(WN), inv = 1 / (WIDE.n * WIDE.wsum * WIDE.wsum), cal = calDb(src);
  for (let k = 0; k < WN; k++) { out[k] = pow2db(WIDE.acc[(k + WN / 2) % WN] * inv) + cal; WIDE.acc[(k + WN / 2) % WN] = 0; }
  WIDE.n = 0;
  return out;
}

/* ------------------------------------------------------------------ main block handler */
const CH = new Channel(), SCOPE = new Scope();
let SCR = null;
function scratch(n) {
  if (SCR && SCR.n >= n) return SCR;
  const z = () => new Float64Array(n + 512);
  SCR = { n, re: z(), im: z(), r1: z(), i1: z(), r2: z(), i2: z(), r3: z(), i3: z(), w1: new Float64Array(n + 1024), w2: new Float64Array(n + 1024), a1: z(), o1: new Float32Array(n + 8192), s1: z(), s2: z(), s3: z(), s4: z() };
  return SCR;
}
let dcR = 0, dcI = 0, lastSpec = 0, lastWide = 0, lastMeter = 0, peakDb = -150, noiseRef = -150;
function onIQ(m) {
  const rate = m.rate, src = m.src || 'sim';
  let n, re, im;
  if (m.fmt === 'u8') {
    const b = new Uint8Array(m.buf); n = b.length >> 1; const s = scratch(n); re = s.re; im = s.im; let ovf = 0;
    for (let i = 0; i < n; i++) { const u = b[2 * i], v = b[2 * i + 1]; if (u < 2 || u > 253 || v < 2 || v > 253) ovf++; re[i] = (u - 127.4) / 128; im[i] = (v - 127.4) / 128; }
    ST.ovf += ovf; ST.ovfN += n;
    if (P.dcBlock) { let r = dcR, q = dcI; for (let i = 0; i < n; i++) { r += (re[i] - r) * 2e-5; q += (im[i] - q) * 2e-5; re[i] -= r; im[i] -= q; } dcR = r; dcI = q; }
  } else {
    const f = new Float32Array(m.buf); n = f.length >> 1; const s = scratch(n); re = s.re; im = s.im;
    const k = src === 'sim' && P.simDb ? Math.pow(10, P.simDb / 20) : 1;   // P.AMP / ATT in simulation
    for (let i = 0; i < n; i++) { re[i] = f[2 * i] * k; im[i] = f[2 * i + 1] * k; }
  }
  if (rate !== ST.lastRate || src !== ST.src) { ST.lastRate = rate; ST.src = src; ST.tIn = 0; }
  ST.lastCenter = m.center;
  if (sweeping) {      // no sound and no pictures now, only what the detector asks for
    if (sweep && m.center === sweep.center) { sweep.ovf += ST.ovf; sweep.ovfN += ST.ovfN; if (sweep.process(re, im, n, rate)) { self.postMessage(sweep.result(rate)); sweep = null; } }
    if (fit && fit.process(re, im, n, m.center, rate, SCR)) { self.postMessage(Object.assign({ type: 'fit', id: fit.id }, fit.result)); fit = null; }
    ST.ovf = ST.ovfN = 0; return;
  }
  const now = performance.now();
  if (!ST.tIn) { ST.tIn = now; ST.inSamples = 0; }
  ST.inSamples += n;
  if (now - ST.tIn > 2000) { ST.rateMeas = ST.inSamples / ((now - ST.tIn) / 1000); ST.tIn = now; ST.inSamples = 0; }
  const s = SCR;
  const na = CH.process(re, im, n, m.center, rate, src, s);
  if (audioPort && P.audio && na > 0) { const out = s.o1.slice(0, na); audioPort.postMessage({ audio: out, stereo: P.stereo }, [out.buffer]); }
  // audio first: when blocks are waiting, leave out the pictures until the backlog is gone
  const late = m.t && performance.timeOrigin + now - m.t > 120;
  if (!late && visible) SCOPE.process(re, im, n, m.center, rate, s);
  if (!late) wideFrame(re, im, n);
  if (!late && fit && fit.process(re, im, n, m.center, rate, s)) { self.postMessage(Object.assign({ type: 'fit', id: fit.id }, fit.result)); fit = null; }
  // outputs
  if (now - lastMeter > 66) {
    lastMeter = now;
    const p = CH.takePower(), cal = calDb(src), dbm = pow2db(p) + cal;
    // noise reference: the median of the wide spectrum scaled to the channel bandwidth
    const snr = dbm - noiseRef; CH.snr = P.oor ? 0 : snr;
    self.postMessage({ type: 'meter', dbm: P.oor ? -150 : dbm, snr: CH.snr, noise: noiseRef, sql: CH.sqOpen, agc: pow2db(CH.gain * CH.gain) / 2,
      ovf: ST.ovfN ? ST.ovf / ST.ovfN : 0, rateMeas: ST.rateMeas, rate, center: m.center, src, fill: ST.fill, under: ST.under, dvLock: CH.dvLock || 0, fch: CH.fch });
    ST.ovf = 0; ST.ovfN = 0;
  }
  if (now - lastSpec > 40) {
    const sp = SCOPE.take(src);
    if (sp) { lastSpec = now; self.postMessage({ type: 'spec', db: sp, mid: P.scMid, span: P.scSpan }, [sp.buffer]); }
  }
  if (now - lastWide > 80) {
    const w = wideTake(src);
    if (w) {
      lastWide = now;
      const sorted = Float32Array.from(w).sort(), med = sorted[WN >> 1];
      // median bin power (dBm per bin) -> noise in the channel bandwidth (Blackman-Harris ENBW 2.0 bins)
      noiseRef = med + 10 * Math.log10(Math.max(1, CH.bw || 2400) / (rate / WN) / 2.0);
      self.postMessage({ type: 'wide', db: w, center: m.center, rate, src }, [w.buffer]);
    }
  }
}

/* ------------------------------------------------------------------ messages */
function rateTrim(d) { ST.fill = d.fill; ST.under = d.under; fillAvg += (d.fill - fillAvg) * 0.2; ST.corr = clamp(1 + (fillAvg - FILL) * 0.05, 0.985, 1.015); }
function handle(m) {
  switch (m.type) {
    case 'iq': if ((m.src || 'sim') !== activeSrc) break; try { onIQ(m); } catch (err) { console.error('dsp', err); self.postMessage({ type: 'error', msg: String(err && err.message || err) }); } break;
    case 'params': Object.assign(P, m.p); CH.notchF.set('notch', P.notchHz, 10, OUT_RATE); break;
    case 'iqPort': m.port.onmessage = ev => { handle(ev.data); m.port.postMessage({ ack: 1 }); }; break;   // IQ from sim-worker.js or usb-worker.js
    case 'fit': fit = m.kind ? new WidthFit(m) : null; break;
    case 'sweep': sweeping = !!m.id; sweep = m.id ? new Sweep(m) : null; if (!m.id) fit = null; ST.tIn = 0; break;
    case 'ping': self.postMessage({ type: 'pong' }); break;
    case 'visible': visible = m.on; break;
    case 'audioPort': audioPort = m.port; OUT_RATE = m.rate; CH.key = ''; CH.res = new Resampler(); SCR = null;
      audioPort.onmessage = ev => { if (ev.data && ev.data.fill != null) rateTrim(ev.data); }; break;
    case 'reset': if (m.src) activeSrc = m.src; SCOPE.key = ''; CH.key = ''; WIDE.acc.fill(0); WIDE.n = 0; dcR = dcI = 0; break;
  }
}
self.onmessage = e => handle(e.data);
self.postMessage({ type: 'boot' });
