'use strict';
/* ===========================================================================
 * engine.js - shared signal-processing building blocks and the SIM signal engine.
 * Loaded with importScripts() in sim-worker.js and dsp-worker.js (no DOM here).
 *
 *  - FFT (radix-2, complex, in place)
 *  - window functions, FIR design (low-pass, complex band-pass)
 *  - HalfBand: complex 2:1 decimator
 *  - Resampler: real, arbitrary (and slowly variable) ratio, windowed sinc
 *  - Biquad, Lms (noise reduction / auto notch)
 *  - Prog: synthetic programme material (speech, music, Morse keying)
 *  - SimEngine: synthetic complex IQ for a window of the 10 kHz - 3 GHz "air"
 *    (overlap-add of per-station spectra, one inverse FFT per block)
 * ========================================================================= */
const TWO_PI = 2 * Math.PI;

/* ------------------------------------------------------------------ FFT */
class FFT {
  constructor(n) {
    if (n & (n - 1)) throw new Error('FFT size must be a power of 2');
    this.n = n;
    let bits = 0; while ((1 << bits) < n) bits++;
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } this.rev[i] = r; }
    this.cs = new Float64Array(n / 2); this.sn = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { this.cs[i] = Math.cos(TWO_PI * i / n); this.sn[i] = Math.sin(TWO_PI * i / n); }
  }
  /* in-place; inverse uses e^{+j}; no scaling */
  run(re, im, inverse) {
    const n = this.n, rev = this.rev, cs = this.cs, sn = this.sn, sg = inverse ? 1 : -1;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    if (n < 4) { if (n === 2) { const a = re[0], b = im[0]; re[0] = a + re[1]; im[0] = b + im[1]; re[1] = a - re[1]; im[1] = b - im[1]; } return; }
    // stages 1+2 combined (radix-4 butterflies without multiplications)
    for (let i = 0; i < n; i += 4) {
      const r0 = re[i] + re[i + 1], i0 = im[i] + im[i + 1], r1 = re[i] - re[i + 1], i1 = im[i] - im[i + 1];
      const r2 = re[i + 2] + re[i + 3], i2 = im[i + 2] + im[i + 3], r3 = re[i + 2] - re[i + 3], i3 = im[i + 2] - im[i + 3];
      // twiddle for index 3: -j (forward) / +j (inverse)
      const x3r = sg < 0 ? i3 : -i3, x3i = sg < 0 ? -r3 : r3;
      re[i] = r0 + r2; im[i] = i0 + i2; re[i + 2] = r0 - r2; im[i + 2] = i0 - i2;
      re[i + 1] = r1 + x3r; im[i + 1] = i1 + x3i; re[i + 3] = r1 - x3r; im[i + 3] = i1 - x3i;
    }
    for (let size = 8; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const wr = cs[t], wi = sg * sn[t];
        for (let a = k; a < n; a += size) {
          const b = a + half, br = re[b], bi = im[b];
          const xr = br * wr - bi * wi, xi = br * wi + bi * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}
const FFT_CACHE = new Map();
function getFFT(n) { let f = FFT_CACHE.get(n); if (!f) { f = new FFT(n); FFT_CACHE.set(n, f); } return f; }
function nextPow2(x) { let n = 1; while (n < x) n <<= 1; return n; }

/* ------------------------------------------------------------------ windows / FIR design */
function hannPeriodic(n) { const w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(TWO_PI * i / n); return w; }
function blackmanHarris(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) { const x = TWO_PI * i / (n - 1); w[i] = 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x); }
  return w;
}
function besselI0(x) { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) * (x / (2 * k)); s += t; if (t < 1e-12 * s) break; } return s; }
function kaiserAt(u, beta) { /* u in [-1, 1] */ return u <= -1 || u >= 1 ? 0 : besselI0(beta * Math.sqrt(1 - u * u)) / besselI0(beta); }
function sinc(x) { if (Math.abs(x) < 1e-9) return 1; const p = Math.PI * x; return Math.sin(p) / p; }
/* low-pass, cutoff fc in cycles/sample (0..0.5), odd length, unity DC gain */
function firLowpass(len, fc, beta) {
  const h = new Float64Array(len), m = (len - 1) / 2; let s = 0;
  for (let i = 0; i < len; i++) { const k = i - m; h[i] = 2 * fc * sinc(2 * fc * k) * kaiserAt(k / (m + 1), beta || 7); s += h[i]; }
  for (let i = 0; i < len; i++) h[i] /= s;
  return h;
}
/* complex band-pass from f1 to f2 (cycles/sample, may be negative) */
function firBandpass(len, f1, f2, beta) {
  const lp = firLowpass(len, Math.max(1e-4, (f2 - f1) / 2), beta), fc = (f1 + f2) / 2, m = (len - 1) / 2;
  const re = new Float64Array(len), im = new Float64Array(len);
  for (let i = 0; i < len; i++) { const a = TWO_PI * fc * (i - m); re[i] = lp[i] * Math.cos(a); im[i] = lp[i] * Math.sin(a); }
  return { re, im, real: Math.abs(fc) < 1e-12 };
}

