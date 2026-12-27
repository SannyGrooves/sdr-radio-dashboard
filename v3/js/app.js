'use strict';
/* ===========================================================================
 * app.js - IC-R8600 style SDR console (v3): state, signal sources, IQ-window policy,
 * DSP worker + audio graph, connect flow and error handling, scan / prio / timer / memories,
 * keyboard and the frame loop.  Frequencies in the UI state (S.f, BANDS, scope view) are kHz;
 * everything sent to the sources and the DSP worker is Hz.
 * ========================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const FMAX = 3000000, FMIN = 10;                                   // kHz: 10 kHz - 3 GHz
const MODE_NAME = { usb: 'USB', lsb: 'LSB', cw: 'CW', cwr: 'CW-R', am: 'AM', fm: 'FM', wfm: 'WFM', dv: 'DV' };
const DV_NAME = { dstar: 'D-STAR', p25: 'P25', nxdn: 'NXDN', dpmr: 'dPMR', dcr: 'DCR' };
const TS_LIST = [0.001, 0.01, 0.1, 0.5, 1, 2.5, 5, 6.25, 8.33, 9, 10, 12.5, 20, 25, 50, 100, 200, 500, 1000];   // kHz
const TS_DEF = { usb: 0.1, lsb: 0.1, cw: 0.01, cwr: 0.01, am: 5, fm: 12.5, wfm: 100, dv: 12.5 };
const STEPS = { usb: [0.1, 1, 5], lsb: [0.1, 1, 5], cw: [0.01, 0.1, 1], cwr: [0.01, 0.1, 1], am: [1, 5, 9], fm: [5, 12.5, 25], wfm: [100, 1000, 10000], dv: [6.25, 12.5, 25] };
const STORE_KEY = 'ic-r8600-sdr-console-v3';

let toastT = 0;
function toast(msg, ms) {
  LOG.add('melding', msg);
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2200);
}

/* ---------- band table (kHz) ---------- */
const BANDS = [
  { n: 'LW', a: 148.5, b: 283.5, t: 'bc', m: 'am', f: 198 }, { n: 'MW', a: 526.5, b: 1606.5, t: 'bc', m: 'am', f: 1008 },
  { n: '120m', a: 2300, b: 2495, t: 'bc', m: 'am', f: 2310 }, { n: '90m', a: 3200, b: 3400, t: 'bc', m: 'am', f: 3205 }, { n: '75m', a: 3900, b: 4000, t: 'bc', m: 'am', f: 3905 },
  { n: '60m', a: 4750, b: 5060, t: 'bc', m: 'am', f: 4755 }, { n: '49m', a: 5900, b: 6200, t: 'bc', m: 'am', f: 5905 }, { n: '41m', a: 7200, b: 7450, t: 'bc', m: 'am', f: 7290 },
  { n: '31m', a: 9400, b: 9900, t: 'bc', m: 'am', f: 9405 }, { n: '25m', a: 11600, b: 12100, t: 'bc', m: 'am', f: 11605 }, { n: '22m', a: 13570, b: 13870, t: 'bc', m: 'am', f: 13575 },
  { n: '19m', a: 15100, b: 15800, t: 'bc', m: 'am', f: 15105 }, { n: '16m', a: 17480, b: 17900, t: 'bc', m: 'am', f: 17485 }, { n: '13m', a: 21450, b: 21850, t: 'bc', m: 'am', f: 21455 },
  { n: 'FM-omroep', a: 87500, b: 108000, t: 'svc', m: 'wfm', f: 100000 }, { n: 'DAB', a: 174000, b: 240000, t: 'svc', m: 'wfm', f: 178352 },
  { n: 'Luchtvaart', a: 118000, b: 137000, t: 'svc', m: 'am', f: 118300 }, { n: 'Marifoon', a: 156000, b: 162100, t: 'svc', m: 'fm', f: 156800 },
  { n: 'PMR446', a: 446000, b: 446200, t: 'svc', m: 'fm', f: 446006.25 }, { n: 'GSM-900', a: 925000, b: 960000, t: 'svc', m: 'wfm', f: 940000 },
  { n: 'GSM-1800', a: 1805000, b: 1880000, t: 'svc', m: 'wfm', f: 1840000 }, { n: 'Wi-Fi 2,4G', a: 2400000, b: 2483500, t: 'svc', m: 'wfm', f: 2437000 },
  { n: '160m', a: 1810, b: 1880, t: 'ham', m: 'lsb', f: 1850 }, { n: '80m', a: 3500, b: 3800, t: 'ham', m: 'lsb', f: 3700 }, { n: '40m', a: 7000, b: 7200, t: 'ham', m: 'lsb', f: 7135 },
  { n: '30m', a: 10100, b: 10150, t: 'ham', m: 'cw', f: 10130 }, { n: '20m', a: 14000, b: 14350, t: 'ham', m: 'usb', f: 14200 }, { n: '17m', a: 18068, b: 18168, t: 'ham', m: 'usb', f: 18130 },
  { n: '15m', a: 21000, b: 21450, t: 'ham', m: 'usb', f: 21300 }, { n: '12m', a: 24890, b: 24990, t: 'ham', m: 'usb', f: 24950 }, { n: 'CB', a: 26960, b: 27410, t: 'svc', m: 'am', f: 27185 },
  { n: '10m', a: 28000, b: 29700, t: 'ham', m: 'usb', f: 28450 }, { n: '2m', a: 144000, b: 146000, t: 'ham', m: 'fm', f: 145500 },
  { n: '70cm', a: 430000, b: 440000, t: 'ham', m: 'fm', f: 433500 }, { n: '23cm', a: 1240000, b: 1300000, t: 'ham', m: 'fm', f: 1296500 }
];
function bandOf(f, type) {
  let best = null;
  for (const b of BANDS) if (f >= b.a && f <= b.b && (!type || b.t === type)) if (!best || (b.b - b.a) < (best.b - best.a)) best = b;
  return best;
}

/* ---------- modulation that is usual on a frequency (kHz), for the scan ----------
 * Parts of bands that differ from the mode in BANDS: amateur bands by the IARU Region 1 band plans (digital modes are
 * received in USB), CB in FM as in most of Europe. Then BANDS, then the usual services in between. */
const MODE_PLAN = [
  [1810, 1838, 'cw'], [1838, 1843, 'usb'], [3500, 3570, 'cw'], [3570, 3600, 'usb'], [7000, 7040, 'cw'], [7040, 7053, 'usb'], [10130, 10150, 'usb'],
  [14000, 14070, 'cw'], [18068, 18095, 'cw'], [21000, 21070, 'cw'], [24890, 24915, 'cw'], [26960, 27410, 'fm'], [28000, 28070, 'cw'], [29100, 29700, 'fm'],
  [50000, 50100, 'cw'], [50100, 50500, 'usb'], [144000, 144150, 'cw'], [144150, 144400, 'usb'], [432000, 432100, 'cw'], [432100, 432400, 'usb'], [1296000, 1296400, 'usb']
];
const MODE_ELSE = [[148.5, 'cw'], [1810, 'am'], [29700, 'usb'], [87500, 'fm'], [118000, 'am'], [138000, 'fm'], [144000, 'am'], [240000, 'fm'], [400000, 'am'], [Infinity, 'fm']];      // up to this frequency
function autoMode(f) {
  const p = MODE_PLAN.find(([a, b]) => f >= a && f < b), b = !p && bandOf(f, null);
  return p ? p[2] : b ? b.m : MODE_ELSE.find(([to]) => f < to)[1];
}

/* ---------- state (persisted in localStorage, stations also in .run/stations.json; nothing leaves this computer) ---------- */
const DEF = {
  f: 100000, mode: 'wfm', dv: 'dstar', fil: 1, lo: 50, hi: 90000, cwW: 500, shift: 0, pitch: 600,
  vfoA: null, vfoB: null, act: 'A', memMode: false, memIdx: -1, mch: false, lock: false, ts: 100, tsAuto: true, fine: false,
  vol: -6, mute: false, rf: 1, sql: false, sqlDb: 8, notch: false, notchHz: 1000, bc: false, nr: false, nrLevel: 0.5, nb: 0,
  agc: 'M', deemph: 50, stereo: 'B', dialB: 'sql', dialC: 0,
  sc: { span: 200, center: true, start: 99900 }, scView: 'both', expand: false, page: 0, ref: -20, refAuto: true, range: 70, avg: 2,
  wfSpeed: 'med', palette: 'icom', labels: true, marks: true, keys: true, utc: false, beep: false,
  scanMode: true, autoAll: false, mems: [], srcPref: 'sim', simRate: 1024000,
  preatt: 0, rtlRate: 2048000, rtlGain: null, rtlPpm: 0, rtlDirect: false, rtlOffset: true, rtlInflight: 8,
  ui: 'auto', region: 'scherm', wide: true
};
const S = JSON.parse(JSON.stringify(DEF));
Object.assign(S, { power: false, dirtyUI: true, dirtyPar: true, clearWf: false, hold: false, oor: false, scan: 0, scans: [], memSave: true, sleep: 0, plock: false, prioOn: false, prio: null, rtlBias: false });
const SAVE_KEYS = Object.keys(DEF).filter(k => k !== 'mute');      // a mute ends with the page: kept, it left the console silent after every reload
function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY); if (!raw) return;
    const o = JSON.parse(raw);
    for (const k of SAVE_KEYS) if (o[k] !== undefined) S[k] = o[k];
    const all = memClean(S.mems), at = all[S.memIdx]; memSplit(all);
    S.memIdx = at ? S.mems.indexOf(at) : S.mems.length - 1; if (S.memIdx < 0) S.memMode = false;
    if (!S.mems.length) S.memMode = false;
  } catch (e) { /* storage unavailable */ }
}
let saveT = 0;
/* false = the browser stores nothing (private window, storage blocked or full) */
function saveNow() {
  try {
    const o = {}; let kept = [];
    try { kept = memClean(JSON.parse(localStorage.getItem(STORE_KEY)).mems); } catch (e) { /* nothing stored yet, or damaged */ }
    if (S.memSave) memSplit(memMerge(memAll(), kept));      // another tab may have stored stations meanwhile
    for (const k of SAVE_KEYS) o[k] = S[k];
    o.mems = S.memSave ? memAll() : kept;
    localStorage.setItem(STORE_KEY, JSON.stringify(o)); return true;
  } catch (e) { return false; }
}
function saveState() { clearTimeout(saveT); saveT = setTimeout(saveNow, 400); }

