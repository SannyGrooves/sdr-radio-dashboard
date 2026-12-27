/* antscan.js – the antenna frequency detector: goes once through everything the tuner receives and lists each signal
 * of at least ANT.floor dBFS (0 = the converter is full). Unlike the band scan it looks at a whole IQ window at a time. */
'use strict';

const ANT = { on: false, stop: false, id: 0, wait: null, hits: [], floor: -40, gain: null, ms: 200, rounds: 1, power: false, dev: null, noise: [], missed: 0, ranges: [], g: 0 };      // gain null: choose it; g: the one in use
const ANT_SNR = 10;             // dB above the noise: a level alone is not enough
const ANT_RASTER = { wfm: [100, 30], fm: [6.25, 0.6], am: [25 / 3, 1.5] };      // channel step, and how far off (kHz) still counts as that channel
const antGap = f => f > 87.5e6 && f < 108e6 ? 40e3 : 4e3;      // a hole this wide (Hz) still belongs to the signal

const ANT_WIDE = 300e3;         // wider than this (Hz): DAB, television, mobile networks
const antMedian = p => Float32Array.from(p).sort()[p.length >> 1];
/* one window: p = power per bin, 1 = full scale, lowest frequency first; ref: the usual noise around here, because a broad
 * signal can fill the whole window -> [{ f, w (Hz), db (dBFS), snr (dB, against the noise in the width of the signal) }] */
function antDetect(p, center, rate, use = ANT.dev.use, ref = Infinity, enbw = 2) {
  const N = p.length, bin = rate / N, noise = Math.min(antMedian(p), ref * 2), thr = noise * 10 ** (ANT_SNR / 10), out = [];
  const lo = Math.floor(N * (1 - use) / 2), hi = N - lo, fAt = i => center + (i - N / 2) * bin;
  let c = null; const end = () => {
    if (!c) return;
    let sum = 0, m = 0;
    for (let i = c.a; i <= c.b; i++) { const v = Math.max(0, p[i] - noise); sum += v; m += v * i; }
    const dc = fAt(c.a) <= center + 2e3 && fAt(c.b) >= center - 2e3 && (c.b - c.a) * bin < 6e3;      // the spike in the middle comes from the dongle
    out.push({ dc, f: fAt(m / sum), w: (c.b - c.a + 1) * bin, db: 10 * Math.log10(sum / enbw), snr: 10 * Math.log10(sum / noise / (c.b - c.a + 1)), ref });
    c = null;
  };
  for (let i = lo; i < hi; i++) if (p[i] > thr) { if (c && (i - c.b) * bin > antGap(fAt(i))) end(); if (c) c.b = i; else c = { a: i, b: i }; }
  end(); return out;
}
/* the windows that together cover all ranges of the tuner (Hz) */
function antPlan(ranges, rate, use) {
  const step = rate * use, l = [];
  for (const [a, b] of sdrMerge(ranges)) for (let c = a + step / 2; c - step / 2 < b; c += step) l.push(Math.round(Math.min(c, b) / 1000) * 1000);
  return [...new Set(l)].sort((a, b) => a - b);
}
/* tune, and wait for the spectrum of that window; null = no answer */
function antLook(center, ms = ANT.ms) {
  return new Promise(res => {
    const id = ++ANT.id, t = setTimeout(() => done(null), 3000 + ms), done = v => { clearTimeout(t); ANT.wait = null; res(v); };
    ANT.wait = { id, done }; DSP.postMessage({ type: 'sweep', id, center, ms, n: sdrBins(SRC.rate) }); SRC.tune(center);
  });
}
function antDsp(m) {      // from onDsp
  if (m.type === 'sweep' && ANT.wait && m.id === ANT.wait.id) ANT.wait.done(m);
}
/* a broad signal is found in pieces, one per window: put them together */
function antJoin(l) {
  const out = []; for (const h of l.sort((a, b) => a.f - b.f)) {
    const o = out.at(-1), lo = o && o.f - o.w / 2, hi = h.f + h.w / 2;
    if (o && o.w > ANT_WIDE && h.w > ANT_WIDE && h.f - h.w / 2 - (o.f + o.w / 2) < 60e3) Object.assign(o, { f: (lo + hi) / 2, w: hi - lo, db: 10 * Math.log10(10 ** (o.db / 10) + 10 ** (h.db / 10)), snr: Math.max(o.snr, h.snr) }); else out.push(h);
  }
  return out;
}
/* what the console can tell of the modulation: by the width, and otherwise what is usual on this frequency */
const antMod = h => h.w > ANT_WIDE ? 'DIG' : h.w > 60e3 ? 'WFM' : MODE_NAME[h.mode];
/* already found this close (Hz)? In parts of 1 MHz, so that a long list does not make the search slow */
function antIndex() {
  const m = new Map(), k = f => Math.floor(f / 1e6);
  return { add(h) { const l = m.get(k(h.f)); if (l) l.push(h); else m.set(k(h.f), [h]); }, near(f, tol) { for (let i = k(f) - 1; i <= k(f) + 1; i++) for (const h of m.get(i) || []) if (Math.abs(h.f - f) < tol(h)) return true; return false; } };
}
/* the second look: every window that has signals once more, moved by half a window. What comes from the dongle itself has then
 * moved or is gone. All signals of a window at once, so the time does not grow with their number -> [[centre, signals], ...] */