/* ------------------------------------------------------------------ complex half-band decimator (2:1) */
const HB_LEN = 31, HB_TAPS = (() => {
  const t = [], m = (HB_LEN - 1) / 2;
  for (let k = 1; k <= m; k += 2) t.push(0.5 * sinc(k / 2) * kaiserAt(k / (m + 1), 7.5));
  let s = 0.5; for (const v of t) s += 2 * v; return t.map(v => v / s).concat([0.5 / s]);   // last entry = centre tap
})();
class HalfBand {
  constructor() { this.H = HB_LEN - 1; this.hr = new Float64Array(this.H); this.hi = new Float64Array(this.H); this.wr = new Float64Array(0); this.wi = this.wr; this.phase = 0; }
  reset() { this.hr.fill(0); this.hi.fill(0); this.phase = 0; }
  /* returns number of outputs written to yr/yi */
  process(xr, xi, n, yr, yi) {
    const H = this.H, L = H + n;
    if (this.wr.length < L) { this.wr = new Float64Array(L * 2); this.wi = new Float64Array(L * 2); }
    const wr = this.wr, wi = this.wi, T = HB_TAPS, nt = T.length - 1, c0 = T[nt], half = H / 2;
    wr.set(this.hr, 0); wi.set(this.hi, 0);
    for (let i = 0; i < n; i++) { wr[H + i] = xr[i]; wi[H + i] = xi[i]; }
    // Count the outputs, do not write this as 'for (i = phase; i < n; i += 2)': on Apple silicon Chrome 159 often
    // never left that loop once it had optimised it (not with --no-maglev or --no-turbofan), and all sound stopped.
    const no = (n - this.phase + 1) >> 1, i0 = this.phase; let m = 0;
    for (let q = 0; q < no; q++) {
      const i = i0 + 2 * q;
      const c = i + half;                                   // centre of the window that ends at input i
      let sr = c0 * wr[c], si = c0 * wi[c];
      for (let j = 0, k = 1; j < nt; j++, k += 2) { const t = T[j]; sr += t * (wr[c - k] + wr[c + k]); si += t * (wi[c - k] + wi[c + k]); }
      yr[m] = sr; yi[m] = si; m++;
    }
    this.phase = (this.phase + n) & 1;
    for (let i = 0; i < H; i++) { this.hr[i] = wr[n + i]; this.hi[i] = wi[n + i]; }
    return m;
  }
}