const SCENE = buildScene();
const M = { specMed: -120, wideMed: -120, raw: -140, dbm: -140, peak: -140, peakT: 0, snr: 0, noise: -140, sqlOpen: false, ovf: 0, buf: false, bufT: 0, under: 0, fill: 0, dvLock: 0, at: 0, rateMeas: 0 };
const A = { ctx: null, node: null, an: null, fbuf: null, tbuf: null, kind: '', init: null, flush: null, link: null };

/* ---------- passband helpers ---------- */
function cwUpdate() { S.lo = S.pitch + S.shift - S.cwW / 2; S.hi = S.pitch + S.shift + S.cwW / 2; }
function isCW() { return S.mode === 'cw' || S.mode === 'cwr'; }
function isWide() { return S.mode === 'am' || S.mode === 'fm' || S.mode === 'wfm' || S.mode === 'dv'; }
function applyFilter() {
  const k = S.fil;
  switch (S.mode) {
    case 'usb': case 'lsb': S.lo = 300; S.hi = 300 + [3000, 2400, 1800][k]; break;
    case 'cw': case 'cwr': S.cwW = [1200, 500, 250][k]; S.shift = 0; cwUpdate(); break;
    case 'am': S.lo = 50; S.hi = [4500, 3000, 1500][k]; break;
    case 'fm': S.lo = 100; S.hi = [7500, 6000, 3500][k]; break;
    case 'wfm': S.lo = 50; S.hi = [110000, 90000, 75000][k]; break;
    case 'dv': S.lo = 50; S.hi = 6250; break;
  }
}
function bwHz() { return isWide() ? 2 * S.hi : S.hi - S.lo; }
function rfPassband() {
  const f = S.f, lo = S.lo / 1000, hi = S.hi / 1000, p = S.pitch / 1000;
  switch (S.mode) {
    case 'usb': return [f + lo, f + hi];
    case 'lsb': return [f - hi, f - lo];
    case 'cw': return [f + lo - p, f + hi - p];
    case 'cwr': return [f + p - hi, f + p - lo];
    default: return [f - hi, f + hi];
  }
}
function setFil(k) { S.fil = clamp(k, 0, 2); applyFilter(); pushParams(); }
function setFilterScale(fac) {
  if (isCW()) { S.cwW = clamp(Math.round(S.cwW * fac), 50, 2400); cwUpdate(); }
  else if (S.mode === 'wfm') S.hi = clamp(Math.round(S.hi * fac), 40000, 130000);
  else if (S.mode === 'fm') S.hi = clamp(Math.round(S.hi * fac), 2000, 12000);
  else if (S.mode === 'am') S.hi = clamp(Math.round(S.hi * fac), 800, 12000);
  else if (S.mode === 'dv') return;
  else { const w = clamp(Math.round((S.hi - S.lo) * fac), 200, 5000); S.hi = S.lo + w; }
  pushParams();
}

/* ---------- automatic filter width: the DSP worker measures how wide the signal is ---------- */
const AF = { id: 0, req: null, timer: 0, set: null };      // set: the last automatic width and the one it replaced
const passband = () => ({ lo: S.lo, hi: S.hi, cwW: S.cwW, shift: S.shift });
/* the width to go back to: the one before the automatic width, or the current one if the user has set it */
const manualPassband = () => { const a = AF.set; return a && a.mode === S.mode && a.now.lo === S.lo && a.now.hi === S.hi ? a.old : passband(); };
function autoFilter(scan, tries = 3) {
  if (AF.req && AF.req.f === S.f && AF.req.mode === S.mode) { if (!scan) AF.req.scan = false; return; }      // already measuring this signal
  if (S.mode === 'dv') { if (!scan) tftPop('AUTO FILTER', 'vast bij DV'); return; }
  if (S.oor) { if (!scan) tftPop('AUTO FILTER', 'buiten bereik'); return; }
  if (S.dirtyPar) flushParams();
  const m = S.mode, kind = isCW() ? 'cw' : m === 'usb' || m === 'lsb' ? 'ssb' : m, id = ++AF.id;
  AF.req = { id, f: S.f, mode: m, scan: !!scan, tries: tries - 1 };
  DSP.postMessage({ type: 'fit', id, kind, f: S.f * 1000 + (m === 'cw' ? S.shift : m === 'cwr' ? -S.shift : 0), side: m === 'usb' ? 1 : m === 'lsb' ? -1 : 0 });
  clearTimeout(AF.timer);
  AF.timer = setTimeout(() => { const r = AF.req; AF.req = null; S.dirtyUI = true; if (r && !r.scan) tftPop('AUTO FILTER', 'meten mislukt'); }, 4000);
  if (!scan) tftPop('AUTO FILTER', 'meten …');
}
function onFit(m) {
  const r = AF.req; if (!r || m.id !== r.id) return;
  AF.req = null; clearTimeout(AF.timer); S.dirtyUI = true;
  if (r.f !== S.f || r.mode !== S.mode) return;             // tuned away meanwhile
  if (r.scan && S.scan === 1 && scanJudge(m)) return;
  if (!m.ok) { if (!r.scan) { if (r.tries) autoFilter(false, r.tries); else tftPop('AUTO FILTER', 'geen signaal'); } return; }      // a pause in speech: listen a little longer
  const old = manualPassband(), fit = (v, step, a, b) => clamp(Math.round(v / step) * step, a, b);
  // the filter is symmetrical: take the wider side, unless it is so much wider that it must be a neighbouring signal
  const edge = Math.min(Math.max(m.lo, m.hi), 1.5 * Math.min(m.lo, m.hi));
  switch (S.mode) {
    case 'wfm': S.hi = fit(edge, 1000, 60000, 110000); break;
    case 'fm': S.hi = fit(edge, 100, 3500, 8000); break;
    case 'am': S.hi = fit(edge, 100, 2000, 6000); break;
    case 'cw': case 'cwr': S.cwW = fit(2.4 * Math.max(m.lo, m.hi), 10, 150, 800); cwUpdate(); break;
    default: S.hi = S.lo + fit((S.mode === 'usb' ? m.hi : m.lo) - S.lo, 50, 1500, 3400);
  }
  AF.set = { old, now: passband(), mode: S.mode };
  if (r.scan) { SCN.fitted = true; if (AS.on && S.scan === 1) autoFound(m); }
  pushParams(); tftPop('AUTO FILTER', fmtBw(bwHz()));
  LOG.add('filter', 'auto ' + fmtFreq(S.f) + ' ' + S.mode + ': ' + Math.round(bwHz()) + ' Hz (rand -' + Math.round(m.lo) + ' / +' + Math.round(m.hi) + ' Hz, ' + Math.round(m.snr) + ' dB)');
}

/* ===========================================================================
 * SIGNAL SOURCES + DSP
 * ========================================================================= */
/* the DSP worker behind a fixed handle: when it does not answer (never started, crashed or hung) it is replaced
 * by a new one, and every link to it (both sources, audio, settings) is made again */
const DSP_DEAD_MS = 4000, DSP_TRIES = 6;
const DSP = {
  w: null, born: 0, pong: 0, booted: false, tries: 0, restarts: 0, okSince: 0, tick: 0, failed: '',
  postMessage(m, tr) { this.w.postMessage(m, tr || []); },
  spawn() {
    const w = this.w = new Worker('js/dsp-worker.js'); this.born = this.pong = performance.now(); this.booted = false; this.failed = '';
    w.onmessage = e => { if (w === this.w) onDsp(e); };
    w.onerror = e => { if (w !== this.w) return; this.failed = e.message || 'laden mislukt'; console.error('DSP worker', this.failed); };
  },
  /* samples come in but nothing comes out? */
  stale(ms) {
    const now = performance.now(), st = M.rtlStats; if (ANT.on) return now - this.pong > ms;
    return now - this.pong > ms || (now - Math.max(M.at, this.born, this.srcAt) > ms && (SRC === SIM || !!(st && st.rate > 0 && now - st.at < 2500)));
  },
  srcAt: 0,      // last change of source
  watch() {
    const now = performance.now(), late = now - this.tick; this.tick = now;
    if (late > 3000) { this.pong = this.srcAt = now; }                 // the page itself was asleep: start counting again
    this.postMessage({ type: 'ping' });
    const dead = this.booted ? !!this.failed || this.stale(DSP_DEAD_MS) : !!this.failed && now - this.born > 1000 || now - this.born > 2 * DSP_DEAD_MS;
    if (!dead) { if (!this.stale(1500) && this.booted) { this.okSince = this.okSince || now; if (now - this.okSince > 30000) this.tries = 0; } else this.okSince = 0; return; }
    this.okSince = 0;
    if (this.tries >= DSP_TRIES) return;
    this.tries++; this.restarts++;
    console.warn('DSP: opnieuw starten (' + (this.failed || (this.booted ? 'geen antwoord' : 'niet gestart')) + '), poging ' + this.tries);
    this.w.terminate(); this.spawn();
    SIM.attach(this); RTL.reattach(); if (A.link) A.link();
    this.postMessage({ type: 'visible', on: !document.hidden });
    this.postMessage({ type: 'reset', src: SRC.kind });
    flushParams();
    if (this.tries === DSP_TRIES) toast('De signaalverwerking start niet: herlaad de pagina', 8000);
  }
};
DSP.spawn();
const SIM = new SimSource(DSP, { rate: S.simRate, center: S.f * 1000 });
const RTL = new RtlUsb(() => { const ch = new MessageChannel(); DSP.postMessage({ type: 'iqPort', port: ch.port1 }, [ch.port1]); return ch.port2; });
let SRC = SIM, rtlBusy = false;