function antSecond(l, step, plan) {
  const by = new Map(), at = new Map(plan.map((c, i) => [c, i]));
  const half = h => { const d = h.f > h.c ? 1 : -1, n = plan[at.get(h.c) + d]; return n && Math.abs(n - h.c) < step * 1.1 ? (h.c + n) / 2 : h.c + d * step / 2; };      // the same place from both sides
  for (const h of l) {
    let c = Math.round((h.w > ANT_WIDE ? h.f + SRC.rate / 4 : half(h)) / 1000) * 1000;
    if (Math.abs(c - h.f) < 10e3) c += Math.round(step / 8000) * 1000;      // not in the middle, where the spike of the dongle is
    if (!SRC.inRange(c)) c = Math.round((h.f + (c > h.f ? -1 : 1) * SRC.rate / 4) / 1000) * 1000;
    const g = by.get(c); if (g) g.push(h); else by.set(c, [h]);
  }
  return [...by].sort((a, b) => a[0] - b[0]);
}
/* the signals of l that are there again in spectrum s around c */
function antConfirm(s, c, l) {
  const r1 = x => Math.round(x * 10) / 10, use = Math.min(0.92, ANT.dev.use + 0.1), refs = new Map(), out = [];
  for (const h of l) {
    if (!refs.has(h.ref)) refs.set(h.ref, antDetect(s.p, c, s.rate, use, h.ref).filter(x => x.db >= ANT.floor));
    let near = null; for (const x of refs.get(h.ref)) if (!x.dc && Math.abs(x.f - h.f) < Math.max(h.w, 5000) && (!near || x.db > near.db)) near = x;
    if (!near) continue;
    const wide = h.w > ANT_WIDE, m = wide ? h : near, usual = autoMode(m.f / 1000), mode = !wide && m.w > 60e3 ? 'wfm' : !wide && usual === 'wfm' && antGap(m.f) < 40e3 ? 'fm' : usual, [r, tol] = !wide && ANT_RASTER[mode] || [1, 0], n = Math.round(m.f / 1000 / r) * r;
    const f = Math.round((Math.abs(n - m.f / 1000) < tol ? n : Math.round(m.f / 1000)) * 1000) / 1000;      // not on a channel: no more digits than were measured
    out.push({ f, mode, db: r1(m.db), snr: r1(m.snr), w: Math.round(m.w), ovf: s.ovf > 0.001, spur: sdrSpur(ANT.dev, f, m.w), name: '' });
  }
  return out;
}
/* the dongle is gone: wait until it is back, then go on where we were; false = stop */
async function antBack() {
  while (SRC === SIM && !ANT.stop) { if (S.srcPref !== 'rtl') return false; autoReconnect(); await new Promise(r => setTimeout(r, 500)); }
  if (ANT.stop) return false;
  await SRC.setGain(ANT.g); return true;
}
/* antLook that survives a lost dongle; a window that stays silent, or where the tuner does not lock, is skipped */
async function antWindow(center, ms) {
  for (let n = 0; n < 3 && !ANT.stop; n++) { const s = await antLook(center, ms); if (s && SRC.locked !== false) return s; if (s) break; if (SRC === SIM && !await antBack()) { ANT.stop = true; return null; } }
  ANT.missed++; return null;
}
/* the highest gain at which the strongest places do not overload the receiver: then 0 dB means the same on every dongle */
const ANT_LOUD = [[88, 108], [174, 230], [390, 395], [470, 694], [758, 821], [925, 960]];      // MHz: broadcasting and mobile networks
async function antGain(plan) {
  const g = ANT.dev.gains; if (!g) return S.rtlGain;      // unknown steps: leave it as it is
  const loud = plan.filter(c => ANT_LOUD.some(([a, b]) => c > a * 1e6 && c < b * 1e6)), few = loud.filter((_, i) => i % Math.ceil(loud.length / 40) === 0); if (!few.length) return g[g.length >> 1];
  const total = s => s.p.reduce((a, v) => a + v, 0); let i = g.length >> 1, best = few[0], top = 0;
  await SRC.setGain(g[i]);
  for (const c of few) { const s = await antWindow(c, 60); if (ANT.stop) return g[i]; if (s && total(s) > top) { top = total(s); best = c; } }
  const fits = async k => { await SRC.setGain(g[k]); const s = await antWindow(best, 100); return !!s && s.ovf < 0.001; };
  let lo = 0, hi = g.length - 1; while (lo < hi && !ANT.stop) { const k = lo + hi + 1 >> 1; if (await fits(k)) lo = k; else hi = k - 1; }
  return g[lo];
}
async function antRun(ranges) {
  if (ANT.on || SRC === SIM) return false;
  if (AS.on) autoStop(); S.scan = 0; if (S.prioOn) prioToggle();
  const dev = sdrProfile(SRC), one = antPlan(ranges || dev.hz, SRC.rate, dev.use), plan = Array.from({ length: ANT.rounds }, () => one).flat(), raw = [], had = antIndex(), hits = [], noise = new Map(); let full = false, seen = [], mid = [];
  Object.assign(ANT, { on: true, stop: false, dev, missed: 0, power: S.power }); if (S.power) audioStop();
  const reads = SRC.inflight; if (SRC.setInflight) SRC.setInflight(3);      // fewer reads on the way: less old signal to throw away after tuning
  try {
    ANT.g = ANT.gain === null ? await antGain(one) : ANT.gain; await SRC.setGain(ANT.g); ANT.missed = 0;
    for (let i = 0; i < plan.length && !ANT.stop; i++) {
      const s = await antWindow(plan[i]); antShow('Zoeken', i / plan.length, plan[i], raw.length); if (!s) continue;
      const med = antMedian(s.p); noise.set(plan[i], Math.round(100 * Math.log10(med)) / 10);
      if (plan[i] > 28.8e6 && !(plan[i - 1] > 28.8e6)) seen = [];      // with direct sampling the noise below this is another one
      seen.push(med); if (seen.length > 40) seen.shift(); const ref = seen.slice().sort((a, b) => a - b)[Math.floor(seen.length / 5)];
      for (const x of antDetect(s.p, plan[i], s.rate, dev.use, ref)) if (x.dc) mid.push({ ...x, c: plan[i] }); else if (x.db >= ANT.floor && !had.near(x.f, y => Math.max(5000, y.w / 2))) { x.c = plan[i]; raw.push(x); had.add(x); }
    }
    // in the middle of a window the dongle itself gives a spike, about equally strong everywhere: only what stands out can be a signal
    const usual = mid.length > one.length / 2 ? mid.map(x => x.db).sort((a, b) => a - b)[mid.length >> 1] : -Infinity;
    for (const x of mid) if (x.db >= ANT.floor && x.db > usual + 6 && !had.near(x.f, () => 5000)) { raw.push(x); had.add(x); }
    const todo = antSecond(antJoin(raw), SRC.rate * dev.use, one), kept = antIndex(), wide = [];
    for (let i = 0; i < todo.length && !ANT.stop; i++) {
      const [c, l] = todo[i], s = await antWindow(c, 400); antShow('Controleren', i / todo.length, c, hits.length); if (!s) continue;
      for (const h of antConfirm(s, c, l)) {
        const hz = { ...h, f: h.f * 1000 }; if (kept.near(hz.f, x => AS_SAME[x.mode] * 1000 + 1) || wide.some(x => Math.abs(x.f - h.f) <= x.w / 2000)) continue;
        hits.push(h); kept.add(hz); if (h.w > ANT_WIDE) wide.push(h);
      }
    }
    hits.sort((a, b) => a.f - b.f);
    full = !ANT.stop; Object.assign(ANT, { hits, noise: [...noise] });
    if (full && hits.length) ANT.ranges = antRanges(hits);
  } finally {      // also after an error: everything as it was
    DSP.postMessage({ type: 'sweep', id: 0 }); DSP.srcAt = performance.now(); ANT.on = false;      // srcAt: the meter stood still, that is no reason to restart the DSP
    if (SRC.setInflight) SRC.setInflight(reads);
    await SRC.setGain(S.rtlGain).catch(e => console.warn('antscan', e)); pushParams(); if (ANT.power) audioStart(); antEnd(full);
  }
  return full;
}