/* ------------------------------------------------------------------ resampler (real signal) */
/* polyphase windowed-sinc; kernel cut-off follows min(fin, fout); 'trim' changes the ratio slightly (rate control) */
class Resampler {
  constructor() { this.fin = 0; this.fout = 0; this.buf = new Float64Array(4096); this.len = 0; this.t = 0; this.half = 8; this.K = null; this.P = 512; this.started = false; }
  setRates(fin, fout) {
    if (fin === this.fin && fout === this.fout) return;
    this.fin = fin; this.fout = fout; this.step = fin / fout;
    this.reset();            // the samples kept so far have the old rate, and too few of them for a longer kernel
    const cut = Math.min(1, fout / fin) * 0.92, Z = 8, half = Math.ceil(Z / cut), T = 2 * half, P = this.P;
    if (this.K && half === this.half && Math.abs(cut - this.cut) < 1e-9) return;
    this.cut = cut; this.half = half; this.T = T;
    const K = new Float64Array((P + 1) * T);
    for (let p = 0; p <= P; p++) {
      const fr = p / P;
      for (let j = 0; j < T; j++) { const d = fr - (j - half + 1); K[p * T + j] = cut * sinc(cut * d) * kaiserAt(d / (half + 0.5), 8); }
    }
    this.K = K;
  }
  trim(fac) { this.step = this.fin / this.fout * fac; }
  reset() { this.len = 0; this.t = 0; this.started = false; }
  process(x, n, out) {
    const half = this.half, T = this.T, K = this.K, P = this.P;
    if (this.len + n > this.buf.length) { const b = new Float64Array((this.len + n) * 2); b.set(this.buf.subarray(0, this.len)); this.buf = b; }
    const buf = this.buf; for (let i = 0; i < n; i++) buf[this.len + i] = x[i]; this.len += n;
    if (!this.started) { this.t = half; this.started = true; }
    const step = this.step, lim = this.len - half - 1, cap = out.length;
    let t = this.t, m = 0;
    while (t < lim && m < cap) {
      const it = Math.floor(t), p = Math.round((t - it) * P), base = it - half + 1, kb = p * T; let s = 0;
      for (let j = 0; j < T; j++) s += buf[base + j] * K[kb + j];
      out[m++] = s; t += step;
    }
    const keep = Math.floor(t) - half;
    if (keep > 0) { buf.copyWithin(0, keep, this.len); this.len -= keep; t -= keep; }
    this.t = t;
    return m;
  }
}