/* tuned frequency must sit inside the IQ window together with the scope view and the passband.
 * Inside the window the DSP shifts digitally; only when it leaves the window is the source retuned.
 * RTL: the LO sits offset() below (or above) the signal so the DC spike stays out of the passband. */
function windowFor(src) {
  const f = S.f * 1000, tv = tvView(), pb = rfPassband();
  const lo = Math.min(tv.vs, pb[0]) * 1000, hi = Math.max(tv.vs + tv.span, pb[1]) * 1000;
  const hu = src.halfUsable(), off = src.offset(), guard = off ? Math.max(4000, bwHz() / 2 + 2000) : 0;
  const ok = c => lo >= c - hu && hi <= c + hu && (!guard || Math.abs(f - c) >= guard) && src.inRange(c);
  const cur = src.pending != null ? src.pending : src.center;
  if (ok(cur)) return cur;
  const mid = (lo + hi) / 2;
  for (const c0 of [mid - off, mid + off, f - off, f + off, mid]) { const c = Math.round(c0 / 1000) * 1000; if (ok(c)) return c; }
  return Math.round((f - off) / 1000) * 1000;
}
function ensureWindow() {
  const c = windowFor(SRC), cur = SRC.pending != null ? SRC.pending : SRC.center;
  if (c !== cur && SRC.inRange(c)) SRC.tune(c);
}
function maxSpanK() { return Math.floor(2 * (SRC.halfUsable() - SRC.offset()) / 1000); }
function clampSpan() { const L = spanList(); if (!L.includes(S.sc.span)) S.sc.span = L.filter(s => s <= S.sc.span).pop() || L[0]; }

function dspParams() {
  const tv = tvView();
  return {
    f: S.f * 1000, mode: S.mode, lo: S.lo, hi: S.hi, pitch: S.pitch, agc: S.agc, rf: S.rf, sql: S.sql, sqlDb: S.sqlDb, vol: S.vol, mute: S.mute,
    nb: S.nb, nr: S.nr, nrLevel: S.nrLevel, notch: S.notch, notchHz: S.notchHz, bc: S.bc, deemph: S.deemph, stereo: S.stereo,
    scMid: (tv.vs + tv.span / 2) * 1000, scSpan: tv.span * 1000, avg: S.avg, audio: S.power, dv: S.dv, oor: S.oor,
    rtlGain: S.rtlGain, simDb: PREATT[S.preatt] ? PREATT[S.preatt].sim : 0, dcBlock: true
  };
}
/* scope reference level: fixed (REF) or AUTO = noise floor 12 dB above the bottom edge */
function scopeRef() { return S.refAuto ? Math.round(M.specMed - 12 + S.range) : S.ref; }
function wideRef() { return S.refAuto ? Math.round(M.wideMed - 12 + S.range) : S.ref; }
function median(a) { const s = Float32Array.from(a).sort(); return s[s.length >> 1]; }
function pushParams() { S.dirtyPar = true; S.dirtyUI = true; saveState(); }
let lastFocus = 0;
function flushParams() {
  S.dirtyPar = false;
  clampSpan();
  const fHz = S.f * 1000;
  S.oor = !SRC.inRange(fHz);
  if (!S.oor && !ANT.on) ensureWindow();
  DSP.postMessage({ type: 'params', p: dspParams() });
  if (SRC === SIM && Math.abs(fHz - lastFocus) > 500) { lastFocus = fHz; SIM.focus(fHz); }
}

/* ---------- DSP worker messages ---------- */
let specNew = false, lastRow = 0, dspErrT = 0;
const ROW_MS = { slow: 110, med: 55, fast: 28 };
let WS = null, LUT = null, lutKey = '';
function syncLut() { if (S.palette !== lutKey) { lutKey = S.palette; LUT = buildLut(S.palette); } return LUT; }      // also needed before the first picture: a tab opened in the background draws none
function onDsp(e) {
  const m = e.data;
  if (ANT.on) antDsp(m);
  switch (m.type) {
    case 'boot': DSP.booted = true; DSP.pong = performance.now(); break;
    case 'pong': DSP.pong = performance.now(); break;
    case 'fit': onFit(m); break;
    case 'meter':
      M.raw = m.dbm; M.snr = m.snr; M.noise = m.noise; M.sqlOpen = m.sql; M.ovf = m.ovf; M.dvLock = m.dvLock; M.at = performance.now(); M.rateMeas = m.rateMeas; M.fill = m.fill;
      // no pictures while the page is hidden or the screen is locked: these messages keep the autoscan going
      if (AS.on && performance.now() - lastFrame > 500) { if (S.dirtyPar) flushParams(); tickScan(performance.now()); }
      if (m.under > M.under) { M.under = m.under; if (S.power) { M.buf = true; M.bufT = performance.now(); } }
      break;
    case 'spec':
      if (!S.hold) { T.spec.set(m.db); specNew = true; const md = median(m.db); if (md > -199) M.specMed += (md - M.specMed) * (Math.abs(md - M.specMed) > 15 ? 1 : 0.1); }
      break;
    case 'wide':
      { const md = median(m.db); if (md > -199) M.wideMed += (md - M.wideMed) * (Math.abs(md - M.wideMed) > 15 ? 1 : 0.1); }
      if (WS && S.wide) WS.push(m.db, m.center, m.rate, syncLut(), wideRef() - S.range, S.range - 8);
      break;
    case 'error':
      console.error('DSP:', m.msg);
      if (performance.now() - dspErrT > 5000) { dspErrT = performance.now(); toast('DSP-fout: ' + m.msg); }
      break;
  }
}
SIM.on('stats', s => { if (s.lag && SRC === SIM) { M.buf = true; M.bufT = performance.now(); } });
SIM.on('tuned', () => { S.dirtyUI = true; });

/* ===========================================================================
 * AUDIO  (AudioContext created / resumed inside the click that powers on or connects)
 * ========================================================================= */
