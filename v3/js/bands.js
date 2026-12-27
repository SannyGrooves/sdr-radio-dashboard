/* bands.js – the bands, and the modulation that is usual on a frequency. No page needed: the server for the Raspberry Pi
 * (server/) uses this file too. */
'use strict';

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