/* ------------------------------------------------------------------ biquad / LMS */
class Biquad {
  constructor() { this.z1 = 0; this.z2 = 0; this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; }
  set(type, f0, Q, sr, dB) {
    const w = TWO_PI * Math.min(f0, sr * 0.45) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Q), A = Math.pow(10, (dB || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'hp': b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'notch': b0 = 1; b1 = -2 * c; b2 = 1; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'peak': b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; break;
      default: b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this;
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
/* NLMS linear predictor; returns the prediction of x from its delayed past */
class Lms {
  constructor(L, D) { this.L = L; this.D = D; this.M = L + D + 2; this.w = new Float64Array(L); this.buf = new Float64Array(2 * this.M); this.pos = 0; }
  run(x, mu) {
    const { L, D, M, w, buf } = this; buf[this.pos] = x; buf[this.pos + M] = x;
    const base = this.pos + M - D; let y = 0, pw = 1e-9;
    for (let k = 0; k < L; k++) { const u = buf[base - k]; y += w[k] * u; pw += u * u; }
    const g = mu * (x - y) / pw;
    for (let k = 0; k < L; k++) w[k] += g * buf[base - k];
    this.pos = (this.pos + 1) % M;
    return y;
  }
}

/* ------------------------------------------------------------------ programme material */
const Prog = {
  h(a, b) { let x = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; return (x >>> 0) / 4294967296; },
  /* speech-like: harmonics of a gliding f0 through formants; null = pause. out: array of {a: Hz, A} (reused) */
  speech(st, t, out, maxN) {
    out.length = 0; const seed = st.seed | 0, turn = st.turn || 11;
    if (this.h(seed, 7000 + Math.floor(t / turn)) > (st.duty == null ? 0.6 : st.duty)) return out;
    const seg = Math.floor(t / 0.17), tau = t / 0.17 - seg;
    if (this.h(seed, seg) < 0.16) return out;
    const env = Math.pow(Math.sin(Math.PI * tau), 0.7); if (env < 0.02) return out;
    const f0 = (st.f0 || 120) * (1 + 0.12 * Math.sin(t * 2.1 + seed) + 0.05 * Math.sin(t * 7.3 + seed));
    const v = Math.floor(this.h(seed, seg + 99999) * 5);
    const F = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410]][v];
    let sum = 0;
    for (let k = 1; k * f0 < 3300 && out.length < (maxN || 40); k++) {
      const a = k * f0; let g = 0;
      for (let i = 0; i < 3; i++) { const d = (a - F[i]) / (80 + i * 60); g += (i === 0 ? 1 : 0.6 / i) / (1 + d * d); }
      g /= (1 + 0.12 * k); out.push({ a, A: g }); sum += g * g / 2;
    }
    const sc = Math.sqrt(env / sum); for (const o of out) o.A *= sc;
    return out;
  },
  music(st, t, out, maxN) {
    out.length = 0; const seed = st.seed | 0, beat = 0.5;
    const bi = Math.floor(t / beat), tau = t / beat - bi, chord = Math.floor(t / 4);
    const root = [0, 5, 7, 3, 10, 8][Math.floor(this.h(seed, chord) * 6)] + (st.key || 0);
    const third = this.h(seed, chord + 5) < 0.5 ? 3 : 4;
    const mel = [0, 2, 4, 7, 9, 12][Math.floor(this.h(seed, bi + 31337) * 6)] + root + 12;
    let sum = 0; const lim = maxN || 40;
    const add = (n, base, amp, nh) => { const f1 = base * Math.pow(2, n / 12); for (let hh = 1; hh <= nh && out.length < lim; hh++) { const a = f1 * hh; if (a > 4200) break; const A = amp / hh; out.push({ a, A }); sum += A * A / 2; } };
    add(mel, 220, 1.2 * Math.exp(-4 * tau), 5);
    add(root, 55, 0.9 * (1 - 0.6 * tau), 3);
    for (const n of [root, root + third, root + 7, root + 12]) add(n, 110, 0.5, 4);
    const sc = Math.sqrt(1 / sum); for (const o of out) o.A *= sc;
    return out;
  },
  keyed(st, t) {
    const pat = st.pat; if (!pat) return 0;
    const u = (((t + st.off) % st.plen) + st.plen) % st.plen;
    let lo = 0, hi = pat.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pat[m] <= u) lo = m; else hi = m - 1; }
    if (lo & 1) return 0;
    const r = 0.005, x = Math.max(0, Math.min(1, (u - pat[lo]) / r, (pat[lo + 1] - u) / r));
    return 0.5 - 0.5 * Math.cos(Math.PI * x);
  },
  qsb(st, t) { return 6 * Math.sin(TWO_PI * t / st.q1 + st.ph1) + 2.5 * Math.sin(TWO_PI * t / st.q2 + st.ph2); },
  /* external noise density in dBm/Hz (man-made noise falls with frequency) */
  noiseDbmHz(fHz) { const fm = Math.max(0.01, fHz / 1e6); return -120 - 12 * Math.log10(1 + fm); }
};

/* fast gaussian numbers from a table */
const GAUSS = (() => {
  const n = 1 << 16, g = new Float64Array(n); let s = 12345;
  const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s + 0.5) / 4294967296; };
  for (let i = 0; i < n; i += 2) { const a = Math.sqrt(-2 * Math.log(r())), b = TWO_PI * r(); g[i] = a * Math.cos(b); g[i + 1] = a * Math.sin(b); }
  return g;
})();
let gaussPos = 0;
function gauss() { gaussPos = (gaussPos + 1 + ((Math.random() * 7) | 0)) & 0xffff; return GAUSS[gaussPos]; }

/* sin/cos lookup for FM synthesis */
const SC_N = 4096, SC_TAB = (() => { const t = new Float64Array(SC_N + 1); for (let i = 0; i <= SC_N; i++) t[i] = Math.sin(TWO_PI * i / SC_N); return t; })();