function audioStart() {
  try {
    if (!A.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { toast('Deze browser heeft geen Web Audio'); return Promise.resolve(false); }
      A.ctx = new AC({ latencyHint: 'playback' });       // larger sound-card buffer: fewer drop-outs
      A.ctx.onstatechange = () => { LOG.add('audio', A.ctx.state); if (S.power && A.ctx.state !== 'running' && A.ctx.state !== 'closed') A.ctx.resume().catch(() => {}); };   // after sleep / another audio device
      A.an = A.ctx.createAnalyser(); A.an.fftSize = 4096; A.an.smoothingTimeConstant = 0.5; A.an.minDecibels = -110; A.an.maxDecibels = -10;
      A.fbuf = new Float32Array(A.an.frequencyBinCount); A.tbuf = new Float32Array(A.an.fftSize);
      A.an.connect(A.ctx.destination);
      A.init = buildAudioGraph();
    }
    const r = A.ctx.resume();                     // synchronous part of the user gesture
    S.power = true; A.stopped = false; pushParams();
    return Promise.all([r, A.init]).then(() => true, e => { console.error('audio', e); toast('Audio kon niet starten: ' + e.message, 4000); S.power = false; pushParams(); return false; });
  } catch (e) { console.error(e); toast('Audio kon niet starten: ' + e.message, 4000); S.power = false; return Promise.resolve(false); }
}
async function buildAudioGraph() {
  let done = false, take = null;                  // take(port): our end of the link with the DSP worker
  if (A.ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    try {
      await A.ctx.audioWorklet.addModule('js/audio-worklet.js');
      const node = new AudioWorkletNode(A.ctx, 'sdr-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      take = port => node.port.postMessage({ port }, [port]);
      node.connect(A.an); A.node = node; A.kind = 'AudioWorklet'; A.flush = () => node.port.postMessage({ flush: 1 }); done = true;
    } catch (e) { console.warn('AudioWorklet niet beschikbaar, terugval op ScriptProcessor', e); }
  }
  if (!done) {                                    // fallback: ring buffer on the main thread
    const cap = A.ctx.sampleRate * 2, buf = new Float32Array(cap); let r = 0, w = 0, n = 0, prim = true, under = 0, cnt = 0, st = 'B';
    let link = null;
    take = port => { link = port; port.onmessage = ev => { const a = ev.data && ev.data.audio; if (!a) return; st = ev.data.stereo || 'B'; for (let i = 0; i < a.length; i++) { buf[w] = a[i]; w = (w + 1) % cap; } n += a.length; if (n > cap / 2) { const d = n - (A.ctx.sampleRate * 0.22 | 0); r = (r + d) % cap; n -= d; } }; };
    const sp = A.ctx.createScriptProcessor(4096, 0, 2);
    sp.onaudioprocess = ev => {
      const L = ev.outputBuffer.getChannelData(0), R = ev.outputBuffer.getChannelData(1);
      if (prim && n > A.ctx.sampleRate * 0.2) prim = false;
      for (let i = 0; i < L.length; i++) { let v = 0; if (!prim && n > 0) { v = buf[r]; r = (r + 1) % cap; n--; } else if (!prim) { prim = true; under++; } L[i] = st === 'R' ? 0 : v; R[i] = st === 'L' ? 0 : v; }
      if (++cnt >= 2) { cnt = 0; link.postMessage({ fill: n / A.ctx.sampleRate, under }); }
    };
    sp.connect(A.an); A.node = sp; A.kind = 'ScriptProcessor'; A.flush = () => { r = w = n = 0; prim = true; };
  }
  A.link = () => { const ch = new MessageChannel(); take(ch.port2); DSP.postMessage({ type: 'audioPort', port: ch.port1, rate: A.ctx.sampleRate }, [ch.port1]); };
  A.link();
}
function audioStop() { if (A.ctx) A.ctx.suspend().catch(() => {}); S.power = false; A.stopped = true; pushParams(); }
function togglePower() {
  if (S.power) { audioStop(); toast('POWER uit'); return; }
  audioStart();
  // POWER with the RTL-SDR chosen as source but not connected: connect in this same click
  if (S.srcPref === 'rtl' && SRC !== RTL && !rtlBusy) connectRtl(true);
}

/* key beep + speech */
let beepCtx = null;
function keyBeep() {
  if (!S.beep) return;
  try {
    beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = beepCtx.createOscillator(), g = beepCtx.createGain(); o.frequency.value = 1500; g.gain.value = 0.04;
    o.connect(g); g.connect(beepCtx.destination); o.start(); o.stop(beepCtx.currentTime + 0.04);
  } catch (e) { /* ignore */ }
}
function speakStatus() {
  const mhz = (S.f / 1000).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  const txt = 'Frequentie ' + mhz.replace('.', ' komma ') + ' megahertz, ' + modeText().replace('-', ' ') + (S.oor ? ', buiten bereik' : ', signaal ' + Math.round(dbu(M.dbm)) + ' dB microvolt');
  toast('SPEECH: ' + fmtFreq(S.f) + ' MHz · ' + modeText());
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(txt); u.lang = 'nl-NL';
  const v = speechSynthesis.getVoices().find(x => /^nl/i.test(x.lang)); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function resetSettings() {
  for (const k of ['vol', 'mute', 'rf', 'sql', 'sqlDb', 'notch', 'notchHz', 'bc', 'nr', 'nrLevel', 'nb', 'agc', 'deemph', 'stereo', 'tsAuto', 'ref', 'refAuto', 'range', 'avg', 'palette', 'wfSpeed', 'pitch', 'labels', 'marks', 'scanMode']) S[k] = JSON.parse(JSON.stringify(DEF[k]));
  S.ts = TS_DEF[S.mode]; applyFilter(); pushParams(); toast('Standaardwaarden hersteld');
}

/* ===========================================================================
 * CONNECT FLOW (WebUSB) + ERROR HANDLING
 * ========================================================================= */
function isRtlDevice(d) { return d && RTL_FILTERS.some(f => f.vendorId === d.vendorId && f.productId === d.productId); }
function cardOpen() { const d = $('#srcDlg'); if (!d.open) d.showModal(); syncCard(); }
function cardClose() { const d = $('#srcDlg'); if (d.open) d.close(); }
function cardStatus(t) { $('#ccStatus').textContent = t || ''; }
function cardError(info) {
  const box = $('#ccErr');
  if (!info) { box.hidden = true; return; }
  box.hidden = false; box.dataset.kind = info.kind || '';
  $('#ccErrT').textContent = info.title; $('#ccErrP').textContent = info.text || '';
  const ol = $('#ccErrSteps'); ol.textContent = '';
  for (const s of info.steps || []) { const li = document.createElement('li'); li.textContent = s; ol.append(li); }
  const pre = $('#ccErrCmd'); pre.hidden = !info.cmd; pre.textContent = info.cmd ? info.cmd + '\n→ ' + info.url : '';
}
function syncCard() {
  const why = RtlSource.unsupportedReason();
  $('#ccRtl').textContent = SRC === RTL ? 'RTL-SDR is verbonden' : 'Verbind RTL-SDR';
  $('#ccRtl').disabled = SRC === RTL || rtlBusy;
  $('#ccSim').textContent = SRC === SIM ? 'Simulatie gebruiken' : 'Overschakelen naar simulatie';
  $('#ccNow').textContent = SRC === RTL ? 'Nu actief: RTL-SDR · ' + RTL.tunerName + ' · ' + fmtRate(RTL.rate) : 'Nu actief: simulatie (' + fmtRate(SIM.rate) + ')';
  if (why && !$('#ccErr').dataset.kind) cardError(Object.assign({ kind: why, steps: [] }, unsupportedInfo(why)));
}
function fmtRate(r) { return r >= 1e6 ? (r / 1e6).toFixed(3).replace('.', ',') + ' MS/s' : Math.round(r / 1000) + ' kS/s'; }

function handleRtlErr(e, stage) {
  rtlBusy = false;
  const info = rtlErrorInfo(e, stage);
  if (!info) { cardStatus(''); S.dirtyUI = true; return; }            // chooser cancelled: no toast
  console.error('RTL-SDR fout tijdens "' + stage + '":', e);
  SND.lastErr = stage + ': ' + (e && e.message || e) + (e && e.cause ? ' (' + (e.cause.message || e.cause) + ')' : '');
  cardStatus('');
  cardError(info); cardOpen();
  toast(info.title, 4000);
  S.dirtyUI = true;
}
/* must be called from a click / key handler: requestDevice needs the user gesture */
function connectRtl(fromPower) {
  const why = RtlSource.unsupportedReason();
  if (why) { cardError(Object.assign({ kind: why, steps: [] }, unsupportedInfo(why))); cardOpen(); toast(unsupportedInfo(why).title, 4000); return; }
  if (rtlBusy) return;
  if (!S.power) audioStart();
  cardError(null); $('#ccErr').dataset.kind = '';
  let p;
  try { p = navigator.usb.requestDevice({ filters: RTL_FILTERS }); }
  catch (e) { handleRtlErr(e, 'request'); return; }
  cardStatus('Kies je RTL-SDR in het venster van de browser …');
  if (fromPower) toast('Kies je RTL-SDR (of annuleer voor de simulatie)');
  p.then(dev => openRtl(dev), e => handleRtlErr(e, 'request'));
}
/* one tab at a time can use the dongle. A click on connect takes it from the other tab ('take'); a tab that connects
 * by itself first asks ('who') and leaves it where it is in use ('mine') */
const TABS = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('sdr-console-usb');
let onMine = null, opening = false, takeAsked = false;      // takeAsked: another tab wants the dongle while this one is still opening it
if (TABS) TABS.onmessage = e => {
  if (e.data === 'take') { if (SRC === RTL) RTL.lost('taken'); else if (opening) takeAsked = true; }
  else if (e.data === 'who' && (SRC === RTL || opening)) TABS.postMessage('mine');
  else if (e.data === 'mine' && onMine) onMine();
};
const usedElsewhere = () => !TABS ? Promise.resolve(false) : new Promise(res => {
  const end = v => { clearTimeout(t); onMine = null; res(v); }, t = setTimeout(end, 400, false);
  onMine = () => end(true); TABS.postMessage('who');
});
function lostBar(text, button = 'Opnieuw verbinden') { $('#lostMsg').textContent = text; $('#lostRe').textContent = button; $('#lostBar').hidden = false; }
/* quiet: no error window, another try follows */
async function openRtl(dev, auto, quiet) {
  if (rtlBusy || SRC === RTL) return false;
  rtlBusy = true; S.dirtyUI = true;
  const elsewhere = () => {
    rtlBusy = opening = REC.want = REC.had = false; S.dirtyUI = true; cardStatus(''); cardClose(); LOG.add('usb', 'niet verbonden: in gebruik in een ander tabblad');
    lostBar('De RTL-SDR is in gebruik in een ander tabblad met de console — hier loopt de simulatie', 'Hier gebruiken'); return false;
  };
  if (auto && await usedElsewhere()) return elsewhere();
  opening = true; takeAsked = false;
  if (TABS) TABS.postMessage('take');
  const name = ((dev.manufacturerName || '') + ' ' + (dev.productName || '')).trim() || 'RTL2832U';
  cardStatus((auto ? 'Automatisch opnieuw verbinden met ' : 'Verbinden met ') + name + ' …');
  Object.assign(RTL, { rate: S.rtlRate, gain: S.rtlGain, ppm: S.rtlPpm, biasTee: S.rtlBias, direct: S.rtlDirect, offsetTune: S.rtlOffset, inflight: S.rtlInflight });
  const fHz = S.f * 1000;
  RTL.want = RTL.inRange(fHz) ? windowFor(RTL) : null;
  try { await RTL.open(dev); }
  catch (e) {
    if (takeAsked) return elsewhere();
    opening = false;
    if (quiet) { rtlBusy = false; cardStatus(''); S.dirtyUI = true; SND.lastErr = (e.stage || 'open') + ': ' + e.message; console.warn('RTL-SDR verbinden mislukt, nieuwe poging volgt', e); }
    else handleRtlErr(e, e.stage || 'open');
    return false;
  }
  rtlBusy = opening = false; REC.had = true; REC.want = false; REC.okAt = performance.now();
  S.rtlRate = RTL.rate;
  LOG.add('usb', 'verbonden: ' + name + ', ' + RTL.tunerName + ', ' + RTL.rate + ' S/s, ' + RTL.mode);
  switchSource(RTL);
  S.srcPref = 'rtl'; saveState();
  if (takeAsked) { cardClose(); RTL.lost('taken'); return false; }
  $('#lostBar').hidden = true;
  cardStatus(''); cardError(null); $('#ccErr').dataset.kind = '';
  cardClose();
  // connected without a click: browsers only allow sound after one, so the first click anywhere starts it
  if (auto && !S.power) window.addEventListener('click', () => { if (!S.power && SRC === RTL) audioStart(); }, { once: true });
  toast('RTL-SDR verbonden · ' + RTL.tunerName + ' · ' + fmtRate(RTL.rate) + (S.power ? '' : ' · klik ergens voor geluid'), S.power ? 3500 : 8000);
  return true;
}
function switchSource(src) {
  if (SRC === src) return;
  const old = SRC; SRC = src; DSP.srcAt = performance.now();
  if (old === SIM) SIM.stop();
  if (src === SIM) SIM.start();
  DSP.postMessage({ type: 'reset', src: src.kind }); if (A.flush) A.flush();
  if (WS) WS.clear(); tftClearWf(); T.spec.fill(-140); T.lastVs = null;
  pushParams(); flushParams();
}
function useSim(user) {
  if (SRC === RTL || RTL.state !== 'idle') RTL.close().catch(e => console.warn(e));
  switchSource(SIM);
  if (user) { REC.had = REC.want = false; S.srcPref = 'sim'; saveState(); toast('Simulatie actief'); }
  S.dirtyUI = true;
}
RTL.on('lost', reason => {
  if (SRC !== RTL) return;
  if (performance.now() - REC.okAt > 60000) REC.n = 0;      // it worked for a while: a new problem, not the same one again
  if (reason === 'taken') { REC.had = false; autoStop(); ANT.stop = true; }      // do not take it back from the other tab
  switchSource(SIM);
  const why = { unplug: 'losgekoppeld', watchdog: 'geeft geen samples meer (1,5 s)', fail: 'blijft USB-fouten geven', taken: 'wordt nu in een ander tabblad gebruikt' }[reason] || 'losgekoppeld';
  lostBar('RTL-SDR ' + why + ' — simulatie actief', reason === 'taken' ? 'Hier gebruiken' : undefined);
  toast('RTL-SDR ' + why + ' — simulatie actief', 6000);
  if (reason !== 'unplug' && reason !== 'taken') autoReconnect();
});
/* a USB hiccup (not a pulled plug): connect again by itself, with longer pauses; after the last try the button remains.
 * had: this tab was the last to use the dongle; want: connect as soon as the tab is visible */
const REC = { n: 0, timer: 0, okAt: -Infinity, had: false, want: false };
const REC_WAIT = [1500, 5000, 15000, 60000];
function autoReconnect() {
  if (REC.timer || rtlBusy || SRC === RTL) return;
  if (REC.n >= REC_WAIT.length && !AS.on && !ANT.on) return;             // the autoscan keeps trying, once a minute
  const last = REC.n >= REC_WAIT.length - 1, wait = REC_WAIT[Math.min(REC.n, REC_WAIT.length - 1)]; REC.n++;
  REC.timer = setTimeout(async () => {
    REC.timer = 0; let again = false;
    try {
      if (SRC !== SIM || S.srcPref !== 'rtl' || rtlBusy) return;
      const d = (await withTimeout(navigator.usb.getDevices(), 3000, 'getDevices')).find(isRtlDevice);
      if (!d) return;                                          // unplugged: the 'connect' event takes over
      toast('Opnieuw verbinden met de RTL-SDR …'); again = !await openRtl(d, true, !last || AS.on) && REC.had;
    } catch (e) { console.warn('auto reconnect', e); again = true; }
    if (again) autoReconnect();
  }, wait);
}
RTL.on('error', e => { toast('RTL-SDR: ' + (e && e.message || e), 3500); });
let bufWarned = false, badSecs = 0, dropSeen = 0;
RTL.on('stats', s => {
  s.at = performance.now(); M.rtlStats = s; if (ANT.on) return;
  if (DSP.stale(1500)) { dropSeen = s.dropped; badSecs = 0; S.dirtyUI = true; return; }      // not too slow but stopped: DSP.watch() repairs it, a lower rate would not
  const bad = s.rate < s.nominal * 0.93 || s.dropped > dropSeen; dropSeen = s.dropped;
  badSecs = bad ? badSecs + 1 : 0;
  if (badSecs >= 5 && RTL.rate > RTL_RATE_SAFE) {      // this computer cannot keep up: go on at a rate it can handle
    badSecs = 0; toast('De computer houdt ' + fmtRate(RTL.rate) + ' niet bij: verder op ' + fmtRate(RTL_RATE_SAFE), 6000); rtlSetRate(RTL_RATE_SAFE); return;
  }
  if (bad) {
    M.buf = true; M.bufT = performance.now();
    if (!bufWarned && badSecs >= 2) { bufWarned = true; toast('Ontvangst loopt achter (' + fmtRate(s.rate) + ' van ' + fmtRate(s.nominal) + '): kies een lagere samplerate in MENU', 6000); }
  }
  S.dirtyUI = true;
});
async function reconnectRtl() {           // click handler of "Opnieuw verbinden"
  const why = RtlSource.unsupportedReason(); if (why) { connectRtl(); return; }
  if (!S.power) audioStart();
  try {
    const list = await withTimeout(navigator.usb.getDevices(), 3000, 'getDevices');
    const d = list.find(isRtlDevice);
    if (d) { await openRtl(d); return; }
  } catch (e) { console.warn('getDevices', e); }
  connectRtl();
}
function initUsb() {
  if (RtlSource.unsupportedReason()) return;
  navigator.usb.addEventListener('connect', e => {
    if (!isRtlDevice(e.device)) return;
    if (S.srcPref !== 'rtl' || SRC !== SIM) return;
    if (document.hidden && !REC.had) { REC.want = true; return; }      // the tab that used it goes on, also in the background
    toast('RTL-SDR aangesloten — verbinden …');
    setTimeout(async () => { if (!await openRtl(e.device, true, REC.had) && REC.had) autoReconnect(); }, 400);
  });
  navigator.usb.addEventListener('disconnect', e => { if (RTL.dev && e.device === RTL.dev) RTL.lost('unplug'); });
  const auto = () => {                       // earlier visit: reconnect without a prompt
    REC.want = false;
    withTimeout(navigator.usb.getDevices(), 3000, 'getDevices').then(list => {
      const d = list.find(isRtlDevice);
      if (d) openRtl(d, true); else cardStatus('Je RTL-SDR is niet aangesloten of nog niet toegestaan; de simulatie draait.');
    }).catch(e => { console.warn('getDevices', e); });
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && REC.want && S.srcPref === 'rtl' && SRC === SIM && !rtlBusy) auto(); });
  if (S.srcPref === 'rtl') { if (document.hidden) REC.want = true; else auto(); }
}

