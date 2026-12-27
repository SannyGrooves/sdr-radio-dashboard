/* ant-bands.js – from the found frequencies (kHz) to the ranges of an antenna, also one for several bands. */
'use strict';

/* what these antennas are made for (MHz) */
const ANT_TYPES = [
  { id: 'fm', n: 'FM-omroep', mhz: [[87.5, 108]] }, { id: 'air', n: 'Luchtvaart', mhz: [[118, 137]] },
  { id: 'dual', n: 'Dualband 2 m / 70 cm', mhz: [[144, 146], [430, 440]] }, { id: 'tri', n: 'Triband 2 m / 70 cm / 23 cm', mhz: [[144, 146], [430, 440], [1240, 1300]] },
  { id: 'dab', n: 'DAB / tv', mhz: [[174, 230], [470, 694]] }, { id: 'ism', n: '433 / 868 MHz', mhz: [[433.05, 434.79], [863, 870]] },
  { id: 'adsb', n: 'ADS-B', mhz: [[1088, 1092]] }, { id: 'hf', n: 'Multiband HF 80 / 40 / 20 / 15 / 10 m', mhz: [[3.5, 3.8], [7, 7.2], [14, 14.35], [21, 21.45], [28, 29.7]] },
  { id: 'discone', n: 'Discone / breedband', mhz: [[25, 1300]], wide: true }
];
/* separate ranges: a new one starts where the next frequency is more than 20 % and 10 MHz higher */
function antRanges(hits) {
  const out = []; for (const f of hits.filter(h => !h.spur).map(h => h.f).sort((a, b) => a - b)) { const l = out.at(-1); if (l && !(f > l[1] * 1.2 && f - l[1] > 10000)) { l[1] = f; l[2]++; } else out.push([f, f, 1]); }
  return out;      // [from, to, number of signals]
}
const antMhz = f => (f / 1000).toLocaleString('nl', { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });
const antTitle = r => r.length ? 'antennes range detected: “' + r.map(([a, b]) => a === b ? antMhz(a) : antMhz(a) + ' t/m ' + antMhz(b)).join(' + ') + ' MHz”' : '';
/* per band of the chosen antenna: how many signals, and the strongest; plus what came in outside its bands */
function antCheck(hits, type, ranges) {
  const inside = (f, [a, b]) => f >= a * 1000 && f <= b * 1000, real = hits.filter(h => !h.spur);
  const bands = type.mhz.map(b => { const l = real.filter(h => inside(h.f, b)), can = ranges.some(r => r[0] <= b[0] * 1e6 && r[1] >= b[1] * 1e6);
    return { mhz: b, n: l.length, db: l.length ? l.reduce((a, h) => Math.max(a, h.db), -Infinity) : null, say: !can ? 'buiten bereik van de dongle' : l.length ? 'ontvangst' : 'niets gehoord' }; });
  return { bands, outside: real.filter(h => !type.mhz.some(b => inside(h.f, b))).length };
}
/* resonances (MHz) of a rod of this length (m): a quarter wave and its odd multiples */
const antRod = (m, max = 1766) => [1, 3, 5, 7].map(k => +(k * 0.95 * 299.792 / 4 / m).toFixed(1)).filter(f => f <= max);
/* two scans with the same receiver, gain and floor: without and with the antenna (or antenna A and B).
 * noise: per window [centre Hz, dB]. New signals and a noise floor that rises come from the antenna */
function antCompare(a, b) {
  if (a.dev !== b.dev || a.gain !== b.gain || a.rate !== b.rate) return { ok: false, why: 'De scans zijn met een andere dongle, gain of samplerate gemaakt.' };
  const was = new Map(a.noise), same = (x, y) => Math.abs(x.f - y.f) <= Math.max(5, x.w / 2000);
  const hits = b.hits.map(h => { const o = a.hits.find(x => same(h, x)); return { ...h, gain: o ? +(h.db - o.db).toFixed(1) : null }; }).filter(h => h.gain === null || h.gain >= 3);
  const rise = b.noise.filter(([c]) => was.has(c)).map(([c, db]) => [c, +(db - was.get(c)).toFixed(1)]).filter(r => r[1] >= 2);
  return { ok: true, hits, rise, ranges: antRanges(hits) };
}
