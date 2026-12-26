/* bandplan.js – shows in the waterfalls which band you are looking at (coloured bar) and where the presets and
 * the stations found by the autoscan are.
 *
 * The bands come from BANDS (app.js) plus the services below, which have no chip of their own. Frequencies in kHz.
 * Military: NATO Joint Civil/Military Frequency Agreement 2021. Maritime HF: ITU Radio Regulations, Appendix 17. */
'use strict';

const markBar = size => size + 4;      // height of the bar with the band names; the waterfall starts below it
const MARK_COL = { sea: '#3fd0d8', mil: '#ff6f61', air: '#ffa94d', bc: '#c49bff', ham: '#86dd6e', free: '#ffe066', net: '#aab2c2' };
const MARK_CAT = { 'FM-omroep': 'bc', DAB: 'bc', Luchtvaart: 'air', Marifoon: 'sea', PMR446: 'free', CB: 'free' };      // other bands of type svc: net
const MARK_EXTRA = [
  ...[[415, 526.5, 518], [4063, 4438, 4125], [6200, 6525, 6215], [8195, 8815, 8291], [12230, 13200, 12290], [16360, 17410, 16420], [18780, 18900, 18780],
    [19680, 19800, 19680], [22000, 22855, 22000], [25070, 25210, 25070], [26100, 26175, 26100]].map(([a, b, f]) => ({ n: 'Maritiem', a, b, c: 'sea', m: 'usb', f })),
  { n: 'Militair', a: 30000, b: 87500, c: 'mil', m: 'fm', f: 30750 },
  { n: 'Militair', a: 138000, b: 144000, c: 'mil', m: 'am', f: 142100 },
  { n: 'Militair', a: 225000, b: 400000, c: 'mil', m: 'am', f: 243000 },
  { n: 'Babyfoons', a: 40660, b: 40700, c: 'free', m: 'fm', f: 40675 },
  { n: 'LPD433', a: 433050, b: 434790, c: 'free', m: 'fm', f: 433075 }
];

/* the bands without overlap, from low to high: where bands overlap the narrowest one counts, as in bandOf() */
let markSegs = null, markPts = null;
function bandSegments() {
  if (markSegs) return markSegs;
  const all = [...BANDS.map(b => ({ ...b, c: b.t === 'svc' ? MARK_CAT[b.n] || 'net' : b.t })), ...MARK_EXTRA];
  const edge = [...new Set(all.flatMap(b => [b.a, b.b]))].sort((x, y) => x - y); markSegs = [];
  for (let i = 0; i + 1 < edge.length; i++) {
    const a = edge[i], b = edge[i + 1], band = all.filter(x => x.a <= a && x.b >= b).sort((x, y) => (x.b - x.a) - (y.b - y.a))[0]; if (!band) continue;
    const last = markSegs.at(-1);
    if (last && last.band === band && last.b === a) last.b = b; else markSegs.push({ a, b, band });
  }
  return markSegs;
}
/* the presets from low to high, one per frequency */
function presetPoints() {
  if (markPts) return markPts;
  const by = new Map();
  for (const g of PRESETS) for (const c of g.c) if (!by.has(c[1])) by.set(c[1], { f: c[1], t: (g.s ? g.s + ' ' : '') + c[0], c });
  return markPts = [...by.values()].sort((a, b) => a.f - b.f);
}
/* what to mark between two frequencies; the found stations first, so that they get their name. One on the frequency of a
 * preset takes its place and name, others show their frequency in MHz. */
const MARK_AUTO = '#2ee66b';
function markPoints(lo, hi) {
  const there = p => p.f >= lo && p.f <= hi, own = presetPoints().filter(there), taken = new Set();
  const found = S.mems.filter(m => m.auto && there(m)).sort((a, b) => a.f - b.f).map(m => {
    const p = own.find(p => Math.abs(p.f - m.f) <= 1); if (p) taken.add(p);
    return { f: m.f, t: p ? p.t : String(+(m.f / 1000).toFixed(4)).replace('.', ','), auto: true, go: () => { S.scan = 0; memRecall(S.mems.indexOf(m)); } };
  });
  return found.concat(own.filter(p => !taken.has(p)).map(p => ({ f: p.f, t: p.t, go: () => setPreset(p.c) })));
}
/* o: x y w h = the waterfall, lo + span = its frequencies, size = text size, near = also name the previous and next band.
 * Returns the clickable labels: [x, y, width, height, action]. */