/* ---------- RTL settings (MENU) ---------- */
function rtlSetRate(r) {
  if (!rtlRateValid(r)) { toast('Ongeldige samplerate'); return; }
  S.rtlRate = r; saveState();
  if (r > RTL_RATE_WARN) toast('Let op: boven 2,4 MS/s kan de dongle samples verliezen', 4000);
  if (SRC !== RTL) { RTL.rate = r; return; }
  RTL.setRate(r).then(real => { S.rtlRate = real; bufWarned = false; DSP.postMessage({ type: 'reset' }); if (WS) WS.clear(); pushParams(); tftPop('SAMPLERATE', fmtRate(real)); },
    e => { console.error(e); toast('Samplerate instellen mislukt: ' + e.message); });
}
function rtlSetGain(g) {
  S.rtlGain = g; pushParams();
  if (SRC === RTL) RTL.setGain(g).catch(e => { console.error(e); toast('Gain instellen mislukt: ' + e.message); }); else RTL.gain = g;
}
let ppmT = 0;
function rtlSetPpm(v) {
  S.rtlPpm = clamp(Math.round(v), -150, 150); saveState(); RTL.ppm = S.rtlPpm;
  clearTimeout(ppmT); ppmT = setTimeout(() => { if (SRC === RTL) RTL.setPpm(S.rtlPpm).catch(e => { console.error(e); toast('PPM instellen mislukt: ' + e.message); }); }, 250);
}
function rtlSetBias(on) {
  S.rtlBias = !!on;
  if (on) toast('Bias-T aan: 5 V op de antenne-ingang. Alleen met een LNA of actieve antenne!', 5000);
  if (SRC === RTL) RTL.setBiasTee(on).catch(e => { console.error(e); toast('Bias-T mislukt: ' + e.message); }); else RTL.biasTee = !!on;
}
function rtlSetDirect(on) {
  S.rtlDirect = !!on; saveState();
  if (on && RTL.v4) toast('De RTL-SDR Blog V4 ontvangt HF via zijn upconverter; direct sampling is niet nodig', 4000);
  if (SRC === RTL) RTL.setDirect(on).then(() => pushParams(), e => { console.error(e); toast('Direct sampling mislukt: ' + e.message); }); else RTL.direct = !!on;
  pushParams();
}
function simSetRate(r) { S.simRate = r; saveState(); SIM.setRate(r); DSP.postMessage({ type: 'reset' }); if (WS) WS.clear(); pushParams(); }

/* ===========================================================================
 * TUNING
 * ========================================================================= */
function snapshot() { return { f: S.f, mode: S.mode, dv: S.dv, fil: S.fil, lo: S.lo, hi: S.hi, cwW: S.cwW, shift: S.shift }; }
function recall(o) { Object.assign(S, { f: o.f, mode: o.mode, dv: o.dv || S.dv, fil: o.fil == null ? 1 : o.fil, lo: o.lo, hi: o.hi, cwW: o.cwW || 500, shift: o.shift || 0 }); }
function setFreq(f, o = {}) {
  if (ANT.on) return;
  if (S.lock && !o.force) { toast('Afstemknop is vergrendeld (LOCK)'); return; }
  if (S.scan && !o.scan) S.scan = 0;
  S.f = clamp(Math.round(f * 1000) / 1000, FMIN, FMAX);
  if (!o.keepMem) S.memMode = false;
  if (!SRC.inRange(S.f * 1000) && !S.oor) toast('Buiten bereik van de ' + (SRC === RTL ? 'tuner (' + RTL.tunerName + ')' : 'ontvanger'));
  pushParams();
}
function setMode(m, fil) {
  S.mode = m; if (typeof fil === 'number') S.fil = fil;
  if (S.tsAuto) S.ts = TS_DEF[m];
  applyFilter(); pushParams();
  if (m === 'dv' && SRC === RTL) toast('DV-decodering is alleen beschikbaar in de simulatie');
}
/* n steps up or down. From a frequency between two steps the first step goes to the nearest one in that
 * direction, so no channel is skipped. Steps below 1 kHz keep the offset. */
function tuneBy(n, ts = S.ts) {
  if (S.mch) { memStep(n > 0 ? 1 : -1); return; }
  const x = S.f / ts;
  setFreq(ts >= 1 ? ((n > 0 ? Math.floor(x + 1e-6) : Math.ceil(x - 1e-6)) + n) * ts : S.f + n * ts);
}
/* step of the main dial: the tuning step TS, or a tenth of it in the fine position (FIJN) */
function dialTs() { return S.fine ? Math.max(0.001, Math.round(S.ts * 100) / 1000) : S.ts; }
/* Wheel events to steps: returns a function that gives -1, 0 or 1 for each event (up = 1). A mouse wheel sends one
 * event per notch, a trackpad or Magic Mouse sends a stream of small ones, also while it coasts. An event on its own
 * is one step; within a stream every 40 px is one step. With shift held a Mac reports the wheel as horizontal. */