/* ===========================================================================
 * SIM signal engine
 * The window [center - Fs/2, center + Fs/2] is synthesised block by block. Every block
 * is a segment of N = Fs/250 samples (bin spacing 250 Hz), hop B = N/2:
 *   - each station produces its complex baseband at a low rate (32 kHz narrow, 256 kHz WFM),
 *     the segment is Hann windowed, FFT'd and added into the big spectrum at its offset;
 *   - band noise / data signals are added as random spectra;
 *   - one inverse FFT, overlap-add with the previous segment (Hann at 50 % sums to 1).
 * dBFS scale: |x|^2 = 10^((dBm + 20) / 10), so dBm = dBFS - 20 (SIM_CAL).
 * ========================================================================= */
const SIM_CAL = -20;
const SIM_RATES = [256000, 1024000, 2048000];
function dbmToPow(dbm) { return Math.pow(10, (dbm - SIM_CAL) / 10); }

class SimEngine {
  constructor(scene, epoch) {
    this.scene = scene.slice().sort((a, b) => a.f - b.f);
    this.sf = this.scene.map(s => s.f * 1000);
    this.epoch = epoch || 0;
    this.count = 0;                    // samples produced
    this.focus = 0;                    // tuned frequency (Hz): full programme detail near it
    this.st = new Map();               // station id -> synth state
    this.tmp = [];
    this.configure(1024000, 100e6);
  }
  configure(rate, center) {
    const N = nextPow2(Math.round(rate / 250));
    this.rate = rate; this.N = N; this.B = N / 2; this.bin = rate / N;
    this.Xr = new Float64Array(N); this.Xi = new Float64Array(N);
    this.tailR = new Float64Array(this.B); this.tailI = new Float64Array(this.B);
    this.fft = getFFT(N);
    this.st.clear();
    this.setCenter(center);
  }
  setCenter(c) { this.center = c; this.active = null; }
  lb(f) { let lo = 0, hi = this.sf.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.sf[m] < f) lo = m + 1; else hi = m; } return lo; }
  activeList() {
    if (this.active) return this.active;
    const half = this.rate / 2, a = this.center - half - 2e6, b = this.center + half + 2e6, list = [];
    for (let i = this.lb(a); i < this.scene.length && this.sf[i] < b; i++) {
      const s = this.scene[i], bw = (s.bw || 20) * 1000;
      if (this.sf[i] + bw / 2 < this.center - half || this.sf[i] - bw / 2 > this.center + half) continue;
      list.push(s);
    }
    const keep = new Set(list.map(s => s.id));
    for (const id of this.st.keys()) if (!keep.has(id)) this.st.delete(id);
    this.active = list; return list;
  }
  state(s) {
    let o = this.st.get(s.id);
    if (!o) {
      const wide = s.type === 'fm' && s.wide && !s.silent, data = s.silent;
      const Nl = data ? 0 : wide ? Math.min(this.N, 1024) : Math.min(this.N, 128);
      o = { s, kind: data ? 'data' : wide ? 'wfm' : 'nb', Nl, Rl: Nl * this.bin, zr: new Float64Array(Nl), zi: new Float64Array(Nl),
        wr: new Float64Array(Nl), wi: new Float64Array(Nl), win: Nl ? hannPeriodic(Nl) : null, fresh: true, theta: 0,
        oc: new Float64Array(48), os: new Float64Array(48), oa: new Float64Array(48), fmPh: 0, audio: new Float64Array(Nl ? Math.max(8, Nl / 16) : 0), pilot: 0 };
      for (let i = 0; i < 48; i++) { const p = Prog.h(s.seed, i) * TWO_PI; o.oc[i] = Math.cos(p); o.os[i] = Math.sin(p); }
      this.st.set(s.id, o);
    }
    return o;
  }
  /* harmonic oscillator bank (rotators) -> n samples at rate R into re (and im if analytic) */
  osc(o, list, n, R, re, im, sb, gain) {
    const J = Math.min(list.length, 48);
    for (let j = 0; j < J; j++) {
      const w = TWO_PI * list[j].a / R, cw = Math.cos(w), sw = sb * Math.sin(w), a1 = list[j].A * gain, a0 = o.oa[j], da = (a1 - a0) / n;
      let c = o.oc[j], s = o.os[j], a = a0;
      if (im) for (let i = 0; i < n; i++) { re[i] += a * c; im[i] += a * s; const t = c * cw - s * sw; s = c * sw + s * cw; c = t; a += da; }
      else for (let i = 0; i < n; i++) { re[i] += a * s; const t = c * cw - s * sw; s = c * sw + s * cw; c = t; a += da; }
      const g = 1 / Math.sqrt(c * c + s * s); o.oc[j] = c * g; o.os[j] = s * g; o.oa[j] = a1;
    }
    for (let j = J; j < 48; j++) o.oa[j] = 0;
  }
  /* fill n low-rate baseband samples starting at time t into zr/zi at offset off */
  genNarrow(o, t, n, off) {
    const s = o.s, R = o.Rl, zr = o.zr, zi = o.zi, near = Math.abs(s.f * 1000 - this.focus) < 30000, maxN = near ? 40 : 5;
    for (let i = 0; i < n; i++) { zr[off + i] = 0; zi[off + i] = 0; }
    const tm = t + n / R / 2, A = Math.sqrt(dbmToPow(s.p + Prog.qsb(s, tm))), L = this.tmp;
    const R1 = zr.subarray(off, off + n), I1 = zi.subarray(off, off + n);
    switch (s.type) {
      case 'carrier': for (let i = 0; i < n; i++) zr[off + i] = A; break;
      case 'cw': for (let i = 0; i < n; i++) zr[off + i] = A * Prog.keyed(s, t + i / R); break;
      case 'am': {
        const prog = s.prog === 'music' ? Prog.music(s, tm, L, maxN) : Prog.speech(s, tm, L, maxN);
        this.osc(o, prog, n, R, R1, null, 1, 0.4);
        for (let i = 0; i < n; i++) { zr[off + i] = A * (1 + zr[off + i]); }
        break;
      }
      case 'ssb': {
        Prog.speech(s, tm, L, maxN);
        this.osc(o, L, n, R, R1, I1, s.sb, A * 0.7);
        break;
      }
      case 'ft8': {
        const slot = Math.floor(tm / 15), u = tm - slot * 15;
        if ((slot & 1) === s.slot && u > 0.5 && u < 13.14) {
          const si = Math.floor((u - 0.5) / 0.16), tone = Math.floor(Prog.h(s.seed + slot * 31, si) * 8);
          const w = TWO_PI * (s.base + tone * 6.25) / R; let ph = o.fmPh;
          for (let i = 0; i < n; i++) { zr[off + i] = A * Math.cos(ph); zi[off + i] = A * Math.sin(ph); ph += w; }
          o.fmPh = ph % TWO_PI;
        }
        break;
      }
      case 'fm': {
        // narrow FM (voice, 2.5 kHz deviation at 12.5 kHz spacing, 5 kHz otherwise) or 4FSK digital voice
        const dev = s.dig ? 0 : (s.f % 25 === 12.5 || s.f % 12.5 > 0 ? 2500 : 4000);
        const a = o.audio.length >= n ? o.audio : (o.audio = new Float64Array(n)); a.fill(0, 0, n);
        if (s.dig) {
          const talk = Prog.speech(s, tm, L, 4).length > 0 || Prog.h(s.seed, Math.floor(tm / 9)) < 0.5;
          if (!talk) break;
          const sr = 4800; let ph = o.fmPh;
          for (let i = 0; i < n; i++) { const sym = Math.floor((t + i / R) * sr), v = Math.floor(Prog.h(s.seed, sym) * 4); const fdev = [-1800, -600, 600, 1800][v]; ph += TWO_PI * fdev / R; zr[off + i] = A * Math.cos(ph); zi[off + i] = A * Math.sin(ph); }
          o.fmPh = ph % TWO_PI;
          break;
        }
        const prog = s.prog === 'music' ? Prog.music(s, tm, L, maxN) : Prog.speech(s, tm, L, maxN);
        this.osc(o, prog, n, R, a, null, 1, 1);
        let ph = o.fmPh; const k = TWO_PI * dev / R;
        for (let i = 0; i < n; i++) { ph += k * a[i]; zr[off + i] = A * Math.cos(ph); zi[off + i] = A * Math.sin(ph); }
        o.fmPh = ph % TWO_PI;
        break;
      }
    }
  }
  /* wide FM broadcast at 256 kHz: mono programme (75 kHz deviation) + 19 kHz pilot */
  genWfm(o, t, n, off) {
    const s = o.s, R = o.Rl, zr = o.zr, zi = o.zi, near = Math.abs(s.f * 1000 - this.focus) < 150000;
    const tm = t + n / R / 2, A = Math.sqrt(dbmToPow(s.p + Prog.qsb(s, tm) * 0.3)), L = this.tmp;
    const up = 8, na = Math.ceil(n / up) + 1, a = o.audio.length >= na ? o.audio : (o.audio = new Float64Array(na)); a.fill(0, 0, na);
    const prog = s.prog === 'music' ? Prog.music(s, tm, L, near ? 40 : 4) : Prog.speech(s, tm, L, near ? 40 : 4);
    if (o.lastA === undefined) o.lastA = 0;
    this.osc(o, prog, na - 1, R / up, a.subarray(1), null, 1, 0.9);
    a[0] = o.lastA; o.lastA = a[na - 1];
    let ph = o.fmPh, pp = o.pilot; const k = TWO_PI * 75000 / R, kp = TWO_PI * 19000 / R;
    for (let i = 0; i < n; i++) {
      const x = i / up, i0 = x | 0, m = a[i0] + (a[i0 + 1] - a[i0]) * (x - i0);
      ph += k * (0.9 * m + 0.1 * Math.sin(pp)); pp += kp;
      let p = ph % TWO_PI; if (p < 0) p += TWO_PI;
      const q = p / TWO_PI * SC_N, qi = q | 0, fq = q - qi, sv = SC_TAB[qi] + (SC_TAB[qi + 1] - SC_TAB[qi]) * fq;
      let q2 = q + SC_N / 4; if (q2 >= SC_N) q2 -= SC_N; const q2i = q2 | 0, cv = SC_TAB[q2i] + (SC_TAB[q2i + 1] - SC_TAB[q2i]) * (q2 - q2i);
      zr[off + i] = A * cv; zi[off + i] = A * sv;
    }
    o.fmPh = ph % TWO_PI; o.pilot = pp % TWO_PI;
  }
  /* produce one block (B complex samples) -> Float32Array interleaved I/Q */
  block(out) {
    const N = this.N, B = this.B, Xr = this.Xr, Xi = this.Xi, rate = this.rate, bin = this.bin;
    const t0 = this.epoch + this.count / rate;          // segment start
    Xr.fill(0); Xi.fill(0);
    // band noise: white complex noise, variance per output sample = dens * Fs (sum of two segments)
    const dens = (Math.pow(10, Prog.noiseDbmHz(this.center) / 10) + Math.pow(10, -14.8)) * Math.pow(10, -SIM_CAL / 10);
    const sx = Math.sqrt(N * dens * rate / 2 / 2);    // per real/imag part
    for (let k = 0; k < N; k++) { Xr[k] = gauss() * sx; Xi[k] = gauss() * sx; }
    for (const s of this.activeList()) {
      const o = this.state(s), fo = s.f * 1000 - this.center;
      if (o.kind === 'data') { this.addData(o, fo, t0); continue; }
      const Nl = o.Nl, H = Nl / 2, Rl = o.Rl;
      if (o.fresh) { (o.kind === 'wfm' ? this.genWfm : this.genNarrow).call(this, o, t0, H, 0); o.fresh = false; }
      else { o.zr.copyWithin(0, H); o.zi.copyWithin(0, H); }
      (o.kind === 'wfm' ? this.genWfm : this.genNarrow).call(this, o, t0 + B / rate, H, H);
      // offset: integer bin shift k0 plus fractional ramp d (Hz) and segment phase theta
      const k0 = Math.round(fo / bin), d = fo - k0 * bin, win = o.win, wr = o.wr, wi = o.wi, th = o.theta, zr = o.zr, zi = o.zi;
      const cd = Math.cos(TWO_PI * d / Rl), sd = Math.sin(TWO_PI * d / Rl);
      let c = Math.cos(th), sn = Math.sin(th);
      for (let u = 0; u < Nl; u++) {
        const g = win[u];
        wr[u] = g * (zr[u] * c - zi[u] * sn); wi[u] = g * (zr[u] * sn + zi[u] * c);
        const t = c * cd - sn * sd; sn = c * sd + sn * cd; c = t;
      }
      getFFT(Nl).run(wr, wi, false);
      const sc = N / Nl;
      for (let k = -H; k < H; k++) {
        const kk = k0 + k; if (kk < -N / 2 || kk >= N / 2) continue;
        const src = k < 0 ? k + Nl : k, dst = kk < 0 ? kk + N : kk;
        Xr[dst] += wr[src] * sc; Xi[dst] += wi[src] * sc;
      }
      o.theta = (th + TWO_PI * fo * B / rate) % TWO_PI;
    }
    this.fft.run(Xr, Xi, true);
    const inv = 1 / N;
    for (let i = 0; i < B; i++) {
      out[2 * i] = Xr[i] * inv + this.tailR[i]; out[2 * i + 1] = Xi[i] * inv + this.tailI[i];
      this.tailR[i] = Xr[B + i] * inv; this.tailI[i] = Xi[B + i] * inv;
    }
    // impulsive noise (HF): occasional clicks, removed by the noise blanker
    if (this.center < 30e6) {
      const lam = (2.5 + 40 / (1 + this.center / 1e6)) * B / rate, amp = Math.sqrt(dens * 30000) * 30;
      let k = 0; while (Math.random() < lam - k && k < 3) { const p = (Math.random() * B) | 0, a = amp * (1 + Math.random() * 3), ph = Math.random() * TWO_PI;
        for (let j = 0; j < 6 && p + j < B; j++) { const e = Math.exp(-j * 0.9); out[2 * (p + j)] += a * e * Math.cos(ph + j); out[2 * (p + j) + 1] += a * e * Math.sin(ph + j); } k++; }
    }
    this.count += B;
    return B;
  }
  /* noise-like data emission (DAB, GSM, UMTS, Wi-Fi): random spectrum over its band, Hann-convolved */
  addData(o, fo, t0) {
    const s = o.s, N = this.N, bin = this.bin, bw = s.bw * 1000;
    const k1 = Math.max(-N / 2 + 1, Math.ceil((fo - bw / 2) / bin)), k2 = Math.min(N / 2 - 2, Math.floor((fo + bw / 2) / bin));
    if (k2 < k1) return;
    const P = dbmToPow(s.p + Prog.qsb(s, t0) * 0.2), perBin = Math.sqrt(P / ((k2 - k1 + 1)) * N * N / 0.375 / 2) / Math.SQRT2;
    let pr = gauss() * perBin, pi = gauss() * perBin, cr = gauss() * perBin, ci = gauss() * perBin;
    for (let k = k1; k <= k2; k++) {
      const nr = k < k2 ? gauss() * perBin : 0, ni = k < k2 ? gauss() * perBin : 0, dst = k < 0 ? k + N : k;
      this.Xr[dst] += 0.5 * cr - 0.25 * (pr + nr); this.Xi[dst] += 0.5 * ci - 0.25 * (pi + ni);
      pr = cr; pi = ci; cr = nr; ci = ni;
    }
  }
}

if (typeof module !== 'undefined') module.exports = { FFT, getFFT, nextPow2, hannPeriodic, blackmanHarris, firLowpass, firBandpass, HalfBand, Resampler, Biquad, Lms, Prog, SimEngine, SIM_CAL, SIM_RATES, dbmToPow, gauss, kaiserAt, sinc };