function drawMarks(g, o) {
  const X = f => o.x + (f - o.lo) / o.span * o.w, hi = o.lo + o.span, right = o.x + o.w, bar = markBar(o.size), base = o.y + o.size + 0.5, segs = bandSegments(), hits = [];
  g.save(); g.beginPath(); g.rect(o.x, o.y, o.w, o.h); g.clip();
  g.font = '600 ' + o.size + 'px ' + o.font; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineWidth = 1;
  g.fillStyle = 'rgba(5,6,11,.8)'; g.fillRect(o.x, o.y, o.w, bar);
  let from = o.x, to = right;      // room for band names between the two neighbours
  if (o.near && o.w >= 480) {
    const prev = segs.filter(s => s.b <= o.lo).at(-1), next = segs.find(s => s.a >= hi);
    const put = (s, t, left) => {
      const w = g.measureText(t).width + 12, x = left ? o.x : right - w;
      g.fillStyle = MARK_COL[s.band.c]; g.fillText(t, x + 6, base); hits.push([x, o.y, w, bar, () => setBand(s.band)]);
      if (left) from = x + w; else to = x;
    };
    const mhz = f => String(+(f / 1000).toFixed(3)).replace('.', ',');
    if (prev) put(prev, '◀ ' + prev.band.n + ' ' + mhz(prev.b), true);
    if (next) put(next, next.band.n + ' ' + mhz(next.a) + ' ▶', false);
  }
  for (const s of segs) {
    if (s.b <= o.lo || s.a >= hi) continue;
    const col = MARK_COL[s.band.c], a = Math.max(from, X(s.a)), b = Math.min(to, X(s.b));
    g.strokeStyle = col; g.setLineDash([2, 4]); g.beginPath();
    for (const f of [s.a, s.b]) if (f > o.lo && f < hi) { const x = Math.round(X(f)) + 0.5; g.moveTo(x, o.y + bar); g.lineTo(x, o.y + o.h); }
    g.stroke(); g.setLineDash([]);
    if (b <= a) continue;
    g.fillStyle = col; g.fillRect(a, o.y, Math.max(1, b - a - 1), bar);
    const w = g.measureText(s.band.n).width; if (w + 6 <= b - a) { g.fillStyle = '#0b0d14'; g.fillText(s.band.n, a + 3, base); }
  }
  // presets (white) and stations found by the autoscan (green): a tick each, and the name where there is room, on two lines
  const used = [[], []], rh = o.size + 3, bottom = o.y + o.h;
  for (const p of markPoints(o.lo, hi)) {
    const x = X(p.f), w = g.measureText(p.t).width + 6, lx = Math.max(o.x, Math.min(x + 2, right - w)), r = used.findIndex(l => l.every(([a, b]) => lx >= b + 3 || lx + w + 3 <= a));
    g.fillStyle = p.auto ? MARK_AUTO : '#fff'; if (p.auto) g.fillRect(Math.round(x) - 1, bottom - 9, 2, 9); else g.fillRect(Math.round(x) - 0.5, bottom - 5, 1, 5);
    if (r < 0 || o.h < bar + 2 * rh + 2) continue;
    const y = bottom - 1 - (r + 1) * rh; used[r].push([lx, lx + w]);
    g.fillStyle = p.auto ? MARK_AUTO : 'rgba(0,0,0,.7)'; g.fillRect(lx, y, w, rh - 1); g.fillStyle = p.auto ? '#04210e' : '#fff'; g.fillText(p.t, lx + 3, y + o.size - 0.5);
    hits.push([lx, y, w, rh - 1, p.go]);
  }
  g.restore();
  return hits;
}