function wheelSteps() {
  const PX = 40, ALONE_MS = 50, PAUSE_MS = 200, MIN_PX = 4;      // 4 px = the slowest mouse notch on a Mac
  let acc = 0, last = -1e9;
  return e => {
    const d = -(e.deltaY || (e.shiftKey ? e.deltaX : 0)) * (e.deltaMode ? PX : 1); if (!d) return 0;
    const gap = e.timeStamp - last; last = e.timeStamp;
    if (gap > PAUSE_MS || acc * d < 0) acc = 0;
    if (gap >= ALONE_MS && Math.abs(d) >= MIN_PX) { acc = 0; return Math.sign(d); }
    acc += d; if (Math.abs(acc) < PX) return 0;
    const s = Math.sign(acc); acc = s * Math.min(Math.abs(acc) - PX, PX - 1); return s;      // at most one step per event
  };
}
function freqstep(st) {
  const steps = STEPS[S.mode] || [0.1, 1, 5];
  const d = steps[Math.abs(st) - 1], x = S.f / d;
  setFreq(st > 0 ? d * (Math.floor(x + 1e-6) + 1) : d * (Math.ceil(x - 1e-6) - 1));
}
function vfoToggle() {
  const cur = snapshot(), other = S.act === 'A' ? S.vfoB : S.vfoA;
  if (S.act === 'A') S.vfoA = cur; else S.vfoB = cur;
  S.act = S.act === 'A' ? 'B' : 'A';
  if (other) recall(other);
  S.memMode = false; pushParams(); tftPop('VFO', S.act);
}
function setBand(b) { setMode(b.m); setFreq(b.f, { force: true }); }
function nextBand(dir) {
  const list = BANDS.slice().sort((a, b) => a.a - b.a);
  let i = dir > 0 ? list.findIndex(b => b.a > S.f) : list.map(b => b.b < S.f).lastIndexOf(true);
  if (i < 0) i = dir > 0 ? 0 : list.length - 1;
  setBand(list[i]); tftPop('BAND', list[i].n);
}
/* "145.5" / "145,5" = MHz, "7135khz", "14074 usb", "100wfm"; without unit: up to 3000 = MHz, above = kHz */
function parseFreqInput(str) {
  str = String(str).trim().toLowerCase().replace(',', '.');
  const m = /^([0-9]*\.?[0-9]+)\s*(khz|mhz|ghz|hz|k|m|g)?\s*(usb|lsb|cwr|cw-r|cw|am|wfm|fm|dv)?$/.exec(str);
  if (!m) return null;
  let v = parseFloat(m[1]); const u = m[2];
  if (u === 'ghz' || u === 'g') v *= 1e6; else if (u === 'mhz' || u === 'm') v *= 1000; else if (u === 'hz') v /= 1000;
  else if (!u) { if (v <= 3000) v *= 1000; }
  if (v < FMIN || v > FMAX) return null;
  return { f: v, mode: m[3] ? m[3].replace('-', '') : null };
}
function tuneString(str) {
  const r = parseFreqInput(str); if (!r) { toast('Kan "' + str + '" niet lezen (10 kHz – 3 GHz)'); return false; }
  if (r.mode) setMode(r.mode);
  setFreq(r.f, { force: true }); return true;
}
function openFreqDialog() {
  if (S.plock) { toast('Paneel vergrendeld (P.LOCK)'); return; }
  const dlg = $('#freqDlg'); $('#freqIn').value = ''; dlg.showModal(); setTimeout(() => $('#freqIn').focus(), 30);
}
function tvView() {
  const sc = S.sc;
  if (sc.center) return { vs: S.f - sc.span / 2, span: sc.span };
  if (S.f < sc.start || S.f > sc.start + sc.span) sc.start = S.f - sc.span / 2;
  return { vs: sc.start, span: sc.span };
}

/* ---------- memories (20 channels per group) ----------
 * MENU 'Zenders bewaren' = SAVE LOCAL (on at every start): stored in the browser and, through the local server, in
 * .run/stations.json. The browser's copy belongs to one address; the file also survives another port or browser.
 * Stations are only ever added, so copies are joined and never replaced by a shorter list. */
const memKey = m => [m.f, m.mode, m.dv, m.fil, m.lo, m.hi, m.cwW, m.shift, m.auto ? 1 : 0].join();
/* one stored list with two kinds: the memories (S.mems) and, marked with auto, the 'scanned signals' of the autoscan (S.scans) */
function memAll() { return S.mems.concat(S.scans); }
function memSplit(all) { const n = S.scans.length; S.mems = all.filter(m => !m.auto); S.scans = all.filter(m => m.auto); if (S.scans.length !== n) scansChanged(); }
function memClean(list) { return Array.isArray(list) ? list.filter(m => m && Number.isFinite(m.f) && MODE_NAME[m.mode] && Number.isFinite(m.lo) && Number.isFinite(m.hi)) : []; }
function memMerge(a, b) { const have = new Set(a.map(memKey)); return a.concat(b.filter(m => !have.has(memKey(m)))); }
let memSyncing = null, memAgain = false;
/* false = no file: another web server (GitHub Pages), or the server is stopped; the next save or page load tries again */
async function memSyncOnce() {
  try {
    const r = await fetch('stations', { cache: 'no-store' }), got = r.ok ? await r.json() : null;
    if (!Array.isArray(got) || !S.memSave) return false;
    const file = memClean(got), n = memAll().length, all = memMerge(memAll(), file);
    memSplit(all);
    if (all.length > n) { S.dirtyUI = true; saveNow(); }
    if (all.length === file.length) return true;
    return (await fetch('stations', { method: 'POST', headers: { 'X-SDR-Stations': '1' }, body: JSON.stringify(all) })).ok;
  } catch (e) { return false; }
}
function memSync() {      // one at a time; a station stored meanwhile goes in the next round
  if (memSyncing) { memAgain = true; return memSyncing; }
  memSyncing = (async () => { let ok; do { memAgain = false; ok = await memSyncOnce(); } while (memAgain); memSyncing = null; return ok; })();
  return memSyncing;
}
/* store at once, not after the usual delay; says so when neither place works */
async function memSaveAll(quiet) {
  const kept = saveNow(), file = await memSync();
  if (!quiet && S.memSave && !kept && !file) toast('Let op: zenders kunnen hier niet worden bewaard; na sluiten zijn ze weg', 5000);
  return kept || file;
}
function memSetSave(on) {
  S.memSave = on; if (on) memSaveAll();
  toast(on ? 'SAVE LOCAL: zenders worden automatisch bewaard' : 'Nieuwe zenders worden niet bewaard, tot je SAVE LOCAL aanzet of de console opnieuw opent', 4000);
}
function memRecall(i) { const m = S.mems[i]; if (!m) return; S.memIdx = i; recall(m); S.memMode = true; pushParams(); }
function memStore() {
  const m = snapshot(); S.mems.push(m); S.memIdx = S.mems.length - 1; pushParams();
  toast((S.memSave ? 'Opgeslagen in geheugen ' : 'Tijdelijk (SAVE LOCAL uit) in geheugen ') + memLabel().join('-'));
  if (S.memSave) memSaveAll();
}
function memStep(dir) {
  if (!S.mems.length) { toast('Geen geheugens opgeslagen (SAVE = opslaan)'); return; }
  memRecall(((S.memIdx < 0 ? (dir > 0 ? -1 : 0) : S.memIdx) + dir + S.mems.length) % S.mems.length);
}
function memGroup(dir) {
  if (!S.mems.length) { toast('Geen geheugens opgeslagen (SAVE = opslaan)'); return; }
  const groups = Math.ceil(S.mems.length / 20), g = Math.floor(Math.max(0, S.memIdx) / 20), ng = (g + dir + groups) % groups;
  memRecall(Math.min(S.mems.length - 1, ng * 20)); tftPop('GROEP', String(ng + 1).padStart(2, '0'));
}
function memToggle() {
  if (S.memMode) { S.memMode = false; S.dirtyUI = true; toast('VFO-modus'); }
  else if (S.mems.length) memRecall(Math.max(0, S.memIdx)); else toast('Geen geheugens opgeslagen (SAVE = opslaan)');
}

/* ---------- formatting ---------- */
function fmtFreq(fk) {
  const hz = Math.round(fk * 1000), mhz = Math.floor(hz / 1e6), rest = hz % 1e6;
  return mhz + '.' + String(Math.floor(rest / 1000)).padStart(3, '0') + '.' + String(rest % 1000).padStart(3, '0');
}
function sPos(dbm) { return clamp((dbm + 107) / 80, 0, 1); }

/* ===========================================================================
 * SCAN / PRIORITY WATCH / SLEEP TIMER
 * ========================================================================= */
const SCN = { t: 0, hold: 0, lo: 0, hi: 0, idx: 0, step: 0, prioNext: 0, prioPhase: 0, prioUntil: 0, ret: null, sleepAt: 0, tries: 0, fitted: false, from: null, go: false };
function busyNow() { return !S.oor && M.snr > 9 && M.at - SCN.step > 90; }
/* menu option: the band scan uses the modulation that is usual on the frequency; CW-R and DV stay when chosen by hand */
function scanSetMode(f) {
  const m = autoMode(f);
  if (!S.scanMode || m === S.mode || (m === 'cw' && S.mode === 'cwr') || (m === 'fm' && S.mode === 'dv')) return;
  setMode(m); SCN.from = null;
}
function scanStop() { S.scan = 0; toast('Scan gestopt'); }
/* the SCAN key: start, or leave the signal the scan is on and go to the next one; while it is searching: stop */
function scanKey() {
  if (AS.on) autoStop();
  else if (!S.scan) scanToggle();
  else if (performance.now() < SCN.hold) { if (S.scan === 1) SCN.from = S.f; SCN.go = true; toast('Zoeken naar het volgende signaal …'); }
  else scanStop();
}
function scanToggle() {
  const b = bandOf(S.f, null); SCN.lo = b ? b.a : S.f - 500; SCN.hi = b ? b.b : S.f + 500;
  scanSetMode(S.f);
  S.scan = 1; SCN.t = 0; SCN.hold = 0; SCN.tries = 0; SCN.from = S.f; SCN.go = true; SCN.fitted = false; Object.assign(S, manualPassband()); pushParams();
  toast('Bandscan: ' + fmtFreq(SCN.lo) + ' – ' + fmtFreq(SCN.hi) + ' ' + modeText() + ' (nogmaals SCAN = volgend signaal)');
}
function scanMem() {
  if (S.mems.length < 2) { toast('Geheugenscan heeft minstens 2 geheugens nodig'); S.scan = 0; return; }
  S.scan = 2; SCN.from = null; SCN.go = false; SCN.hold = 0; SCN.idx = Math.max(0, S.memIdx); toast('Geheugenscan');
}
function prioToggle() {
  S.prioOn = !S.prioOn;
  if (S.prioOn) { S.prio = snapshot(); SCN.prioNext = performance.now() + 5000; SCN.prioPhase = 0; toast('Prioriteit: ' + fmtFreq(S.prio.f) + ' ' + modeText() + ' (elke 5 s)'); }
  else { if (SCN.prioPhase && SCN.ret) { recall(SCN.ret); pushParams(); } SCN.prioPhase = 0; toast('Prioriteit uit'); }
  S.dirtyUI = true;
}
function sleepCycle() {
  const o = [0, 30, 60, 90, 120], n = o[(o.indexOf(S.sleep) + 1) % o.length]; S.sleep = n;
  SCN.sleepAt = n ? Date.now() + n * 60000 : 0; toast(n ? 'Slaaptimer: ' + n + ' min' : 'Slaaptimer uit'); S.dirtyUI = true;
}
function tickSleep() { if (S.sleep && Date.now() > SCN.sleepAt) { S.sleep = 0; if (S.power) audioStop(); toast('Slaaptimer: POWER uit'); if (S.dirtyPar) flushParams(); } }
/* SSB and CW: the automatic tuning step is much smaller than a signal, so search with larger ones */
function scanStep() { return S.tsAuto ? { usb: 2, lsb: 2, cw: 0.4, cwr: 0.4 }[S.mode] || S.ts : Math.max(S.ts, 0.01); }
/* kHz around the signal just left (SCN.from) in which the scan can still hear it */
const SCAN_ZONE = { wfm: 200, fm: 15, dv: 15, am: 10, usb: 5, lsb: 5, cw: 0.6, cwr: 0.6 };
function nearOld() { return SCN.from != null && Math.abs(S.f - SCN.from) <= SCAN_ZONE[S.mode]; }
/* a band scan has measured the signal it stopped on; true = this is not the place to stay */
function scanJudge(m) {
  const mid = (m.mid || 0) / 1000;
  if (isWide() || isCW()) {      // it stops as soon as the edge of a signal is in the filter: go to the middle of it
    const st = isCW() ? 0.01 : S.mode === 'am' ? 0.5 : scanStep(), n = isCW() && Math.abs(mid) < 0.03 ? 0 : Math.abs(mid) > 0.3 * st ? Math.round(mid / st) || Math.sign(mid) : 0, f = Math.round((Math.round(S.f / st) + n) * st * 1000) / 1000;
    if (n < 0 && nearOld()) { SCN.from = S.f; SCN.go = true; return true; }      // still a signal we have left behind
    if (n && f >= SCN.lo && f <= SCN.hi && SCN.tries < 3) { SCN.step = performance.now(); setFreq(f, { scan: true, force: true }); return true; }
    if (n) m.ok = false;                                       // beside a signal, but its middle cannot be reached
  }
  if (m.ok || (!nearOld() && SCN.tries < 3)) return false;
  SCN.from = S.f; SCN.go = true; return true;                 // nothing to receive here
}
function tickScan(ts) {
  if (ANT.on) return;
  const busy = busyNow();
  if (AS.on && !autoTick(ts, busy)) return;
  if (S.prioOn && S.prio) {
    if (SCN.prioPhase === 0 && ts > SCN.prioNext && !(S.scan && busy) && Math.abs(S.f - S.prio.f) > 0.01) {
      SCN.ret = snapshot(); recall(S.prio); SCN.prioPhase = 1; SCN.prioUntil = ts + 450; SCN.step = performance.now(); pushParams();
    } else if (SCN.prioPhase === 1 && ts > SCN.prioUntil) {
      if (busy) { SCN.prioPhase = 2; SCN.hold = ts + 3500; } else { recall(SCN.ret); SCN.prioPhase = 0; SCN.prioNext = ts + 5000; SCN.step = performance.now(); pushParams(); }
    } else if (SCN.prioPhase === 2) {
      if (busy) SCN.hold = ts + 3500; else if (ts > SCN.hold) { recall(SCN.ret); SCN.prioPhase = 0; SCN.prioNext = ts + 5000; SCN.step = performance.now(); pushParams(); }
    }
    if (SCN.prioPhase) return;
  }
  if (!S.scan) return;
  if (SCN.from != null && !nearOld()) SCN.from = null;
  if (busy && !SCN.go && !(nearOld() && !isWide())) {      // stopped on a signal: fit the filter to it (a fading signal gets a few tries)
    SCN.hold = ts + 3500;
    if (!SCN.fitted && !AF.req && SCN.tries < 3) { SCN.tries++; autoFilter(true); }
    return;
  }
  if ((!SCN.go && ts < SCN.hold) || ts - SCN.t < 140) return;
  if (!SCN.go && M.at - SCN.step <= 90 && ts - SCN.t < 1500) return;      // no reading of this frequency yet: the dongle is still tuning
  SCN.go = false; SCN.hold = 0;
  SCN.t = ts; SCN.step = performance.now(); SCN.tries = 0;
  // search on with the width from before this signal, unless the user has changed it here
  if (SCN.fitted) { SCN.fitted = false; Object.assign(S, manualPassband()); }
  if (S.scan === 1) {
    let st = scanStep(), f = S.f + st; if (f > SCN.hi) { if (AS.on) autoNext(); f = SCN.lo; }
    scanSetMode(f); st = scanStep();
    setFreq(Math.round(f / st) * st, { scan: true, force: true });
  } else { SCN.idx = (SCN.idx + 1) % S.mems.length; memRecall(SCN.idx); S.scan = 2; }
}

/* ===========================================================================
 * LAYOUT + CHROME (header pills, wide panel info, band chips)
 * ========================================================================= */
function fitRig() {
  const fit = $('#rigFit'), r = $('#rig'), avail = fit.clientWidth || document.documentElement.clientWidth;
  const p = typeof rigPlacement === 'function' ? rigPlacement(avail) : { s: Math.min(1.4, avail / RIG_W), x: 0, y: 0, w: RIG_W, h: RIG_H };
  r.style.transform = `scale(${p.s})`; fit.style.height = Math.ceil(p.h * p.s) + 'px';
  r.style.left = (-p.x * p.s + Math.max(0, (avail - p.w * p.s) / 2)) + 'px'; r.style.top = (-p.y * p.s) + 'px';
  r.style.clipPath = p.comp && p.w < RIG_W ? `inset(${p.y}px ${RIG_W - p.x - p.w}px ${RIG_H - p.y - p.h}px ${p.x}px)` : '';
  if (WS) WS.resize();
}
function setText(el, t) { if (el.textContent !== t) el.textContent = t; }      // no layout work when nothing changed
function syncChrome() {
  const rtl = SRC === RTL, pill = $('#srcPill');
  setText(pill, rtl ? 'RTL · ' + RTL.tunerName.split(' ')[0] + ' · ' + fmtRate(RTL.rate) : rtlBusy ? 'RTL verbinden …' : 'SIM · ' + fmtRate(SIM.rate));
  pill.className = 'pill ' + (rtl ? 'rtl' : 'sim');
  syncSound();
  $('#brandDot').classList.toggle('on', S.power);
  const fHz = S.f * 1000;
  $$('#bandChips button').forEach(b => { const B = BANDS[+b.dataset.i]; b.classList.toggle('na', !SRC.inRange(B.f * 1000)); b.classList.toggle('on', S.f >= B.a && S.f <= B.b); });
  syncPresets(); syncBrowser(); antSync();
  const st = M.rtlStats, inf = $('#wideInfo');
  const parts = [rtl ? 'RTL-SDR ' + (RTL.info().name || '') + ' · tuner ' + RTL.tunerName : 'Simulatie', fmtRate(SRC.rate) + (M.rateMeas ? ' (gemeten ' + fmtRate(M.rateMeas) + ')' : ''),
    'midden ' + (SRC.center / 1e6).toFixed(3).replace('.', ',') + ' MHz'];
  if (rtl) parts.push('gain ' + (S.rtlGain == null ? 'AUTO' : S.rtlGain.toFixed(1) + ' dB'), 'PPM ' + S.rtlPpm, 'overstuurd ' + (M.ovf * 100).toFixed(2).replace('.', ',') + ' %' + (RTL.mode === 'main' ? ' · USB via hoofdthread' : '') + (st ? ' · stalls ' + st.stalls + ' · overgeslagen ' + st.dropped : ''));
  if (!SRC.inRange(fHz)) parts.push((S.f / 1000).toFixed(3) + ' MHz buiten bereik');
  setText(inf, parts.join(' · '));
}

/* ===========================================================================
 * MAIN LOOP
 * ========================================================================= */
let tSlow = 0, lastWideDraw = 0, lastFrame = 0;
const FRAME_MS = 28, WIDE_MS = 60;      // ~30 and ~15 pictures/s; the spectra arrive at 25/s and 12/s
const LABELS = { c: 0, r: 0, list: [] };
function wideLabels() {
  if (SRC !== SIM || !S.labels) return [];
  if (LABELS.c !== SIM.center || LABELS.r !== SIM.rate) {
    LABELS.c = SIM.center; LABELS.r = SIM.rate; const lo = (SIM.center - SIM.rate / 2) / 1000, hi = (SIM.center + SIM.rate / 2) / 1000;
    LABELS.list = SCENE.filter(s => s.lab && s.f >= lo && s.f <= hi).sort((a, b) => b.p - a.p).slice(0, 40).map(s => ({ f: s.f * 1000, t: s.lab, c: s.type === 'am' ? '#9fd0ff' : s.type === 'cw' ? '#ffd36b' : s.dig ? '#ff9ad8' : s.type === 'ft8' ? '#8affb0' : '#ffe08a' }));
  }
  return LABELS.list;
}
function frame(ts) {
  requestAnimationFrame(frame);
  if (ts - lastFrame < FRAME_MS) return;                 // also on 120 Hz screens
  const n60 = Math.min(6, (ts - lastFrame) / 16.7); lastFrame = ts;
  if (S.dirtyPar) flushParams();
  if (S.dirtyUI) { S.dirtyUI = false; syncRig(); }
  const k = (S.scan || SCN.prioPhase) ? 1 : 1 - Math.pow(0.7, n60);
  M.dbm += (M.raw - M.dbm) * k;
  if (M.dbm > M.peak) { M.peak = M.dbm; M.peakT = ts; } else if (ts - M.peakT > 900) M.peak = Math.max(M.dbm, M.peak - 0.4 * n60);
  if (M.buf && performance.now() - M.bufT > 2500) M.buf = false;
  syncLut();
  if (S.clearWf) { S.clearWf = false; tftClearWf(); if (WS) WS.clear(); }
  const tv = tvView(); tftSyncView(tv.vs, tv.span);
  if (specNew && !S.hold && ts - lastRow > ROW_MS[S.wfSpeed]) { specNew = false; lastRow = ts; tftPushRow(T.spec, LUT, scopeRef() - S.range, S.range - 8); }
  if (WS && S.wide && ts - lastWideDraw > WIDE_MS) {
    lastWideDraw = ts; const pb = rfPassband();
    WS.draw({ ref: wideRef(), range: S.range, scLo: tv.vs * 1000, scHi: (tv.vs + tv.span) * 1000, pb: [pb[0] * 1000, pb[1] * 1000], f: S.f * 1000, dc: SRC === RTL ? SRC.center : null, labels: wideLabels(), marks: S.marks });
  }
  drawTft(T.spec);
  tickSleep(); tickScan(ts);
  if (ts - tSlow > 200) { tSlow = ts; tickRig(); syncChrome(); autoBar(); if (typeof tickMobile === 'function') tickMobile(); }
}

/* ===========================================================================
 * KEYBOARD
 * ========================================================================= */
function onKey(e) {
  const tg = e.target; if (tg && (tg.tagName === 'INPUT' && !/checkbox|radio|range|button/.test(tg.type) || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT')) return;
  if ($('#freqDlg').open || $('#helpDlg').open || $('#srcDlg').open || $('#antDlg').open || $('#antNameDlg').open) return;
  if (e.key === 'Escape') { if (!$('#sndDlg').open) pressKey('exit'); return; }      // Esc in the sound check only closes that
  if (!S.keys || e.metaKey || (e.ctrlKey && e.key.length > 1 && !/Arrow/.test(e.key))) return;
  if (S.plock && e.key !== 'p') { toast('Paneel vergrendeld (P.LOCK)'); return; }
  const mult = e.shiftKey ? 10 : e.ctrlKey ? 100 : e.altKey ? 1000 : 1, k = e.key;
  let used = true;
  if (MENU.open && MENU.open !== 'func' && (k === 'ArrowUp' || k === 'ArrowDown')) { menuMove(k === 'ArrowUp' ? -1 : 1); e.preventDefault(); return; }
  if (MENU.open && MENU.open !== 'func' && (k === 'ArrowLeft' || k === 'ArrowRight')) { menuTurn(k === 'ArrowLeft' ? -1 : 1); e.preventDefault(); return; }
  switch (k) {
    case 'j': case 'ArrowLeft': case 'ArrowDown': tuneBy(-mult); break;
    case 'k': case 'ArrowRight': case 'ArrowUp': tuneBy(mult); break;
    case 'J': tuneBy(-10); break; case 'K': tuneBy(10); break;
    case 'u': setMode('usb'); break; case 'l': setMode('lsb'); break; case 'c': setMode('cw'); break; case 'r': setMode('cwr'); break;
    case 'a': setMode('am'); break; case 'f': setMode('fm'); break; case 'w': setMode('wfm'); break; case 'd': setMode('dv'); break;
    case '[': setFilterScale(1 / 1.1); break; case ']': setFilterScale(1.1); break;
    case '1': setFil(0); break; case '2': setFil(1); break; case '3': setFil(2); break;
    case 'z': spanStep(-1); break; case 'Z': spanStep(1); break;
    case 'g': case 'Enter': openFreqDialog(); break;
    case 'b': nextBand(1); break; case 'B': nextBand(-1); break;
    case 'm': S.mute = !S.mute; pushParams(); tftPop('DEMPEN', S.mute ? 'AAN' : 'UIT'); break;
    case 'v': dialTurn('dialA', -1); break; case 'V': dialTurn('dialA', 1); break;
    case 'q': dialTurn('dialB', -1); break; case 'Q': dialTurn('dialB', 1); break;
    case 't': vfoToggle(); break;
    case 's': pressKey('scan'); break; case 'S': pressKey('scanmem'); break; case 'h': S.hold = !S.hold; break;
    case 'p': pressKey('power'); break;
    case 'M': pressKey('menu'); break; case 'F': pressKey('func'); break; case 'x': pressKey('mscope'); break; case 'Backspace': pressKey('exit'); break;
    case 'n': S.nr = !S.nr; pushParams(); tftPop('NR', S.nr ? 'AAN' : 'UIT'); break;
    case 'o': S.notch = !S.notch; pushParams(); tftPop('NOTCH', S.notch ? S.notchHz + ' Hz' : 'UIT'); break;
    case 'e': pressKey('speech'); break;
    case 'L': pressKey('lockled'); break;
    case 'A': autoToggle(); break;
    case 'W': pressKey('mw'); break; case 'R': pressKey('vm'); break;
    default: used = false;
  }
  if (used) { e.preventDefault(); S.dirtyUI = true; }
}

/* ===========================================================================
 * INIT
 * ========================================================================= */
function init() {
  loadState();
  if (!MODE_NAME[S.mode]) S.mode = 'wfm';
  if (!S.sc || typeof S.sc !== 'object') S.sc = JSON.parse(JSON.stringify(DEF.sc));
  if (!S.vfoA) S.vfoA = snapshot(); if (!S.vfoB) S.vfoB = snapshot();
  if (!SIM_RATES.includes(S.simRate)) S.simRate = DEF.simRate;
  if (!rtlRateValid(S.rtlRate)) S.rtlRate = DEF.rtlRate;
  if (!(S.rtlInflight >= 4)) S.rtlInflight = DEF.rtlInflight;      // up to v3.0 this was 2-4: too few
  if (isCW()) cwUpdate();
  if (/[?&]cal=1/.test(location.search)) document.body.classList.add('cal');
  buildRig();
  WS = new WideScope($('#wideMount'), { onTune: fHz => setFreq(tftSnap(fHz / 1000), { fromScope: true }), onStep: (d, sh) => tuneBy(d * (sh ? 10 : 1)) });
  // band chips
  const bc = $('#bandChips');
  BANDS.forEach((b, i) => { const el = document.createElement('button'); el.type = 'button'; el.className = 'chip ' + b.t; el.textContent = b.n; el.dataset.i = i; el.title = fmtFreq(b.a) + ' – ' + fmtFreq(b.b) + ' MHz'; el.addEventListener('click', () => setBand(b)); bc.append(el); });
  initPresets();
  initBrowser();
  initAuto();
  initAnt();
  if (typeof initMobile === 'function') initMobile();
  window.addEventListener('keydown', onKey);
  new ResizeObserver(() => fitRig()).observe($('#rigFit'));
  fitRig();
  // dialogs
  const fd = $('#freqDlg');
  $('#freqForm').addEventListener('submit', () => { const v = $('#freqIn').value; if (fd.returnValue !== 'cancel' && v.trim()) tuneString(v); });
  fd.addEventListener('close', () => { fd.returnValue = ''; });
  $('#helpBtn').addEventListener('click', () => $('#helpDlg').showModal());
  $('#srcBtn').addEventListener('click', cardOpen);
  $('#srcPill').addEventListener('click', cardOpen);
  $('#ccRtl').addEventListener('click', () => connectRtl());
  $('#ccSim').addEventListener('click', () => { audioStart(); useSim(true); cardClose(); });
  $('#ccClose').addEventListener('click', cardClose);
  initSound();
  memSync();
  $('#lostRe').addEventListener('click', reconnectRtl);
  $('#lostX').addEventListener('click', () => { $('#lostBar').hidden = true; });
  $('#wideToggle').addEventListener('click', () => { S.wide = !S.wide; $('#widePanel').classList.toggle('off', !S.wide); saveState(); });
  $('#widePanel').classList.toggle('off', !S.wide);
  window.addEventListener('beforeunload', () => { saveNow(); if (SRC === RTL) RTL.close(true); });
  document.addEventListener('visibilitychange', () => DSP.postMessage({ type: 'visible', on: !document.hidden }));
  setInterval(() => { if (document.hidden) tickSleep(); }, 1000);      // no animation frames in a background tab
  // start: SIM streams at once (no USB prompt on load); the connect card offers the choice
  SIM.start();
  flushParams(); syncRig();
  cardOpen();
  LOG.init();
  DSP.tick = performance.now(); setInterval(() => DSP.watch(), 1000);
  initUsb();
  requestAnimationFrame(frame);
}
document.addEventListener('DOMContentLoaded', init);
